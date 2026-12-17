import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { test, type TestContext } from 'node:test';
import { CLI_BIN, git, makeTempDir, runCli } from './helpers.js';
import { BLOCK_START, BLOCK_END } from '../src/init.js';
import { MCP_LAYER_INSTRUCTIONS } from '../src/engines.js';
import { createProposal, loadConfig } from '../src/index.js';

const healthy = [BLOCK_START, 'SECRET-MARKER'.repeat(70), BLOCK_END, ''].join('\n');
const engine = 'claude-code';

function fixture(t: TestContext) {
  const root = makeTempDir(),
    homeDir = path.join(root, 'state-home'),
    userHome = path.join(root, 'user');
  const file = path.join(userHome, '.claude', 'CLAUDE.md'),
    gemini = path.join(userHome, '.gemini', 'GEMINI.md');
  const dir = path.join(homeDir, 'state', 'history', engine);
  const locks = path.join(fs.realpathSync.native(root), 'state-home.instruction-history-locks');
  fs.mkdirSync(homeDir);
  for (const f of [file, gemini]) fs.mkdirSync(path.dirname(f), { recursive: true });
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const cli = (...args: string[]) => runCli(args, { homeDir, userHome });
  const ok = (...args: string[]) => {
    const result = cli(...args);
    assert.equal(result.status, 0, result.stderr);
    return result.stdout;
  };
  function start(historyHome = homeDir) {
    const requests = [
      { method: 'initialize' },
      { method: 'tools/list' },
      { method: 'tools/call', params: { name: 'memory_get', arguments: {} } },
      { method: 'tools/call', params: { name: 'memory_search', arguments: { query: 'test' } } },
    ];
    const r = runCli(['serve'], {
      homeDir: historyHome,
      userHome,
      input: requests.map((v, id) => JSON.stringify({ ...v, id, jsonrpc: '2.0' })).join('\n') + '\n',
    });
    assert.equal(r.status, 0, r.stderr);
    const responses = r.stdout
      .trim()
      .split('\n')
      .map((line) => JSON.parse(line).result);
    // 16 FR-04: initialize always opens with the layer guidance; the damage warning (feature 07)
    // follows after a blank line, so these tests read the part after it.
    const all = responses[0].instructions as string;
    assert.ok(all.startsWith(MCP_LAYER_INSTRUCTIONS), all);
    const rest = all.slice(MCP_LAYER_INSTRUCTIONS.length);
    assert.ok(rest === '' || rest.startsWith('\n\n'), all);
    const damage = rest.replace(/^\n\n/, '');
    // 16 FR-04 (LIG-16): tool responses never repeat the layer guidance.
    for (const response of [responses[2], responses[3]]) {
      assert.ok(!JSON.stringify(response).includes('keeps rules in layers'));
    }
    return {
      instructions: (damage === '' ? undefined : damage) as any,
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
  const env = { ...process.env, FABER_USER_HOME: userHome, FABER_MEMORY_HOME: homeDir };
  return { root, homeDir, userHome, file, gemini, dir, locks, env, start, list, cli, ok, config };
}

type Fixture = ReturnType<typeof fixture>;

async function pauseCapture(t: TestContext, f: Fixture) {
  const moduleUrl = new URL('../src/instruction-history.js', import.meta.url).href;
  const script = `
    import {withHistoryLock, InstructionHistory} from ${JSON.stringify(moduleUrl)};
    import fs from 'node:fs';
    const home = process.env.FABER_MEMORY_HOME;
    withHistoryLock(home, () => {
      const history = new InstructionHistory(home, 'claude-code');
      const live = history.live();
      process.stdout.write('ready');
      if (fs.readSync(0, Buffer.alloc(1))) history.finish(history.record(live, 'server-start'), 10);
    });
  `;
  const writer = spawn(process.execPath, ['--input-type=module', '-e', script], { env: f.env });
  const done = new Promise((resolve) => writer.on('close', resolve));
  t.after(() => writer.stdin.end());
  await Promise.race([
    new Promise((resolve) => writer.stdout.once('data', resolve)),
    done.then((code) => assert.fail('Capture exited before reaching the pause: ' + code)),
  ]);
  return async () => {
    writer.stdin.end('x');
    assert.equal(await done, 0);
  };
}

async function waitForQueuedWriter(f: Fixture) {
  const deadline = Date.now() + 4000;
  while (fs.readdirSync(f.locks).length < 2 && Date.now() < deadline)
    await new Promise((resolve) => setTimeout(resolve, 5));
  assert.equal(fs.readdirSync(f.locks).length, 2, 'Expected a second writer in the same lock directory');
}

function interceptCli(f: Fixture, injection: string, ...args: string[]) {
  const moduleUrl = new URL('../src/cli.js', import.meta.url).href;
  const script = `
    import fs from 'node:fs';
    import {syncBuiltinESMExports} from 'node:module';
    ${injection}
    syncBuiltinESMExports();
    process.argv.splice(1, 0, 'cli');
    await import(${JSON.stringify(moduleUrl)});
  `;
  return spawnSync(process.execPath, ['--input-type=module', '-e', script, ...args], {
    encoding: 'utf8',
    env: f.env,
    timeout: 10000,
  });
}

test('IFH-01/02/03/06/10/11/12/16/17/19/20/21/22/23/40/46/54/55: session capture, damage delivery on first error, read-only inspection and manual repair', (t) => {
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

test('IFH-08/09/13/15/26/27/49/65: retention pins healthy bytes through sticky size drops, restore keeps replaced bytes', (t) => {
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

test('IFH-18/24/28/33/37/47/52/56/60: rebuild preserves accepted deletion, empty versions and read-only commands', (t) => {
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

test('IFH-32/35/51/64: oversize accept and restore leave the live file, baseline and damage intact', (t) => {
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

test('IFH-04/05/29/31/43/44/48/57/58/66: init, undo, clear, restore symlink and no silent confirmation', (t) => {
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

test('IFH-36/38: concurrent server starts deduplicate and confirmed reset clears history', async (t) => {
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

test('IFH-53/61: restore rechecks file bytes, history revision and symlink destination after confirmation', async (t) => {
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

test('IFH-07/25/33/63: missing marker fallback favors full managed block, default retention and intermediate writes', (t) => {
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

test('IFH-67: reset waits for a snapshot which has already read the live file', async (t) => {
  const f = fixture(t);
  fs.writeFileSync(f.file, 'pre-reset');
  const resume = await pauseCapture(t, f);
  const reset = spawn(process.execPath, [CLI_BIN, 'reset', '--yes'], { env: f.env });
  const done = new Promise((resolve) => reset.on('close', resolve));
  await waitForQueuedWriter(f);
  await resume();
  assert.equal(await done, 0);
  assert.deepEqual(f.list(), []);
  f.start();
  assert.equal(f.list().length, 1);
});

test('IFH-34/50/64: failed history publication leaves the restore destination intact and startup operational', (t) => {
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

test('IFH-68/74: damage reaches initialize and first tool while a live writer holds the lock past the deadline', async (t) => {
  const f = fixture(t);
  fs.writeFileSync(f.file, healthy);
  f.start();
  const resume = await pauseCapture(t, f);
  fs.writeFileSync(f.file, 'new damaged bytes');
  const server = f.start();
  assert.match(server.stderr, /history is busy/i);
  assert.ok(server.instructions.includes(f.file));
  assert.match(server.instructions, /managed block missing.*restore claude-code/);
  assert.match(JSON.stringify(server.first), /restore claude-code/);
  assert.doesNotMatch(JSON.stringify(server.second), /restore claude-code/);
  assert.equal(f.list().length, 1);
  assert.equal(fs.readdirSync(f.locks).length, 1);
  await resume();
  f.start();
  assert.equal(f.ok('history', engine, '--show', '1'), 'new damaged bytes');
});

test('IFH-69: init times out without replacing edits made while it waited', async (t) => {
  const f = fixture(t);
  fs.writeFileSync(f.file, 'original');
  const resume = await pauseCapture(t, f);
  const init = spawn(process.execPath, [CLI_BIN, 'init', path.join(f.root, 'personal'), '--engine', engine], { env: f.env });
  let stderr = '';
  init.stderr.on('data', (chunk) => (stderr += chunk));
  const done = new Promise((resolve) => init.on('close', resolve));
  await waitForQueuedWriter(f);
  fs.writeFileSync(f.file, 'saved during init');
  assert.equal(await done, 1);
  assert.match(stderr, /changed.*Re-run init/i);
  assert.equal(fs.readFileSync(f.file, 'utf8'), 'saved during init');
  assert.equal(fs.existsSync(f.file + '.bak'), false);
  await resume();
});

test('IFH-69: an unchanged init plan is still applied on an ordinary history storage failure', (t) => {
  const f = fixture(t);
  fs.writeFileSync(f.file, 'original');
  fs.writeFileSync(f.locks, 'obstruct history coordination directory');
  const result = f.cli('init', path.join(f.root, 'personal'), '--engine', engine);
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stderr, /Instruction history:/);
  assert.match(fs.readFileSync(f.file, 'utf8'), /original/);
  assert.ok(fs.readFileSync(f.file, 'utf8').includes(BLOCK_START));
});

test('IFH-70: restoring older bytes fails safely when the live file already matches the newest snapshot', (t) => {
  const f = fixture(t);
  fs.writeFileSync(f.file, 'older');
  f.start();
  fs.writeFileSync(f.file, healthy);
  f.start();
  const before = f.list();
  fs.chmodSync(f.dir, 0o500);
  try {
    // Root can write through mode restrictions. Inject the same EACCES in
    // that environment so the inaccessible-publication path is exercised.
    const result = process.getuid?.() === 0 || process.platform === 'win32'
      ? interceptCli(f, `
          const write = fs.writeFileSync;
          fs.writeFileSync = (file, ...args) => {
            if (String(file).startsWith(${JSON.stringify(f.dir + path.sep)}))
              throw Object.assign(new Error('history is read-only'), { code: 'EACCES' });
            return write(file, ...args);
          };
        `, 'restore', engine, '--version', '2', '--yes')
      : f.cli('restore', engine, '--version', '2', '--yes');
    assert.equal(result.status, 1, result.stderr);
    assert.equal(fs.readFileSync(f.file, 'utf8'), healthy);
    assert.deepEqual(f.list(), before);
  } finally {
    fs.chmodSync(f.dir, 0o700);
  }
});

test('IFH-70: a baseline marker that cannot be replaced stops restore before the live write', (t) => {
  const f = fixture(t);
  fs.writeFileSync(f.file, 'older');
  f.start();
  fs.writeFileSync(f.file, healthy);
  f.start();
  const before = f.list();
  const marker = path.join(f.dir, 'baseline');
  const result = interceptCli(f, `
    const rename = fs.renameSync;
    fs.renameSync = (source, destination) => {
      if (destination === ${JSON.stringify(marker)}) throw new Error('Baseline replacement denied');
      rename(source, destination);
    };
  `, 'restore', engine, '--version', '2', '--yes');
  assert.equal(result.status, 1);
  assert.match(result.stderr, /Baseline replacement denied/);
  assert.equal(fs.readFileSync(f.file, 'utf8'), healthy);
  assert.deepEqual(f.list(), before);
});

for (const edited of [false, true]) {
  test('IFH-71: interrupted restore ' + (edited ? 'preserves a later edit' : 'promotes the exact selected version'), (t) => {
    const f = fixture(t);
    fs.writeFileSync(f.file, 'older without block');
    f.start();
    fs.writeFileSync(f.file, healthy);
    f.start();
    f.config(1);
    const destination = fs.realpathSync.native(f.file);
    const interrupted = interceptCli(f, `
      const rename = fs.renameSync;
      fs.renameSync = (source, destination) => {
        rename(source, destination);
        if (destination === ${JSON.stringify(destination)}) process.exit(77);
      };
    `, 'restore', engine, '--version', '2', '--yes');
    assert.equal(interrupted.status, 77, interrupted.stderr);
    assert.equal(fs.readFileSync(f.file, 'utf8'), 'older without block');
    assert.ok(f.list()[0].baseline, 'The interrupted process did not publish its selected baseline');
    if (edited) fs.writeFileSync(f.file, 'edited after interruption');
    const server = f.start();
    const rows = f.list();
    if (edited) {
      assert.match(server.instructions, /managed block missing/);
      assert.ok(rows[1].baseline);
      assert.equal(fs.readFileSync(f.file, 'utf8'), 'edited after interruption');
    } else {
      assert.equal(server.instructions, undefined);
      assert.equal(rows.length, 2);
      assert.ok(rows[1].baseline, 'The original older version, not a new capture, is the baseline');
      assert.equal(f.ok('history', engine, '--show', '1'), healthy);
    }
    assert.equal(fs.existsSync(path.join(f.dir, 'pending-restore')), false);
  });
}

test('IFH-71: an unreadable pending promotion is discarded and capture, accept and restore keep working', (t) => {
  const f = fixture(t);
  fs.writeFileSync(f.file, healthy);
  f.start();
  fs.writeFileSync(path.join(f.dir, 'pending-restore'), '{not json');
  fs.writeFileSync(f.file, 'broken');
  const server = f.start();
  assert.match(server.instructions, /managed block missing/);
  assert.match(server.stderr, /Discarding unreadable pending/);
  assert.equal(fs.existsSync(path.join(f.dir, 'pending-restore')), false);
  const rows = f.list();
  assert.equal(rows.length, 2, 'The damaged file is still captured');
  assert.ok(rows[1].baseline);
  fs.writeFileSync(path.join(f.dir, 'pending-restore'), '{not json');
  f.ok('restore', engine, '--yes');
  assert.equal(fs.readFileSync(f.file, 'utf8'), healthy);
  fs.writeFileSync(path.join(f.dir, 'pending-restore'), '{not json');
  fs.writeFileSync(f.file, 'accepted');
  f.ok('history', engine, '--accept');
  assert.ok(f.list()[0].baseline);
  assert.equal(f.start().instructions, undefined);
});

test('IFH-72: a reused PID cannot keep a previous process ticket alive', (t) => {
  const f = fixture(t);
  fs.writeFileSync(f.file, 'first');
  f.start();
  // Only Linux names an identity; elsewhere the write time predates the PID's current process.
  const identity = process.platform === 'linux' ? '.' + '0'.repeat(32) : '';
  const abandoned = path.join(f.locks, '000000000001.' + process.pid + '-' + randomUUID() + identity);
  fs.writeFileSync(abandoned, '0');
  fs.writeFileSync(f.file, 'after PID reuse');
  assert.doesNotMatch(f.start().stderr, /history is busy/i);
  assert.equal(f.ok('history', engine, '--show', '1'), 'after PID reuse');
  assert.equal(fs.existsSync(abandoned), false);
});

test('an uncontended history lock does not spawn a process query', (t) => {
  const f = fixture(t);
  fs.writeFileSync(f.file, healthy);
  const result = interceptCli(
    f,
    `import childProcess from 'node:child_process';
    const spawnSync = childProcess.spawnSync;
    childProcess.spawnSync = (command, ...rest) => {
      if (/(^|[\\/])ps$|powershell/.test(command)) process.stderr.write('process query: ' + command);
      return spawnSync(command, ...rest);
    };`,
    'serve',
  );
  assert.equal(result.status, 0, result.stderr);
  assert.doesNotMatch(result.stderr, /process query/);
  assert.equal(f.list().length, 1);
});

test('IFH-73: a symlinked history home queues behind the same writer and deduplicates its capture', async (t) => {
  const f = fixture(t);
  const alias = path.join(f.root, 'alias');
  fs.symlinkSync(f.homeDir, alias, 'junction');
  fs.writeFileSync(f.file, 'original');
  f.start();
  fs.writeFileSync(f.file, 'same changed bytes');
  const resume = await pauseCapture(t, f);
  const server = spawn(process.execPath, [CLI_BIN, 'serve'], { env: { ...f.env, FABER_MEMORY_HOME: alias } });
  const done = new Promise((resolve) => server.on('close', resolve));
  server.stdin.end('{"id":1,"method":"initialize"}\n');
  await waitForQueuedWriter(f);
  await resume();
  assert.equal(await done, 0);
  assert.equal(f.list().length, 2);
  assert.equal(f.ok('history', engine, '--show', '1'), 'same changed bytes');
});

test('IFH-14/45: size damage uses the 200-byte cutoff and advances a healthy unwired baseline', (t) => {
  const f = fixture(t);
  fs.writeFileSync(f.file, 'a'.repeat(199));
  f.start();
  fs.writeFileSync(f.file, 'b');
  assert.equal(f.start().instructions, undefined);
  fs.writeFileSync(f.file, 'c'.repeat(400));
  assert.equal(f.start().instructions, undefined);
  fs.writeFileSync(f.file, 'd'.repeat(600));
  assert.equal(f.start().instructions, undefined);
  fs.writeFileSync(f.file, 'e'.repeat(250));
  assert.match(f.start().instructions, /size drop/);
  const base = f.list().find((row) => row.baseline);
  assert.equal(base?.size, 600);
});

test('IFH-30: no stored history leaves existing live bytes unchanged on a failed restore', (t) => {
  const f = fixture(t);
  fs.writeFileSync(f.file, 'original');
  const result = f.cli('restore', engine, '--yes');
  assert.equal(result.status, 1);
  assert.match(result.stderr, /No stored versions of .*Nothing to restore/);
  assert.equal(fs.readFileSync(f.file, 'utf8'), 'original');
  assert.deepEqual(f.list(), []);
});

test('IFH-39: approving and pushing personal memory keeps history outside Git', (t) => {
  const f = fixture(t);
  const personal = path.join(f.root, 'personal');
  const remote = path.join(f.root, 'remote.git');
  git(['init', '--bare', '-b', 'main', remote]);
  f.ok('setup', personal);
  git(['-C', personal, 'config', 'user.name', 'Test User']);
  git(['-C', personal, 'config', 'user.email', 'test@example.com']);
  f.ok('remote', 'add', remote);
  f.ok('config', 'set-push-mode', 'auto');
  fs.writeFileSync(f.file, healthy);
  f.start();
  const proposal = createProposal(loadConfig(f.homeDir), {
    scope: 'personal', action: 'create', entryId: 'example-rule', summary: 'Example rule',
    type: 'rule', body: 'An example memory entry.',
  }, f.homeDir);
  f.ok('approve', proposal.id);
  assert.equal(git(['-C', personal, 'rev-parse', 'HEAD']), git(['--git-dir', remote, 'rev-parse', 'main']));
  assert.doesNotMatch(git(['-C', personal, 'ls-files']), /(?:^|\/)history\//m);
  for (const repoArgs of [['-C', personal], ['--git-dir', remote]]) {
    assert.doesNotMatch(git([...repoArgs, 'rev-list', '--objects', '--all']), /(?:^|[ /])history\//m);
  }
  assert.equal(f.ok('history', engine, '--show', '1'), healthy);
});

test('IFH-66: preview and no-op init keep the damaged instruction file and its baseline', (t) => {
  const f = fixture(t);
  f.ok('init', path.join(f.root, 'personal'), '--engine', engine);
  const wired = fs.readFileSync(f.file, 'utf8');
  fs.writeFileSync(f.file, wired + 'extension'.repeat(400));
  f.start();
  fs.writeFileSync(f.file, 'preview damage');
  f.ok('init', '--preview', '--engine', engine);
  assert.equal(fs.readFileSync(f.file, 'utf8'), 'preview damage');
  fs.writeFileSync(f.file, wired);
  const before = f.list();
  f.ok('init', '--engine', engine);
  assert.deepEqual(f.list(), before);
  assert.match(f.start().instructions, /size drop.*restore claude-code/);
  assert.equal(f.list().find((row) => row.baseline)?.size, Buffer.byteLength(wired + 'extension'.repeat(400)));
});

test('IFH-59/62: project files, the live file mode and .bak stay outside history writes', (t) => {
  const f = fixture(t);
  const project = path.join(f.root, 'project');
  fs.mkdirSync(project);
  fs.writeFileSync(path.join(project, 'CLAUDE.md'), 'project rules');
  fs.writeFileSync(f.file, healthy);
  fs.chmodSync(f.file, 0o644);
  fs.writeFileSync(f.file + '.bak', 'backup');
  f.start();
  assert.equal(fs.statSync(f.file).mode & 0o777, 0o644);
  fs.writeFileSync(f.file, 'broken');
  f.start();
  assert.equal(fs.readFileSync(f.file, 'utf8'), 'broken');
  assert.doesNotMatch(f.ok('history'), /project/);
  f.ok('restore', engine, '--yes');
  assert.equal(fs.readFileSync(f.file, 'utf8'), healthy);
  assert.equal(fs.readFileSync(f.file + '.bak', 'utf8'), 'backup');
  assert.equal(fs.statSync(f.file).mode & 0o777, 0o644);
});

test('IFH-41/42: README story and guide section describe recovery', () => {
  const read = (name: string) => fs.readFileSync(new URL('../../' + name, import.meta.url), 'utf8');
  assert.match(read('README.md'), /faber-memory restore claude-code/);
  assert.match(read('README.md'), /Recover an overwritten instruction file/);
  const guide = read('docs/guide.md');
  assert.match(guide, /## Recover global instruction files/);
  assert.match(guide, /only the later one is kept/);
  assert.match(guide, /"history": \{"keep": 10\}/);
});
