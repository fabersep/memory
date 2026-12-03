import * as fs from 'node:fs';
import * as path from 'node:path';
import { createHash, randomUUID } from 'node:crypto';
import { getStateDir } from './config.js';
import { BLOCK_END, BLOCK_START, getEngineSpecs, getUserHome } from './engines.js';
import type { UserConfig } from './types.js';

export const engines = ['claude-code', 'antigravity'] as const;
export type HistoryEngine = (typeof engines)[number];
export type Trigger = 'server-start' | 'restore' | 'accept' | 'init' | 'init-undo';
const maxBytes = 1024 * 1024;

export function historyKeep(config: UserConfig): number {
  const n = config.history?.keep;
  if (n === undefined) return 10;
  if (Number.isInteger(n) && n >= 1 && n <= 100) return n;
  console.error('Invalid history.keep. Keeping up to 10 versions plus the protected baseline.');
  return 10;
}

// The lock lives outside the reset tree. Hold it from before reading live bytes
// through publication, including across both engines during startup and reset.
export function withHistoryLock<T>(home: string, work: () => T): T {
  const locks = path.resolve(home) + '.instruction-history-locks';
  fs.mkdirSync(locks, { recursive: true, mode: 0o700 });
  // Publish intent before choosing a ticket. Concurrent equal tickets are
  // ordered by owner ID. A dead owner's unique ticket can be removed safely.
  const owner = process.pid + '-' + randomUUID();
  let ticket = path.join(locks, 'choosing.' + owner);
  fs.writeFileSync(ticket, '', { flag: 'wx', mode: 0o600 });
  try {
    const contenders = () =>
      fs.readdirSync(locks).filter((name) => {
        const match = /^(choosing|[0-9]+)\.(\d+)-[a-f0-9-]+$/.exec(name);
        if (!match) return false;
        try {
          process.kill(Number(match[2]), 0);
        } catch (e) {
          if (hasCode(e, 'ESRCH')) {
            fs.rmSync(path.join(locks, name), { force: true });
            return false;
          }
        }
        return true;
      });
    const sequence = contenders().reduce((max, name) => Math.max(max, parseInt(name, 10) || 0), 0) + 1;
    const name = String(sequence).padStart(12, '0') + '.' + owner;
    const published = path.join(locks, name);
    fs.renameSync(ticket, published);
    ticket = published;
    const deadline = Date.now() + 5000;
    while (contenders().some((other) => other.startsWith('choosing.') || other < name)) {
      if (Date.now() >= deadline) throw new Error('Instruction history is busy. Re-run the command.');
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 10);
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
    return fs.realpathSync(file);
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
    hash: createHash('sha256').update(bytes).digest('hex'),
    block: start >= 0 && bytes.indexOf(BLOCK_END, start + BLOCK_START.length) >= 0,
  };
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

function damage(base: Version | undefined, live: Metadata): string | undefined {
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
            ['unknown', 'server-start', 'init', 'init-undo', 'accept', 'restore'].includes(r.trigger),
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
    try {
      const marker = fs.readFileSync(path.join(this.dir, 'baseline'), 'utf8');
      this.baseline = this.rows.find((r) => r.id === marker);
    } catch (e) {
      if (!hasCode(e, 'ENOENT') && !hasCode(e, 'EACCES') && !hasCode(e, 'EISDIR')) throw e;
    }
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
    const reason = this.reason(live);
    if (reason) return this.file + ': ' + reason + '. Run faber-memory restore ' + this.engine + '.';
  }
  bytes(id: string): Buffer | null {
    return id.endsWith('.deleted') ? null : fs.readFileSync(path.join(this.dir, id));
  }
  revision(): string {
    return JSON.stringify([this.rows, this.baseline?.id]);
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
  snapshot(trigger: Trigger, keep: number, promote = false): string | undefined {
    const live = this.live();
    const warning = this.warning(live);
    const row = this.record(live, trigger);
    this.finish(promote || !warning ? row : this.baseline, keep);
    return warning;
  }

  restoreBytes(live: Live, bytes: Buffer): void {
    fs.mkdirSync(path.dirname(live.destination), { recursive: true });
    const mode = live.hash === null ? 0o600 : fs.statSync(live.destination).mode & 0o777;
    atomicWrite(live.destination, bytes, mode);
  }
}

export function startupHistory(home: string, config: UserConfig): string | undefined {
  const warnings: string[] = [],
    errors = new Set<string>();
  const keep = historyKeep(config);
  try {
    withHistoryLock(home, () => {
      for (const engine of engines) {
        try {
          const history = new InstructionHistory(home, engine);
          const live = history.live();
          const warning = history.warning(live);
          if (warning) warnings.push(warning);
          const row = history.record(live, 'server-start');
          history.finish(warning ? history.baseline : row, keep);
        } catch (e) {
          errors.add(String(e));
        }
      }
    });
  } catch (e) {
    errors.add(String(e));
  }
  if (errors.size) console.error('Instruction history: ' + [...errors].join('\n'));
  return warnings.length ? 'Tell the user in one line: ' + warnings.join(' ') : undefined;
}
