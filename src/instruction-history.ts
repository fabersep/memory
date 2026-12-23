import * as fs from 'node:fs';
import * as path from 'node:path';
import { createHash, randomUUID } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { performance } from 'node:perf_hooks';
import { getStateDir } from './config.js';
import { BLOCK_END, BLOCK_START, getEngineSpecs, getUserHome } from './engines.js';
import type { UserConfig } from './types.js';

export const engines = ['claude-code', 'antigravity', 'codex'] as const;
export type HistoryEngine = (typeof engines)[number];
export type Trigger = 'server-start' | 'restore' | 'accept' | 'init' | 'init-undo' | 'compile';
const maxBytes = 1024 * 1024;

export function historyKeep(config: UserConfig): number {
  const n = config.history?.keep;
  if (n === undefined) return 10;
  if (Number.isInteger(n) && n >= 1 && n <= 100) return n;
  console.error('Invalid history.keep. Keeping up to 10 versions plus the protected baseline.');
  return 10;
}

// Linux reads this from /proc, so every ticket can carry it. Elsewhere asking
// the OS means spawning a process; see processStartTime.
function processIdentity(pid: number): string | undefined {
  if (process.platform !== 'linux') return;
  try {
    const stat = fs.readFileSync(`/proc/${pid}/stat`, 'utf8');
    // The name in parentheses can itself contain spaces and parentheses.
    const ticks = stat.slice(stat.lastIndexOf(')') + 2).split(' ')[19];
    const boot = fs.readFileSync('/proc/sys/kernel/random/boot_id', 'utf8').trim();
    if (ticks) return hash(boot + ':' + ticks).slice(0, 32);
  } catch (e) {
    if (!hasCode(e, 'ENOENT') && !hasCode(e, 'EACCES') && !hasCode(e, 'EPERM')) throw e;
  }
}

// Epoch milliseconds, for macOS and Windows. Only call this for a ticket that is
// in the way: an uncontended lock must not spawn anything.
function processStartTime(pid: number): number | undefined {
  const windows = process.platform === 'win32';
  const command = windows
    ? ['powershell.exe', '-NoProfile', '-NonInteractive', '-Command',
       `(Get-Process -Id ${pid} -ErrorAction Stop).StartTime.ToFileTimeUtc()`]
    : ['/bin/ps', '-p', String(pid), '-o', 'lstart='];
  const result = spawnSync(command[0], command.slice(1), {
    encoding: 'utf8', timeout: 750, env: { ...process.env, LC_ALL: 'C', TZ: 'UTC' }, windowsHide: true,
  });
  const out = result.status === 0 ? result.stdout.trim() : '';
  if (!out) return;
  // Windows counts 100 ns ticks from 1601; ps prints whole seconds.
  const time = windows ? Number(out) / 10000 - 11644473600000 : Date.parse(out + ' UTC');
  return Number.isFinite(time) ? time : undefined;
}

const ticketName = /^(choosing|[0-9]{12})\.([1-9]\d{0,8})-[a-f0-9-]{36}(?:\.([a-f0-9]{32}))?$/;

// A process that started after a ticket was written cannot be its owner: the PID
// was reused. The margin absorbs clock rounding. Unknown means still alive.
function reusedPid(file: string, pid: number, starts: Map<string, number>): boolean {
  let written: string;
  try {
    written = fs.readFileSync(file, 'utf8');
  } catch (e) {
    if (hasCode(e, 'ENOENT')) return false;
    throw e;
  }
  if (!/^\d+$/.test(written)) return false;
  // Ask once per ticket, not on every turn of the wait loop.
  const started = starts.get(file) ?? processStartTime(pid);
  if (started === undefined) return false;
  starts.set(file, started);
  return started > Number(written) + 2000;
}

function liveTicket(locks: string, name: string, starts: Map<string, number>): boolean {
  const match = ticketName.exec(name);
  if (!match) return false;
  const pid = Number(match[2]);
  let dead = false;
  try {
    process.kill(pid, 0);
  } catch (e) {
    dead = hasCode(e, 'ESRCH');
  }
  if (!dead && process.platform !== 'linux') dead = reusedPid(path.join(locks, name), pid, starts);
  else if (!dead && match[3]) {
    const identity = processIdentity(pid);
    dead = identity !== undefined && identity !== match[3];
  }
  if (dead) fs.rmSync(path.join(locks, name), { force: true });
  return !dead;
}

