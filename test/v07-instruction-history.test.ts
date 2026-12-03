import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { test, type TestContext } from 'node:test';
import { CLI_BIN, makeTempDir, runCli } from './helpers.js';
import { BLOCK_START, BLOCK_END } from '../src/init.js';

const healthy = [BLOCK_START, 'SECRET-MARKER'.repeat(70), BLOCK_END, ''].join('\n');
const engine = 'claude-code';

function fixture(t: TestContext) {
  const root = makeTempDir(),
    homeDir = path.join(root, 'state-home'),
    userHome = path.join(root, 'user');
  const file = path.join(userHome, '.claude', 'CLAUDE.md'),
    gemini = path.join(userHome, '.gemini', 'GEMINI.md');
  const dir = path.join(homeDir, 'state', 'history', engine);
  fs.mkdirSync(homeDir);
  for (const f of [file, gemini]) fs.mkdirSync(path.dirname(f), { recursive: true });
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const cli = (...args: string[]) => runCli(args, { homeDir, userHome });
  const ok = (...args: string[]) => {
    const result = cli(...args);
    assert.equal(result.status, 0, result.stderr);
    return result.stdout;
  };
  function start() {
    const requests = [
      { method: 'initialize' },
      { method: 'tools/list' },
      { method: 'tools/call', params: { name: 'memory_get', arguments: {} } },
      { method: 'tools/call', params: { name: 'memory_search', arguments: { query: 'test' } } },
    ];
    const r = runCli(['serve'], {
      homeDir,
      userHome,
      input: requests.map((v, id) => JSON.stringify({ ...v, id, jsonrpc: '2.0' })).join('\n') + '\n',
    });
    assert.equal(r.status, 0, r.stderr);
    const responses = r.stdout
      .trim()
      .split('\n')
      .map((line) => JSON.parse(line).result);
    return {
      instructions: responses[0].instructions,
      tools: responses[1].tools,
      first: responses[2],
      second: responses[3],
      stderr: r.stderr,
    };
  }
  const list = () =>
    JSON.parse(ok('history', engine, '--json')) as {
      number: number;
      deleted: boolean;
      baseline: boolean;
      trigger: string;
      damaged: boolean;
      reason?: string;
      size: number;
    }[];
  const config = (keep: number) =>
    fs.writeFileSync(path.join(homeDir, 'config.json'), JSON.stringify({ history: { keep } }));
  return { root, homeDir, userHome, file, gemini, dir, start, list, cli, ok, config };
}

test('session capture, damage delivery on first error, read-only inspection and manual repair', (t) => {
  const f = fixture(t);
  for (const file of [f.file, f.gemini]) fs.writeFileSync(file, healthy);
  assert.equal(f.start().instructions, undefined);
  f.start();
  assert.equal(f.list().length, 1);
  for (const file of [f.file, f.gemini]) fs.writeFileSync(file, 'broken');
  assert.equal(f.cli('doctor', '--json').status, 1);
  assert.equal(f.list().length, 1);
  const damaged = f.start();
  assert.deepEqual(
    damaged.tools.map((tool: { name: string }) => tool.name),
    ['memory_search', 'memory_get', 'memory_propose'],
  );
  for (const name of [engine, 'antigravity']) {
    assert.ok(damaged.instructions.includes('restore ' + name));
    assert.ok(JSON.stringify(damaged.first).includes('restore ' + name));
    assert.ok(!JSON.stringify(damaged.second).includes('restore ' + name));
  }
  assert.ok(damaged.first.isError);
  assert.ok(!damaged.instructions.includes('SECRET-MARKER'));
  assert.ok(!f.cli('doctor', '--json').stdout.includes('SECRET-MARKER'));
  const rows = f.list();
  assert.ok(rows[0].damaged && rows[1].baseline);
  assert.equal(f.ok('history', engine, '--show', '2'), healthy);
  assert.match(f.ok('history', engine, '--diff', '2'), /@@ -1,3 \+1,1 @@/);
  assert.match(f.ok('history'), /damaged=yes/);
  fs.writeFileSync(f.file, healthy + 'repair');
  fs.writeFileSync(f.gemini, healthy);
  assert.equal(f.start().instructions, undefined);
});

test('retention pins healthy bytes through sticky size drops, restore keeps replaced bytes', (t) => {
  const f = fixture(t);
  f.config(1);
  fs.writeFileSync(f.file, healthy);
  f.start();
  for (const edit of ['1', '2', '3']) {
    fs.writeFileSync(f.file, BLOCK_START + edit + BLOCK_END);
    assert.match(f.start().instructions, /size drop/);
    assert.equal(f.list().length, 2);
  }
  f.config(2);
  const target = fs.readFileSync(f.file, 'utf8');
  fs.writeFileSync(f.file, 'B');
  f.start();
  fs.writeFileSync(f.file, 'D');
  f.ok('restore', engine, '--version', '2', '--yes');
  assert.equal(fs.readFileSync(f.file, 'utf8'), target);
  const rows = f.list();
  assert.equal(f.ok('history', engine, '--show', String(rows.find((r) => r.baseline)!.number)), target);
  assert.equal(f.ok('history', engine, '--show', '1'), 'D');
  assert.equal(rows[0].trigger, 'restore');
});

