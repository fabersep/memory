import { createHash } from 'node:crypto';
import * as fs from 'node:fs';
import { loadConfig } from './config.js';
import { engines, historyKeep, InstructionHistory, withHistoryLock } from './instruction-history.js';

type Flags = Record<string, string | boolean>;

function versionNumber(value: string | boolean): number {
  if (typeof value !== 'string' || !/^[1-9]\d*$/.test(value))
    throw new Error('Expected a positive version number.');
  return Number(value);
}

function unifiedDiff(file: string, before: Buffer | null, after: Buffer | null): string {
  if (before === after || (before && after && before.equals(after))) return '';
  const lines = (data: Buffer | null) => data?.toString().match(/[^\n]*\n|[^\n]+$/g) ?? [];
  const a = lines(before),
    b = lines(after);
  const render = (line: string, prefix: string) =>
    prefix + line + (line.endsWith('\n') ? '' : '\n\\ No newline at end of file\n');
  const header =
    '--- ' + (before === null ? '/dev/null' : file) + '\n+++ ' + (after === null ? '/dev/null' : file) + '\n';
  if (!a.length && !b.length) return header;
  let prefix = 0,
    suffix = 0;
  while (prefix < a.length && prefix < b.length && a[prefix] === b[prefix]) prefix++;
  while (
    suffix < Math.min(a.length, b.length) - prefix &&
    a[a.length - 1 - suffix] === b[b.length - 1 - suffix]
  )
    suffix++;
  const start = Math.max(0, prefix - 3);
  const endA = a.length - suffix,
    endB = b.length - suffix;
  const context = Math.min(3, suffix);
  const range = (count: number) => (count ? start + 1 : start) + ',' + count;
  const hunk = '@@ -' + range(endA + context - start) + ' +' + range(endB + context - start) + ' @@\n';
  return (
    header +
    hunk +
    a
      .slice(start, prefix)
      .map((line) => render(line, ' '))
      .join('') +
    a
      .slice(prefix, endA)
      .map((line) => render(line, '-'))
      .join('') +
    b
      .slice(prefix, endB)
      .map((line) => render(line, '+'))
      .join('') +
    a
      .slice(endA, endA + context)
      .map((line) => render(line, ' '))
      .join('')
  );
}