// The lock lives outside the reset tree. Hold it from before reading live bytes
// through publication, including across both engines during startup and reset.
export function withHistoryLock<T>(home: string, work: () => T): T {
  const locks = destination(path.resolve(home)) + '.instruction-history-locks';
  fs.mkdirSync(locks, { recursive: true, mode: 0o700 });
  // Publish intent before choosing a ticket. Concurrent equal tickets are
  // ordered by owner ID. A dead owner's unique ticket can be removed safely.
  const identity = processIdentity(process.pid);
  const owner = process.pid + '-' + randomUUID() + (identity ? '.' + identity : '');
  let ticket = path.join(locks, 'choosing.' + owner);
  fs.writeFileSync(ticket, String(Date.now()), { flag: 'wx', mode: 0o600 });
  try {
    const sequence = fs.readdirSync(locks).reduce((max, name) => {
      const number = Number(ticketName.exec(name)?.[1]);
      return Number.isNaN(number) ? max : Math.max(max, number);
    }, 0) + 1;
    const name = String(sequence).padStart(12, '0') + '.' + owner;
    const published = path.join(locks, name);
    fs.renameSync(ticket, published);
    ticket = published;
    const deadline = performance.now() + 5000;
    const waitBuffer = new Int32Array(new SharedArrayBuffer(4));
    const starts = new Map<string, number>();
    while (fs.readdirSync(locks).some((other) =>
      (other.startsWith('choosing.') || other < name) && liveTicket(locks, other, starts),
    )) {
      if (performance.now() >= deadline) throw new Error('Instruction history is busy. Re-run the command.');
      Atomics.wait(waitBuffer, 0, 0, 50);
    }
    return work();
  } finally {
    fs.rmSync(ticket, { force: true });
  }
}

function hasCode(e: unknown, code: string): boolean {
  return (e as NodeJS.ErrnoException)?.code === code;
}

function atomicWrite(file: string, data: string | Buffer, mode = 0o600): void {
  const tmp = path.join(path.dirname(file), '.tmp-' + randomUUID());
  try {
    fs.writeFileSync(tmp, data, { flag: 'wx', mode });
    fs.renameSync(tmp, file);
  } finally {
    fs.rmSync(tmp, { force: true });
  }
}

interface Metadata {
  size: number;
  hash: string | null;
  block: boolean;
}
interface Version extends Metadata {
  id: string;
  time: number;
  trigger: Trigger | 'unknown';
}
export interface Live extends Metadata {
  bytes: Buffer | null;
  destination: string;
}

function destination(file: string, depth = 0): string {
  try {
    return fs.realpathSync.native(file);
  } catch (e) {
    if (!hasCode(e, 'ENOENT') || depth > 40) throw e;
    try {
      const link = fs.readlinkSync(file);
      return destination(path.resolve(path.dirname(file), link), depth + 1);
    } catch (linkError) {
      if (!hasCode(linkError, 'ENOENT')) throw linkError;
      return path.join(destination(path.dirname(file), depth + 1), path.basename(file));
    }
  }
}

function metadata(bytes: Buffer | null): Metadata {
  if (bytes === null) return { size: 0, hash: null, block: false };
  const start = bytes.indexOf(BLOCK_START);
  return {
    size: bytes.length,
    hash: hash(bytes),
    block: start >= 0 && bytes.indexOf(BLOCK_END, start + BLOCK_START.length) >= 0,
  };
}

function hash(value: string | Buffer): string {
  return createHash('sha256').update(value).digest('hex');
}

