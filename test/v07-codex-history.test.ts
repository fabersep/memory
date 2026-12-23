import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { test, type TestContext } from 'node:test';
import { makeTempDir, runCli } from './helpers.js';
import { BLOCK_START, BLOCK_END } from '../src/init.js';

const padded = (n: string) => [BLOCK_START, n.repeat(6000), BLOCK_END, ''].join('\n');

function fixture(t: TestContext) {
  const root = makeTempDir(),
    homeDir = path.join(root, 'state-home'),
    userHome = path.join(root, 'user');
  const codex = path.join(userHome, '.codex', 'AGENTS.md'),
    gemini = path.join(userHome, '.gemini', 'GEMINI.md');
  fs.mkdirSync(homeDir);
  for (const f of [codex, gemini]) fs.mkdirSync(path.dirname(f), { recursive: true });
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const cli = (...args: string[]) => runCli(args, { homeDir, userHome });
  const ok = (...args: string[]) => {
    const r = cli(...args);
    assert.equal(r.status, 0, r.stderr + r.stdout);
    return r.stdout;
  };
  const start = () => {
    const r = runCli(['serve'], {
      homeDir,
      userHome,
      input: [{ method: 'initialize' }].map((v, id) => JSON.stringify({ ...v, id, jsonrpc: '2.0' })).join('\n') + '\n',
    });
    assert.equal(r.status, 0, r.stderr);
    return JSON.parse(r.stdout.trim().split('\n')[0]).result.instructions as string;
  };
  const rows = (engine: string) => JSON.parse(ok('history', engine, '--json')) as Array<{ trigger: string; baseline?: boolean; damaged?: boolean }>;
  return { root, homeDir, userHome, codex, gemini, cli, ok, start, rows };
}

test('IFH-75/76/77: Codex file is captured, damage reaches initialize and doctor', (t) => {
  const f = fixture(t);
  fs.writeFileSync(f.codex, padded('a'));
  f.start();
  assert.match(f.ok('history'), /codex/);
  assert.equal(f.rows('codex')[0].trigger, 'compile'); // newest: the server start refreshed the index block
  assert.ok(f.rows('codex').some((r) => r.trigger === 'server-start'));
  fs.writeFileSync(f.codex, 'broken');
  assert.match(f.start(), /restore codex/);
  const doctor = f.cli('doctor', '--json');
  assert.equal(doctor.status, 1);
  assert.match(doctor.stdout, /restore codex/);
});

test('IFH-84/85/86: restore, accept and clear work for Codex', (t) => {
  const f = fixture(t);
  fs.writeFileSync(f.codex, padded('a'));
  f.start();
  const refreshed = fs.readFileSync(f.codex, 'utf8');
  fs.writeFileSync(f.codex, 'broken');
  assert.match(f.start(), /restore codex/);
  f.ok('restore', 'codex', '--yes');
  assert.equal(fs.readFileSync(f.codex, 'utf8'), refreshed);
  fs.writeFileSync(f.codex, 'broken');
  f.ok('history', 'codex', '--accept');
  assert.ok(!/restore codex/.test(f.start()));
  assert.equal(fs.readFileSync(f.codex, 'utf8'), 'broken');
  fs.writeFileSync(f.gemini, padded('g'));
  f.start();
  f.ok('history', 'codex', '--clear', '--yes');
  assert.deepEqual(f.rows('codex'), []);
  assert.ok(f.rows('antigravity').length >= 1);
});

test('IFH-78/79/80/81/82/83: init and recompile record versions and a recompile is not damage', (t) => {
  const f = fixture(t);
  fs.writeFileSync(f.codex, 'my own codex rules\n');
  f.ok('init', path.join(f.root, 'personal'), '--engine', 'codex');
  assert.ok(f.rows('codex').some((r) => r.trigger === 'init'));
  assert.ok(fs.readFileSync(f.codex, 'utf8').includes(BLOCK_START));
  // Make the stored block large so the real recompile shrinks the file below half.
  const own = 'my own codex rules\n';
  fs.writeFileSync(f.codex, own + padded('a'));
  // The server start (or a compile) rewrites the block with the small real index.
  f.start();
  f.ok('compile');
  assert.ok(fs.statSync(f.codex).size < (own + padded('a')).length / 2);
  assert.ok(f.rows('codex').some((r) => r.trigger === 'compile'));
  assert.ok(!/restore codex/.test(f.start()));
  // A later outside overwrite is damage.
  fs.writeFileSync(f.codex, 'overwritten');
  assert.match(f.start(), /restore codex/);
  // Recompile does not hide earlier damage that kept the block.
  fs.writeFileSync(f.codex, padded('a'));
  f.ok('history', 'codex', '--accept');
  fs.writeFileSync(f.codex, [BLOCK_START, 'x', BLOCK_END, ''].join('\n'));
  assert.match(f.start(), /restore codex/);
  f.ok('compile');
  assert.match(f.start(), /restore codex/);
  // Antigravity recompile is not damage either.
  fs.writeFileSync(f.gemini, padded('g'));
  f.start();
  f.ok('compile');
  assert.ok(!/restore antigravity/.test(f.start()));
  // init --undo stores a version and leaves no damage.
  fs.writeFileSync(f.codex, own);
  f.ok('init', path.join(f.root, 'personal'), '--engine', 'codex');
  f.start();
  f.ok('init', '--undo', '--engine', 'codex');
  assert.ok(f.rows('codex').some((r) => r.trigger === 'init-undo'));
  assert.ok(!fs.readFileSync(f.codex, 'utf8').includes(BLOCK_START));
  assert.ok(!/restore codex/.test(f.start()));
});

test('IFH-87: a relocated Codex home is not tracked', (t) => {
  const f = fixture(t);
  const other = path.join(f.root, 'elsewhere');
  fs.mkdirSync(other);
  fs.writeFileSync(path.join(other, 'AGENTS.md'), padded('a'));
  const r = runCli(['serve'], { homeDir: f.homeDir, userHome: f.userHome, env: { CODEX_HOME: other }, input: "" });
  assert.ok(r.status === 0 || r.status === null);
  assert.deepEqual(f.rows('codex'), []);
});

test('IFH-80: a recompile that grows a size-damaged file past half keeps the baseline and the warning', (t) => {
  const f = fixture(t);
  fs.writeFileSync(f.codex, 'user rule line\n'.repeat(30));
  f.ok('init', path.join(f.root, 'personal'), '--engine', 'codex');
  f.start();
  assert.ok(fs.statSync(f.codex).size >= 200);
  // An outside edit keeps a (stale) block but cuts the user's rules: size damage.
  fs.writeFileSync(f.codex, 'x\n' + [BLOCK_START, 'stale index', BLOCK_END, ''].join('\n'));
  assert.match(f.start(), /restore codex/);
  // The rewrite with the real index lifts the file past half the baseline size. The next
  // server start may then treat the file as repaired, but the rewrite itself must not make
  // the damaged bytes the baseline: restore still brings the healthy text back.
  f.ok('compile');
  f.ok('restore', 'codex', '--yes');
  assert.match(fs.readFileSync(f.codex, 'utf8'), /user rule line/);
});