export async function runHistoryCommand(
  cmd: 'history' | 'restore',
  args: string[],
  flags: Flags,
  home: string,
  prompt: (question: string) => Promise<string>,
): Promise<number> {
  if (flags.help) {
    console.log(
      'faber-memory history [engine] [--show <n> | --diff <n> | --accept | --clear [--yes]] [--json]\n' +
        'faber-memory restore <engine> [--version <n>] [--yes]\n' +
        'Versions are taken at session start, around init and undo, before restore, and on accept. ' +
        'Of two changes between these moments only the later one is kept.',
    );
    return 0;
  }
  const actions = ['show', 'diff', 'accept', 'clear'].filter((k) => k in flags);
  const allowed = cmd === 'restore' ? ['version', 'yes'] : ['show', 'diff', 'accept', 'clear', 'json', 'yes'];
  if (Object.keys(flags).some((k) => !allowed.includes(k)) || actions.length > 1 || args.length > 1)
    throw new Error('Invalid options. Run faber-memory ' + cmd + ' --help.');
  const confirm = async () => {
    if (flags.yes === true) return;
    if (!process.stdin.isTTY || !/^y(es)?$/i.test(await prompt('Continue? [y/N] ')))
      throw new Error('Confirmation needed. Use --yes to confirm.');
  };
  if (!args.length && cmd === 'history' && !actions.length) {
    const overview = engines.map((engine) => {
      const h = new InstructionHistory(home, engine);
      return { engine, path: h.file, versions: h.rows.length, damaged: Boolean(h.reason(h.live())) };
    });
    console.log(
      flags.json
        ? JSON.stringify(overview)
        : overview
            .map(
              (r) =>
                r.engine +
                ' ' +
                r.path +
                ' versions=' +
                r.versions +
                ' damaged=' +
                (r.damaged ? 'yes' : 'no'),
            )
            .join('\n'),
    );
    return 0;
  }
  const engine = engines.find((e) => e === args[0]);
  if (!engine) throw new Error('Engines with tracked instruction files: ' + engines.join(', '));
  const read = () => new InstructionHistory(home, engine);
  if (flags.clear) {
    console.log('Clear instruction history for ' + engine + '?');
    await confirm();
    withHistoryLock(home, () => fs.rmSync(read().dir, { recursive: true, force: true }));
    return 0;
  }
  if (flags.accept) {
    withHistoryLock(home, () => {
      const h = read();
      if (!h.rows.length && h.live().hash === null) throw new Error('No instruction file to accept.');
      h.snapshot('accept', historyKeep(loadConfig(home)), true);
    });
    return 0;
  }

  const h = read();
  if (cmd === 'restore') {
    const target = flags.version === undefined ? h.baseline : h.rows[versionNumber(flags.version) - 1];
    if (!target || target.hash === null)
      throw new Error('No restorable content at this version. Select a stored file with --version <n>.');
    const bytes = h.bytes(target.id)!;
    if (createHash('sha256').update(bytes).digest('hex') !== target.hash)
      throw new Error('The selected history file has changed on disk. Restore cancelled.');
    const observed = h.live();
    if (observed.bytes === null && observed.hash !== null) throw new Error(h.file + ' exceeds 1 MB.');
    process.stdout.write(unifiedDiff(h.file, observed.bytes, bytes));
    await confirm();
    withHistoryLock(home, () => {
      const current = read(),
        live = current.live();
      if (
        current.revision() !== h.revision() ||
        observed.destination !== live.destination ||
        observed.hash !== live.hash ||
        !current.bytes(target.id)?.equals(bytes)
      )
        throw new Error('Instruction file or history changed. Re-run restore.');
      const keep = historyKeep(loadConfig(home));
      const previous = current.record(live, 'restore');
      // Publish the recovery copy before replacing the live file. Keep all
      // versions until the selected target has become the baseline.
      current.finish(current.baseline ?? previous, Infinity);
      current.restoreBytes(live, bytes);
      current.finish(target, keep);
    });
    console.log('Restored ' + h.file + '. Applies from the next session.');
    return 0;
  }
  if (flags.show !== undefined || flags.diff !== undefined) {
    const row = h.rows[versionNumber(flags.show ?? flags.diff) - 1];
    if (!row) throw new Error('Version does not exist.');
    const bytes = h.bytes(row.id);
    let output: Buffer | string;
    if (flags.show !== undefined)
      output = bytes ?? 'File was deleted at ' + new Date(row.time).toISOString() + '\n';
    else {
      const live = h.live();
      if (live.size && live.bytes === null) throw new Error(h.file + ' exceeds 1 MB.');
      output = unifiedDiff(h.file, bytes, live.bytes);
    }
    process.stdout.write(flags.json ? JSON.stringify(output.toString()) + '\n' : output);
    return 0;
  }
  const rows = h.rows.map((r, i) => ({
    number: i + 1,
    time: new Date(r.time).toLocaleString(),
    size: r.size,
    block: r.block,
    trigger: r.trigger,
    deleted: r.hash === null,
    baseline: r.id === h.baseline?.id,
    damaged: Boolean(h.reason(r)),
    reason: h.reason(r),
  }));
  console.log(
    flags.json
      ? JSON.stringify(rows)
      : rows
          .map((r) =>
            [
              r.number,
              r.time,
              r.deleted ? 'deleted' : r.size + ' B',
              'block=' + (r.block ? 'yes' : 'no'),
              r.trigger,
              r.baseline && 'baseline',
              r.damaged && 'damaged (' + r.reason + ')',
            ]
              .filter(Boolean)
              .join(' '),
          )
          .join('\n'),
  );
  return 0;
}