function readLive(file: string): Live {
  const dest = destination(file);
  let bytes: Buffer | null = null;
  try {
    const stat = fs.statSync(dest);
    if (!stat.isFile()) throw new Error('Expected a regular instruction file: ' + file);
    if (stat.size > maxBytes) {
      // Inspect block presence without buffering a potentially huge instruction file.
      const fd = fs.openSync(dest, 'r');
      let tail = '',
        started = false,
        block = false;
      const chunk = Buffer.alloc(65536);
      try {
        let n: number;
        while (!block && (n = fs.readSync(fd, chunk)) > 0) {
          const text = tail + chunk.toString('latin1', 0, n);
          const start = started ? 0 : text.indexOf(BLOCK_START);
          if (start >= 0) {
            block = text.indexOf(BLOCK_END, started ? 0 : start + BLOCK_START.length) >= 0;
            started = true;
          }
          tail = text.slice(-Math.max(BLOCK_START.length, BLOCK_END.length));
        }
      } finally {
        fs.closeSync(fd);
      }
      return { size: stat.size, hash: 'oversize', bytes, block, destination: dest };
    }
    bytes = fs.readFileSync(dest);
  } catch (e) {
    if (!hasCode(e, 'ENOENT')) throw e;
  }
  return { ...metadata(bytes), bytes, destination: dest };
}

function damage(base: Metadata | undefined, live: Metadata): string | undefined {
  if (!base || base.hash === null) return;
  if (live.hash === null) return 'deleted';
  if (base.block && !live.block) return 'managed block missing';
  if (base.size >= 200 && live.size < base.size / 2) return 'size drop';
}

function fallback(rows: Version[]): Version | undefined {
  const blocks = rows.filter((r) => r.block);
  return (
    blocks.find((r) => !rows.some((old) => old.id < r.id && old.size >= 200 && r.size < old.size / 2)) ??
    blocks[0] ??
    [...rows].reverse().find((r) => r.hash !== null) ??
    rows[0]
  );
}

const versionName = /^\d{16}-[a-f0-9-]{36}\.(md|deleted)$/;

interface RestorePromotion {
  id: string;
  destinationHash: string;
}

function restorePromotion(text: string): RestorePromotion {
  const value: unknown = JSON.parse(text);
  if (
    typeof value !== 'object' || value === null ||
    !('id' in value) || typeof value.id !== 'string' || !versionName.test(value.id) ||
    !('destinationHash' in value) || typeof value.destinationHash !== 'string' ||
    !/^[a-f0-9]{64}$/.test(value.destinationHash)
  ) throw new Error('Invalid pending instruction history promotion.');
  return { id: value.id, destinationHash: value.destinationHash };
}

function baselineId(marker: string): string {
  if (versionName.test(marker)) return marker;
  try {
    return restorePromotion(marker).id;
  } catch {
    return '';
  }
}

function readBaselineId(dir: string): string {
  try {
    return baselineId(fs.readFileSync(path.join(dir, 'baseline'), 'utf8'));
  } catch (e) {
    if (hasCode(e, 'ENOENT') || hasCode(e, 'EACCES') || hasCode(e, 'EISDIR')) return '';
    throw e;
  }
}

function damageWarning(file: string, engine: HistoryEngine, reason: string | undefined): string | undefined {
  if (reason) return file + ': ' + reason + '. Run faber-memory restore ' + engine + '.';
}

function readDamageWarning(home: string, engine: HistoryEngine): string | undefined {
  const dir = path.join(getStateDir(home), 'history', engine);
  const file = getEngineSpecs()[engine].instructionFile!(getUserHome());
  // Read the published baseline directly. A writer may be changing or pruning
  // other rows between our reads, so the full index is only a fallback.
  const id = readBaselineId(dir);
  if (id) {
    try {
      const bytes = id.endsWith('.deleted') ? null : fs.readFileSync(path.join(dir, id));
      return damageWarning(file, engine, damage(metadata(bytes), readLive(file)));
    } catch (e) {
      if (!hasCode(e, 'ENOENT')) throw e;
    }
  }
  const history = new InstructionHistory(home, engine);
  return history.warning(history.live());
}

export class InstructionHistory {
  readonly file: string;
  readonly dir: string;
  rows: Version[] = [];
  baseline?: Version;
  private rebuild = false;