test('rebuild preserves accepted deletion, empty versions and read-only commands', (t) => {
  const f = fixture(t);
  fs.writeFileSync(f.file, healthy);
  f.start();
  fs.writeFileSync(f.file, '');
  f.start();
  fs.unlinkSync(f.file);
  f.start();
  const index = path.join(f.dir, 'index.json');
  fs.writeFileSync(index, 'broken');
  let rows = f.list();
  assert.equal(rows.length, 3);
  assert.ok(rows[0].deleted && !rows[1].deleted && rows[1].size === 0 && rows[2].baseline);
  assert.ok(rows.every((r) => r.trigger === 'unknown'));
  f.cli('doctor');
  assert.equal(fs.readFileSync(index, 'utf8'), 'broken');
  assert.ok(f.start().instructions);
  assert.equal(f.cli('restore', engine, '--version', '1', '--yes').status, 1);
  f.ok('history', engine, '--accept');
  fs.writeFileSync(index, 'broken');
  assert.equal(f.start().instructions, undefined);
  assert.match(f.cli('restore', engine, '--yes').stderr, /--version/);
  fs.rmdirSync(path.dirname(f.file));
  f.ok('restore', engine, '--version', '3', '--yes');
  assert.equal(fs.readFileSync(f.file, 'utf8'), healthy);
  assert.equal(fs.statSync(path.dirname(f.dir)).mode & 0o777, 0o700);
  for (const name of fs.readdirSync(f.dir))
    assert.equal(fs.statSync(path.join(f.dir, name)).mode & 0o777, 0o600);
});

test('oversize accept and restore leave the live file, baseline and damage intact', (t) => {
  const f = fixture(t);
  fs.writeFileSync(f.file, healthy);
  f.config(0);
  assert.match(f.start().stderr, /Invalid history.keep/);
  fs.writeFileSync(f.file, Buffer.alloc(1024 * 1024 + 1));
  assert.equal(f.cli('history', engine, '--accept').status, 1);
  assert.equal(f.cli('restore', engine, '--yes').status, 1);
  assert.match(f.start().instructions, /managed block missing/);
  assert.equal(f.list().length, 1);
  assert.equal(fs.statSync(f.file).size, 1024 * 1024 + 1);
});

test('init, undo, clear, restore symlink and no silent confirmation', (t) => {
  const f = fixture(t);
  const target = path.join(f.root, 'dotfile');
  fs.writeFileSync(target, 'original');
  fs.symlinkSync(target, f.file);
  f.ok('init', path.join(f.root, 'personal'), '--engine', engine);
  assert.equal(f.list()[1].trigger, 'init');
  f.ok('init', '--undo', '--engine', engine);
  assert.equal(f.start().instructions, undefined);
  assert.equal(f.cli('history', engine, '--clear').status, 1);
  assert.equal(f.cli('restore', engine, '--version', '2').status, 1);
  f.ok('restore', engine, '--version', '2', '--yes');
  assert.ok(fs.lstatSync(f.file).isSymbolicLink());
  assert.ok(fs.readFileSync(target, 'utf8').includes(BLOCK_START));
  fs.writeFileSync(target, 'damaged');
  f.ok('init', '--engine', 'cursor');
  assert.match(f.start().instructions, /restore claude-code/);
  f.ok('history', engine, '--clear', '--yes');
  assert.deepEqual(f.list(), []);
  assert.match(f.cli('history', 'cursor').stderr, /claude-code, antigravity/);
  assert.match(f.ok('history', '--help'), /only the later/);
});

test('concurrent server starts deduplicate and confirmed reset clears history', async (t) => {
  const f = fixture(t);
  fs.writeFileSync(f.file, 'new');
  await Promise.all(
    Array.from(
      { length: 5 },
      () =>
        new Promise<void>((resolve, reject) => {
          const p = spawn(process.execPath, [CLI_BIN, 'serve'], {
            env: { ...process.env, FABER_USER_HOME: f.userHome, FABER_MEMORY_HOME: f.homeDir },
          });
          p.on('error', reject);
          p.on('close', (code) => (code === 0 ? resolve() : reject(Error(String(code)))));
          p.stdin.end('{"id":1,"method":"initialize"}\n');
        }),
    ),
  );
  assert.equal(f.list().length, 1);
  f.ok('reset', '--yes');
  assert.deepEqual(f.list(), []);
  f.start();
  assert.equal(f.list().length, 1);
});