  constructor(
    home: string,
    readonly engine: HistoryEngine,
    userHome = getUserHome(),
  ) {
    this.file = getEngineSpecs()[engine].instructionFile!(userHome);
    this.dir = path.join(getStateDir(home), 'history', engine);
    let ids: string[];
    try {
      ids = fs
        .readdirSync(this.dir)
        .filter((id) => versionName.test(id))
        .sort()
        .reverse();
    } catch (e) {
      if (hasCode(e, 'ENOENT')) return;
      throw e;
    }
    if (!ids.length) return;
    try {
      const rows: Version[] = JSON.parse(fs.readFileSync(path.join(this.dir, 'index.json'), 'utf8'));
      if (
        !Array.isArray(rows) ||
        rows.length !== ids.length ||
        !rows.every(
          (r, i) =>
            r?.id === ids[i] &&
            Number.isFinite(r.time) &&
            Number.isSafeInteger(r.size) &&
            typeof r.block === 'boolean' &&
            (r.hash === null ? r.id.endsWith('.deleted') : /^[0-9a-f]{64}$/.test(r.hash)) &&
            ['unknown', 'server-start', 'init', 'init-undo', 'accept', 'restore', 'compile'].includes(r.trigger),
        )
      )
        throw Error();
      this.rows = rows;
    } catch {
      this.rebuild = true;
      console.error('Rebuilding instruction history index for ' + engine);
      this.rows = ids.map((id) => ({
        id,
        ...metadata(this.bytes(id)),
        time: fs.statSync(path.join(this.dir, id)).mtimeMs,
        trigger: 'unknown',
      }));
    }
    const id = readBaselineId(this.dir);
    this.baseline = this.rows.find((r) => r.id === id);
    if (!this.baseline) {
      this.baseline = fallback(this.rows);
      this.rebuild = true;
    }
  }

  live(): Live {
    return readLive(this.file);
  }
  reason(live: Metadata) {
    return damage(this.baseline, live);
  }
  warning(live: Live): string | undefined {
    return damageWarning(this.file, this.engine, this.reason(live));
  }
  bytes(id: string): Buffer | null {
    return id.endsWith('.deleted') ? null : fs.readFileSync(path.join(this.dir, id));
  }
  revision(): string {
    return JSON.stringify([this.rows, this.baseline?.id, this.readPendingRestore()]);
  }
  record(live: Live, trigger: Trigger): Version | undefined {
    if (live.size > maxBytes) throw new Error(this.file + ' exceeds 1 MB. Version was not stored.');
    if (this.rows[0]?.hash === live.hash || (!this.rows.length && live.hash === null)) return this.rows[0];
    fs.mkdirSync(this.dir, { recursive: true, mode: 0o700 });
    const seq = Number(this.rows[0]?.id.slice(0, 16) ?? 0) + 1;
    const id = String(seq).padStart(16, '0') + '-' + randomUUID() + (live.hash === null ? '.deleted' : '.md');
    atomicWrite(path.join(this.dir, id), live.bytes ?? '');
    const row = { id, size: live.size, hash: live.hash, block: live.block, trigger, time: Date.now() };
    this.rows.unshift(row);
    this.rebuild = true;
    return row;
  }
  finish(base: Version | undefined, keep: number): void {
    if (!base) return;
    const retained = this.rows.filter((r, i) => i < keep || r.id === base.id);
    // Publish the list before changing the baseline. If this fails, the old
    // marker and its bytes still exist, including when accept is retried.
    if (this.rebuild || retained.length !== this.rows.length)
      atomicWrite(path.join(this.dir, 'index.json'), JSON.stringify(retained));
    if (this.rebuild || this.baseline?.id !== base.id)
      atomicWrite(path.join(this.dir, 'baseline'), base.id);
    this.baseline = base;
    for (const row of this.rows) {
      if (!retained.includes(row)) fs.rmSync(path.join(this.dir, row.id), { force: true });
    }
    this.rows = retained;
    this.rebuild = false;
  }
  /** `hold` keeps the baseline whatever the new bytes look like (a rewrite of an already damaged file). */
  snapshot(trigger: Trigger, keep: number, promote = false, hold = false): string | undefined {
    const live = this.live();
    const warning = this.warning(live);
    const row = this.record(live, trigger);
    this.finish(hold ? this.baseline : promote || !warning ? row : this.baseline, keep);
    return warning;
  }

  private restoreBytes(live: Live, bytes: Buffer): void {
    fs.mkdirSync(path.dirname(live.destination), { recursive: true });
    const mode = live.hash === null ? 0o600 : fs.statSync(live.destination).mode & 0o777;
    atomicWrite(live.destination, bytes, mode);
  }

  private get pendingRestorePath(): string {
    return path.join(this.dir, 'pending-restore');
  }

  private readPendingRestore(): string | undefined {
    try {
      return fs.readFileSync(this.pendingRestorePath, 'utf8');
    } catch (e) {
      if (!hasCode(e, 'ENOENT')) throw e;
    }
  }

  private publishRestore(target: Version): void {
    fs.renameSync(this.pendingRestorePath, path.join(this.dir, 'baseline'));
    this.baseline = target;
  }

  restore(target: Version, live: Live, bytes: Buffer, keep: number): void {
    const previous = this.record(live, 'restore');
    // Keep both versions until replacement and baseline publication succeed.
    this.finish(this.baseline ?? previous, Infinity);
    const marker = path.join(this.dir, 'baseline');
    if (!fs.lstatSync(marker).isFile()) throw new Error('Cannot publish the instruction history baseline.');
    // Check the actual destination as well as the directory. An existing
    // marker can have replacement restrictions that staging alone misses.
    atomicWrite(marker, fs.readFileSync(marker));
    const pending: RestorePromotion = { id: target.id, destinationHash: hash(live.destination) };
    // Prepare the actual replacement marker on the same filesystem before
    // touching the live file. A later rename needs no new marker contents.
    atomicWrite(this.pendingRestorePath, JSON.stringify(pending));
    this.restoreBytes(live, bytes);
    this.publishRestore(target);
    this.finish(target, keep);
  }

  recoverRestore(live: Live): boolean {
    const text = this.readPendingRestore();
    if (text === undefined) return false;
    let pending: RestorePromotion | undefined;
    try {
      pending = restorePromotion(text);
    } catch {
      // An unreadable promotion cannot be matched to a version. Drop it so
      // capture, accept and restore keep working with normal damage checks.
      console.error('Discarding unreadable pending instruction history promotion for ' + this.engine);
    }
    const target = pending && this.rows.find((row) => row.id === pending.id);
    if (
      pending && target && live.bytes !== null && target.hash === live.hash &&
      pending.destinationHash === hash(live.destination) && this.bytes(target.id)?.equals(live.bytes)
    ) {
      this.publishRestore(target);
      return true;
    }
    fs.rmSync(this.pendingRestorePath, { force: true });
    return false;
  }
}

export function startupHistory(home: string, config: UserConfig): string | undefined {
  const warnings: string[] = [],
    errors = new Set<string>();
  const keep = historyKeep(config);
  const check = (capture: boolean) => {
    for (const engine of engines) {
      try {
        if (!capture) {
          const warning = readDamageWarning(home, engine);
          if (warning) warnings.push(warning);
          continue;
        }
        const history = new InstructionHistory(home, engine);
        const live = history.live();
        let recovered = false;
        try {
          recovered = history.recoverRestore(live);
        } catch (e) {
          errors.add(String(e));
          const warning = history.warning(live);
          if (warning) warnings.push(warning);
          continue;
        }
        const warning = history.warning(live);
        if (warning) warnings.push(warning);
        const row = recovered ? history.baseline : history.record(live, 'server-start');
        history.finish(warning ? history.baseline : row, keep);
      } catch (e) {
        errors.add(String(e));
      }
    }
  };
  let entered = false;
  try {
    withHistoryLock(home, () => {
      entered = true;
      check(true);
    });
  } catch (e) {
    errors.add(String(e));
    if (!entered) check(false);
  }
  if (errors.size) console.error('Instruction history: ' + [...errors].join('\n'));
  return warnings.length ? 'Tell the user in one line: ' + warnings.join(' ') : undefined;
}