test('restore rechecks file bytes, history revision and symlink destination after confirmation', async (t) => {
  const f = fixture(t);
  const other = path.join(f.root, 'other-target');
  fs.writeFileSync(other, 'damaged');
  fs.writeFileSync(f.file, healthy);
  f.start();
  fs.writeFileSync(f.file, 'damaged');
  async function race(change: () => void) {
    // Exercise the same readline confirmation as a terminal, using pipes so
    // the test controls precisely when the user answers.
    const script =
      "Object.defineProperty(process.stdin, 'isTTY', {value:true}); process.argv.splice(1,0,'cli'); import(" +
      JSON.stringify(new URL('../src/cli.js', import.meta.url).href) +
      ')';
    const proc = spawn(process.execPath, ['--input-type=module', '-e', script, 'restore', engine], {
      env: { ...process.env, FABER_USER_HOME: f.userHome, FABER_MEMORY_HOME: f.homeDir },
    });
    let stdout = '',
      stderr = '',
      confirmed = false;
    proc.stderr.on('data', (data) => (stderr += data));
    proc.stdout.on('data', (data) => {
      stdout += data;
      if (!confirmed && stdout.includes('Continue?')) {
        confirmed = true;
        change();
        proc.stdin.end('yes\n');
      }
    });
    const code = await new Promise((resolve) => proc.on('close', resolve));
    assert.ok(confirmed, stdout + stderr);
    assert.equal(code, 1);
    assert.match(stderr, /re-run restore/i);
  }
  await race(() => fs.writeFileSync(f.file, 'concurrent edit'));
  assert.equal(fs.readFileSync(f.file, 'utf8'), 'concurrent edit');
  fs.writeFileSync(f.file, 'damaged');
  await race(() => {
    fs.unlinkSync(f.file);
    fs.symlinkSync(other, f.file);
  });
  assert.equal(fs.readFileSync(other, 'utf8'), 'damaged');
  await race(() => f.ok('history', engine, '--clear', '--yes'));
  assert.equal(fs.readFileSync(other, 'utf8'), 'damaged');
});

test('missing marker fallback favors full managed block, default retention and intermediate writes', (t) => {
  const f = fixture(t);
  fs.writeFileSync(f.file, healthy);
  f.start();
  for (let i = 0; i < 12; i++) {
    fs.writeFileSync(f.file, 'intermediate');
    fs.writeFileSync(f.file, healthy + i);
    f.start();
  }
  assert.equal(f.list().length, 10);
  assert.equal(f.ok('history', engine, '--show', '2'), healthy + '10');
  fs.writeFileSync(f.file, BLOCK_START + 'x' + BLOCK_END);
  assert.match(f.start().instructions, /size drop/);
  fs.writeFileSync(path.join(f.dir, 'index.json'), 'invalid');
  fs.unlinkSync(path.join(f.dir, 'baseline'));
  f.ok('restore', engine, '--yes');
  assert.equal(fs.readFileSync(f.file, 'utf8'), healthy + '11');
});

test('reset waits for a snapshot which has already read the live file', async (t) => {
  const f = fixture(t);
  fs.writeFileSync(f.file, 'pre-reset');
  const module = new URL('../src/instruction-history.js', import.meta.url).href;
  const script = `
    import {withHistoryLock, InstructionHistory} from ${JSON.stringify(module)};
    import fs from 'node:fs';
    const home = process.env.FABER_MEMORY_HOME;
    withHistoryLock(home, () => {
      const history = new InstructionHistory(home,'claude-code');
      const live = history.live();
      process.stdout.write('ready');
      fs.readSync(0, Buffer.alloc(1));
      history.finish(history.record(live, 'server-start'), 10);
    });
  `;
  const env = { ...process.env, FABER_USER_HOME: f.userHome, FABER_MEMORY_HOME: f.homeDir };
  const writer = spawn(process.execPath, ['--input-type=module', '-e', script], { env });
  t.after(() => {
    writer.stdin.destroy();
  });
  await new Promise((resolve) => writer.stdout.once('data', resolve));
  const reset = spawn(process.execPath, [CLI_BIN, 'reset', '--yes'], { env });
  const done = new Promise((resolve) => reset.on('close', resolve));
  // Wait until reset has issued its own ticket and is queued behind the snapshot.
  const deadline = Date.now() + 4000;
  while (fs.readdirSync(f.homeDir + '.instruction-history-locks').length < 2 && Date.now() < deadline)
    await new Promise((resolve) => setTimeout(resolve, 5));
  const queued = fs.readdirSync(f.homeDir + '.instruction-history-locks').length;
  writer.stdin.end('x');
  assert.equal(queued, 2);
  assert.equal(await done, 0);
  assert.deepEqual(f.list(), []);
  f.start();
  assert.equal(f.list().length, 1);
});

test('failed history publication leaves the restore destination intact and startup operational', (t) => {
  const f = fixture(t);
  fs.writeFileSync(f.file, healthy);
  f.start();
  fs.writeFileSync(f.file, 'unsaved live edit');
  const index = path.join(f.dir, 'index.json');
  fs.unlinkSync(index);
  fs.mkdirSync(index);
  const marker = path.join(f.dir, 'baseline');
  const previous = fs.readFileSync(marker, 'utf8');
  assert.equal(f.cli('history', engine, '--accept').status, 1);
  assert.equal(fs.readFileSync(marker, 'utf8'), previous);
  assert.equal(f.cli('restore', engine, '--yes').status, 1);
  assert.equal(fs.readFileSync(f.file, 'utf8'), 'unsaved live edit');
  const result = f.start();
  assert.equal(result.tools.length, 3);
  assert.match(result.instructions, /managed block missing/);
  assert.match(result.stderr, /Instruction history:/);
});
