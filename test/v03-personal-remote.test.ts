import * as assert from 'node:assert/strict';
import { execSync } from 'node:child_process';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { test } from 'node:test';
import {
  createProposal,
  FaberMemoryMcpServer,
  getCompiledL0Path,
  getStateDir,
  loadConfig,
  loadMoves,
  pushPersonalRoot,
  recordSuccessfulPull,
  runDoctor,
  saveMoves,
  startWebServer,
} from '../src/index.js';
import { commitMarkdownFile, git, makeTempDir, runCli } from './helpers.js';

// Feature 03: personal remote, push after approve, unpushed reminder, many hosts, read-only hosts.

const ENTRY = (summary: string) => `---\nsummary: ${summary}\ntype: rule\n---\n\n${summary}.\n`;

function bareRemote(dir: string): string {
  git(['init', '--bare', '-b', 'main', dir]);
  return dir;
}

function initPersonal(tmp: string, name = 'home'): { homeDir: string; personal: string } {
  const homeDir = path.join(tmp, name);
  const personal = path.join(tmp, `${name}-personal`);
  assert.equal(runCli(['setup', personal], { homeDir }).status, 0);
  git(['-C', personal, 'config', 'user.name', 'Test User']);
  git(['-C', personal, 'config', 'user.email', 'test@example.com']);
  return { homeDir, personal };
}

function stage(homeDir: string, entryId: string, summary: string, action: 'create' | 'update' = 'create', targetId?: string): string {
  const config = loadConfig(homeDir);
  const p = createProposal(
    config,
    { scope: 'personal', action, entryId, targetId, summary, type: 'rule', tags: [], body: `${summary}.` },
    homeDir,
  );
  return p.id;
}

function remoteLog(bare: string): string {
  return git(['--git-dir', bare, 'log', '--format=%s', 'main']);
}

function setPushMode(homeDir: string, mode: string): void {
  assert.equal(runCli(['config', 'set-push-mode', mode], { homeDir }).status, 0);
}

test('PR-01: remote add links an empty private remote, pushes and sets upstream', () => {
  const tmp = makeTempDir('v03-pr01-');
  const { homeDir, personal } = initPersonal(tmp);
  commitMarkdownFile(personal, 'a.md', ENTRY('Rule A'));
  commitMarkdownFile(personal, 'b.md', ENTRY('Rule B'));
  const bare = bareRemote(path.join(tmp, 'remote.git'));

  const res = runCli(['remote', 'add', bare], { homeDir });
  assert.equal(res.status, 0, res.stderr);
  assert.equal(git(['-C', personal, 'remote', 'get-url', 'origin']), bare);
  assert.equal(git(['-C', personal, 'rev-parse', 'HEAD']), git(['--git-dir', bare, 'rev-parse', 'main']));
  assert.equal(git(['-C', personal, 'rev-parse', '--abbrev-ref', '@{u}']), 'origin/main');
  assert.doesNotMatch(runCli(['status'], { homeDir }).stdout, /not pushed/);
});

test('PR-02: remote add joins a remote that holds only a README; L0 is byte-identical', () => {
  const tmp = makeTempDir('v03-pr02-');
  const { homeDir, personal } = initPersonal(tmp);
  commitMarkdownFile(personal, 'a.md', ENTRY('Rule A'));
  runCli(['compile'], { homeDir });
  const before = fs.readFileSync(getCompiledL0Path(homeDir));
  const bare = bareRemote(path.join(tmp, 'remote.git'));
  const seed = path.join(tmp, 'seed');
  git(['clone', bare, seed]);
  commitMarkdownFile(seed, 'README.md', '# Memory\n');
  git(['-C', seed, 'push', 'origin', 'HEAD:main']);

  const res = runCli(['remote', 'add', bare], { homeDir });
  assert.equal(res.status, 0, res.stderr);
  assert.ok(fs.existsSync(path.join(personal, 'README.md')));
  assert.equal(git(['-C', personal, 'rev-parse', 'HEAD']), git(['--git-dir', bare, 'rev-parse', 'main']));
  runCli(['compile'], { homeDir });
  assert.deepEqual(fs.readFileSync(getCompiledL0Path(homeDir)), before);
});

test('PR-03: remote add refuses a public GitHub repo without --allow-public', () => {
  const tmp = makeTempDir('v03-pr03-');
  const { homeDir, personal } = initPersonal(tmp);
  const bare = bareRemote(path.join(tmp, 'remote.git'));
  const env = { FABER_MEMORY_VISIBILITY_OVERRIDE: 'public' };

  const refused = runCli(['remote', 'add', bare], { homeDir, env });
  assert.equal(refused.status, 1);
  assert.match(refused.stderr, /public: anyone can read your personal memory/);
  assert.equal(git(['-C', personal, 'remote']), '');

  const allowed = runCli(['remote', 'add', bare, '--allow-public'], { homeDir, env });
  assert.equal(allowed.status, 0, allowed.stderr);
  assert.equal(git(['-C', personal, 'remote', 'get-url', 'origin']), bare);
});

function linkedPersonal(tmp: string): { homeDir: string; personal: string; bare: string } {
  const { homeDir, personal } = initPersonal(tmp);
  const bare = bareRemote(path.join(tmp, 'remote.git'));
  assert.equal(runCli(['remote', 'add', bare], { homeDir }).status, 0);
  return { homeDir, personal, bare };
}

test('PR-05: review with ask on a TTY asks once and pushes on Enter', () => {
  const tmp = makeTempDir('v03-pr05-');
  const { homeDir, bare } = linkedPersonal(tmp);
  stage(homeDir, 'rule-one', 'First rule');
  stage(homeDir, 'rule-two', 'Second rule');

  const res = runCli(['review'], { homeDir, input: 'a\na\n\n', env: { FABER_MEMORY_ASSUME_TTY: '1' } });
  assert.equal(res.status, 0, res.stderr);
  assert.equal(res.stdout.match(/Push 1 commit\(s\) to origin now\? \[Y\/n\]/g)?.length, 1);
  assert.match(res.stdout, /Pushed 1 commit\(s\) to origin/);
  assert.match(remoteLog(bare), /memory\(batch\): approve 2 proposals/);
});

test('PR-06: non-interactive approve with ask does not prompt or push and prints the reminder', () => {
  const tmp = makeTempDir('v03-pr06-');
  const { homeDir, bare } = linkedPersonal(tmp);
  const before = remoteLog(bare);
  const id = stage(homeDir, 'rule-one', 'First rule');

  const res = runCli(['approve', id], { homeDir });
  assert.equal(res.status, 0, res.stderr);
  assert.doesNotMatch(res.stdout, /\[Y\/n\]/);
  assert.equal(remoteLog(bare), before);
  assert.match(res.stdout.trim().split('\n').pop() || '', /personal memory: 1 commit\(s\) not pushed to origin \(oldest \d{4}-\d{2}-\d{2}\); run faber-memory push/);
});

test('PR-07: auto pushes without asking; never neither pushes nor prints', () => {
  const tmpA = makeTempDir('v03-pr07a-');
  const a = linkedPersonal(tmpA);
  setPushMode(a.homeDir, 'auto');
  const resA = runCli(['approve', stage(a.homeDir, 'rule-a', 'Auto rule')], { homeDir: a.homeDir });
  assert.equal(resA.status, 0, resA.stderr);
  assert.doesNotMatch(resA.stdout, /\[Y\/n\]/);
  assert.match(remoteLog(a.bare), /rule-a/);

  const tmpN = makeTempDir('v03-pr07n-');
  const n = linkedPersonal(tmpN);
  setPushMode(n.homeDir, 'never');
  const before = remoteLog(n.bare);
  const resN = runCli(['approve', stage(n.homeDir, 'rule-n', 'Never rule')], { homeDir: n.homeDir, env: { FABER_MEMORY_ASSUME_TTY: '1' } });
  assert.equal(resN.status, 0, resN.stderr);
  assert.doesNotMatch(resN.stdout, /\[Y\/n\]|not pushed/);
  assert.equal(remoteLog(n.bare), before);
});

test('PR-08: status, doctor and the first MCP answer show the unpushed line; L0 is unchanged', () => {
  const tmp = makeTempDir('v03-pr08-');
  const { homeDir, personal } = linkedPersonal(tmp);
  commitMarkdownFile(personal, 'x.md', ENTRY('Rule X'));
  commitMarkdownFile(personal, 'y.md', ENTRY('Rule Y'));
  runCli(['compile'], { homeDir });
  const l0Before = fs.readFileSync(getCompiledL0Path(homeDir));
  const line = /personal memory: 2 commit\(s\) not pushed to origin \(oldest \d{4}-\d{2}-\d{2}\); run faber-memory push/;

  assert.match(runCli(['status'], { homeDir }).stdout, line);
  const report = runDoctor({ homeDir, userHome: path.join(homeDir, 'user-home'), cwd: tmp });
  const check = report.checks.find((ch) => ch.id === 'personal-remote');
  assert.equal(check?.status, 'WARN');
  assert.ok(check?.details.some((d) => line.test(d)));
  assert.match(check?.hint || '', /faber-memory push/);

  const server = new FaberMemoryMcpServer({ homeDir, cwd: tmp });
  const first = JSON.parse(server.handleToolCall('memory_search', { query: '' }).content[0].text);
  const second = JSON.parse(server.handleToolCall('memory_search', { query: '' }).content[0].text);
  assert.ok(first.metadata.warnings.some((w: string) => line.test(w)));
  assert.ok(!second.metadata.warnings.some((w: string) => line.test(w)));
  assert.deepEqual(fs.readFileSync(getCompiledL0Path(homeDir)), l0Before);
  assert.doesNotMatch(l0Before.toString(), /not pushed/);
});

test('PR-09: doctor warns when the personal root has no remote', () => {
  const tmp = makeTempDir('v03-pr09-');
  const { homeDir } = initPersonal(tmp);
  const res = runCli(['doctor', '--json'], { homeDir });
  const parsed = JSON.parse(res.stdout);
  const check = parsed.checks.find((ch: { id: string }) => ch.id === 'personal-remote');
  assert.equal(check.status, 'WARN');
  assert.match(check.hint, /faber-memory remote add <url>/);
  assert.notEqual(runCli(['doctor', '--json', '--strict'], { homeDir }).status, 0);
});

function secondHost(tmp: string, bare: string): { homeDir: string; personal: string } {
  const homeDir = path.join(tmp, 'home-b');
  const personal = path.join(tmp, 'b-personal');
  git(['clone', bare, personal]);
  git(['-C', personal, 'config', 'user.name', 'Host B']);
  git(['-C', personal, 'config', 'user.email', 'b@example.com']);
  assert.equal(runCli(['setup', personal], { homeDir }).status, 0);
  return { homeDir, personal };
}

test('PR-10: approve on machine B after machine A pushed rebases and pushes both', () => {
  const tmp = makeTempDir('v03-pr10-');
  const a = linkedPersonal(tmp);
  const b = secondHost(tmp, a.bare);
  setPushMode(a.homeDir, 'auto');
  setPushMode(b.homeDir, 'auto');
  const idY = stage(b.homeDir, 'entry-y', 'Entry Y');
  assert.equal(runCli(['approve', stage(a.homeDir, 'entry-x', 'Entry X')], { homeDir: a.homeDir }).status, 0);

  const res = runCli(['approve', idY], { homeDir: b.homeDir });
  assert.equal(res.status, 0, res.stderr);
  const log = remoteLog(a.bare).split('\n');
  assert.match(log[0], /entry-y/);
  assert.match(log[1], /entry-x/);
  assert.equal(git(['--git-dir', a.bare, 'rev-list', '--merges', '--count', 'main']), '0');
  runCli(['sync'], { homeDir: a.homeDir });
  runCli(['sync'], { homeDir: b.homeDir });
  assert.deepEqual(fs.readFileSync(getCompiledL0Path(a.homeDir)), fs.readFileSync(getCompiledL0Path(b.homeDir)));
});

test('PR-11: a push conflict keeps the local commit and records push_failed', () => {
  const tmp = makeTempDir('v03-pr11-');
  const a = linkedPersonal(tmp);
  commitMarkdownFile(a.personal, 'z.md', ENTRY('Entry Z'));
  git(['-C', a.personal, 'push']);
  const b = secondHost(tmp, a.bare);
  setPushMode(a.homeDir, 'auto');
  setPushMode(b.homeDir, 'auto');
  const idB = stage(b.homeDir, 'z', 'Entry Z from B', 'update', 'z');
  assert.equal(runCli(['approve', stage(a.homeDir, 'z', 'Entry Z from A', 'update', 'z')], { homeDir: a.homeDir }).status, 0);
  // B is offline for its pull before commit.
  const real = git(['-C', b.personal, 'remote', 'get-url', 'origin']);
  git(['-C', b.personal, 'config', 'remote.origin.url', path.join(tmp, 'missing.git')]);
  git(['-C', b.personal, 'config', 'remote.origin.pushurl', real]);

  const res = runCli(['approve', idB], { homeDir: b.homeDir });
  assert.equal(res.status, 0, res.stderr);
  assert.match(res.stdout, /Push failed/);
  assert.match(git(['-C', b.personal, 'log', '-1', '--format=%s']), /memory\(update\): z/);
  git(['-C', b.personal, 'config', 'remote.origin.url', real]);
  git(['-C', b.personal, 'fetch', 'origin']);
  const status = runCli(['push'], { homeDir: b.homeDir });
  assert.equal(status.status, 1);
  assert.match(status.stderr, /conflict in z\.md/);
  assert.match(runCli(['status'], { homeDir: b.homeDir }).stdout, /push failed \(conflict in z\.md\)/);
  assert.match(git(['-C', b.personal, 'log', '-1', '--format=%s']), /memory\(update\): z/);
});

test('PR-12: setup --read-only clones; MCP start pulls and compiles', async () => {
  const tmp = makeTempDir('v03-pr12-');
  const a = linkedPersonal(tmp);
  commitMarkdownFile(a.personal, 'first.md', ENTRY('First entry'));
  git(['-C', a.personal, 'push']);
  const homeDir = path.join(tmp, 'server-home');
  const clone = path.join(tmp, 'faber-memory');

  const res = runCli(['setup', '--read-only', a.bare, clone], { homeDir });
  assert.equal(res.status, 0, res.stderr);
  assert.equal(loadConfig(homeDir).roots.personal?.readOnly, true);
  commitMarkdownFile(a.personal, 'second.md', ENTRY('Second entry'));
  git(['-C', a.personal, 'push']);

  const server = new FaberMemoryMcpServer({ homeDir, cwd: tmp });
  server.startNonBlockingSync();
  await server.waitForStartupSyncForTest();
  assert.match(fs.readFileSync(getCompiledL0Path(homeDir), 'utf8'), /Second entry/);
});

test('PR-13: a read-only host refuses memory_propose, approve, review and push', () => {
  const tmp = makeTempDir('v03-pr13-');
  const a = linkedPersonal(tmp);
  const homeDir = path.join(tmp, 'server-home');
  const clone = path.join(tmp, 'faber-memory');
  assert.equal(runCli(['setup', '--read-only', a.bare, clone], { homeDir }).status, 0);
  const head = git(['-C', clone, 'rev-parse', 'HEAD']);

  const server = new FaberMemoryMcpServer({ homeDir, cwd: tmp });
  const res = server.handleToolCall('memory_propose', {
    action: 'create', space: 'personal', summary: 'New rule', type: 'rule', body: 'Body.',
  });
  assert.match(res.content[0].text, /read-only host: propose changes on a writing machine/);
  for (const args of [['approve', 'p-x-0000'], ['review'], ['push']]) {
    const out = runCli(args, { homeDir });
    assert.equal(out.status, 1, args.join(' '));
    assert.match(out.stderr, /read-only host/);
  }
  assert.equal(fs.readdirSync(path.join(homeDir, 'state')).includes('pre-memory') ? fs.readdirSync(path.join(homeDir, 'state', 'pre-memory')).length : 0, 0);
  assert.equal(git(['-C', clone, 'rev-parse', 'HEAD']), head);
});

test('PR-14: doctor on a read-only host warns on a dirty clone or a pull older than 7 days', () => {
  const tmp = makeTempDir('v03-pr14-');
  const a = linkedPersonal(tmp);
  commitMarkdownFile(a.personal, 'first.md', ENTRY('First entry'));
  git(['-C', a.personal, 'push']);
  const homeDir = path.join(tmp, 'server-home');
  const clone = path.join(tmp, 'faber-memory');
  assert.equal(runCli(['setup', '--read-only', a.bare, clone], { homeDir }).status, 0);
  const userHome = path.join(homeDir, 'user-home');

  const fresh = runDoctor({ homeDir, userHome, cwd: tmp }).checks.find((ch) => ch.id === 'personal-remote');
  assert.equal(fresh?.status, 'PASS', fresh?.details.join('; '));

  fs.appendFileSync(path.join(clone, 'first.md'), '\nlocal edit\n');
  const dirty = runDoctor({ homeDir, userHome, cwd: tmp }).checks.find((ch) => ch.id === 'personal-remote');
  assert.equal(dirty?.status, 'WARN');
  assert.ok(dirty?.details.some((d) => /local edits/.test(d)));
  git(['-C', clone, 'checkout', '--', 'first.md']);

  recordSuccessfulPull(homeDir, new Date(Date.now() - 8 * 86400000));
  const before = fs.readFileSync(path.join(clone, 'first.md'));
  const old = runDoctor({ homeDir, userHome, cwd: tmp }).checks.find((ch) => ch.id === 'personal-remote');
  assert.equal(old?.status, 'WARN');
  assert.ok(old?.details.some((d) => /8 days ago/.test(d)));
  assert.deepEqual(fs.readFileSync(path.join(clone, 'first.md')), before);
});

// ---- linking: second machine, joining two memories, push hold (PR-04, PR-15 to PR-32) ----

/** A remote whose `branch` holds the given files in one history of its own. */
function seededRemote(tmp: string, options: { branch?: string; files?: Record<string, string>; name?: string } = {}): string {
  const { branch = 'main', files = { 'first.md': ENTRY('First entry') }, name = 'remote' } = options;
  const bare = path.join(tmp, `${name}.git`);
  git(['init', '--bare', '-b', branch, bare]);
  const seed = path.join(tmp, `${name}-seed`);
  git(['init', '-q', '-b', branch, seed]);
  git(['-C', seed, 'remote', 'add', 'origin', bare]);
  for (const [file, content] of Object.entries(files)) commitMarkdownFile(seed, file, content);
  git(['-C', seed, 'push', '-q', '-u', 'origin', branch]);
  return bare;
}

const refs = (repo: string) => git(['-C', repo, 'for-each-ref', '--format=%(refname) %(objectname)']);
const head = (repo: string) => git(['-C', repo, 'rev-parse', 'HEAD']);
const rootFiles = (dir: string) => git(['-C', dir, 'ls-files']).split('\n').filter(Boolean).sort();
const configText = (homeDir: string) => fs.readFileSync(path.join(homeDir, 'config.json'), 'utf8');

/** Everything a refused link must leave alone. */
function snapshot(personal: string, bare: string, homeDir?: string): string[] {
  return [
    refs(personal),
    git(['-C', personal, 'symbolic-ref', 'HEAD']),
    git(['-C', personal, 'config', '--local', '--list']),
    git(['-C', personal, 'status', '--porcelain', '--ignored']),
    refs(bare),
    homeDir ? configText(homeDir) : '',
  ];
}

function rejectPushes(bare: string): () => void {
  const hook = path.join(bare, 'hooks', 'pre-receive');
  fs.mkdirSync(path.dirname(hook), { recursive: true });
  fs.writeFileSync(hook, '#!/bin/sh\necho "no write access" >&2\nexit 1\n', { mode: 0o755 });
  return () => fs.rmSync(hook);
}

/** Two memories with unrelated histories: 2 local entries (and a deleted one), 3 remote entries. */
function twoMemories(tmp: string, branch = 'main', mode = 'auto'): { homeDir: string; personal: string; bare: string } {
  const { homeDir, personal } = initPersonal(tmp);
  commitMarkdownFile(personal, 'mine-a.md', ENTRY('Mine A'));
  commitMarkdownFile(personal, 'mine-b.md', ENTRY('Mine B'));
  // The same name as a remote entry, long gone: replaying this history on the remote's would conflict.
  commitMarkdownFile(personal, 'theirs-a.md', ENTRY('Dropped'));
  git(['-C', personal, 'rm', '-q', 'theirs-a.md']);
  git(['-C', personal, 'commit', '-qm', 'drop']);
  setPushMode(homeDir, mode);
  const bare = seededRemote(tmp, {
    branch,
    files: { 'theirs-a.md': ENTRY('Theirs A'), 'theirs-b.md': ENTRY('Theirs B'), 'theirs-c.md': ENTRY('Theirs C') },
  });
  return { homeDir, personal, bare };
}

function joined(tmp: string, branch = 'main', mode = 'auto'): { homeDir: string; personal: string; bare: string } {
  const m = twoMemories(tmp, branch, mode);
  const res = runCli(['remote', 'add', m.bare], { homeDir: m.homeDir });
  assert.equal(res.status, 0, res.stderr);
  return m;
}

function approve(homeDir: string, entryId: string): { status: number; stdout: string; stderr: string } {
  const res = runCli(['approve', stage(homeDir, entryId, `Rule ${entryId}`)], { homeDir });
  assert.equal(res.status, 0, res.stderr);
  return res;
}

test('PR-04: linking stops when both sides hold a different version of the same file', () => {
  for (const [mine, theirs] of [['x.md', 'x.md'], ['x.md', 'X.md']]) {
    const tmp = makeTempDir('v03-pr04-');
    const { homeDir, personal } = initPersonal(tmp);
    commitMarkdownFile(personal, mine, ENTRY('Mine'));
    const bare = seededRemote(tmp, { files: { [theirs]: ENTRY('Theirs') } });
    const before = snapshot(personal, bare, homeDir);

    const res = runCli(['remote', 'add', bare], { homeDir });
    assert.equal(res.status, 1);
    assert.match(res.stderr, new RegExp(`different versions of the same file: ${theirs.replace('.', '\\.')}`));
    assert.deepEqual(snapshot(personal, bare, homeDir), before);
  }
});

test('PR-15: a new machine takes over a remote that holds entries, without a push', () => {
  const tmp = makeTempDir('v03-pr15-');
  const bare = seededRemote(tmp);
  rejectPushes(bare);
  const flows: [string, (dir: string) => string[][]][] = [
    ['setup', (dir) => [['setup', dir, '--remote', bare]]],
    ['init', (dir) => [['init', dir, '--remote', bare]]],
    ['remote-add', (dir) => [['setup', dir], ['remote', 'add', bare]]],
  ];
  for (const [name, commands] of flows) {
    const homeDir = path.join(tmp, `home-${name}`);
    const personal = path.join(tmp, `personal-${name}`);
    for (const args of commands(personal)) {
      const res = runCli(args, { homeDir });
      assert.equal(res.status, 0, `${name}: ${res.stderr}`);
      assert.doesNotMatch(res.stdout + res.stderr, /push failed/i, name);
    }
    assert.equal(head(personal), git(['-C', bare, 'rev-parse', 'main']), name);
    assert.equal(git(['-C', personal, 'rev-parse', '--abbrev-ref', '@{u}']), 'origin/main', name);
    assert.ok(fs.existsSync(path.join(personal, 'first.md')), name);
    assert.equal(loadConfig(homeDir).roots.personal?.path, personal, name);
    assert.doesNotMatch(runCli(['status'], { homeDir }).stdout, /not pushed/, name);
  }
});

test('PR-15: approves on the new machine are pushed as the push mode says', () => {
  const tmp = makeTempDir('v03-pr15b-');
  const bare = seededRemote(tmp);
  const homeDir = path.join(tmp, 'home');
  assert.equal(runCli(['setup', path.join(tmp, 'personal'), '--remote', bare], { homeDir }).status, 0);
  setPushMode(homeDir, 'auto');
  approve(homeDir, 'from-b');
  assert.match(remoteLog(bare), /from-b/);
});

test('PR-16: --help on any command prints help and changes nothing', () => {
  const tmp = makeTempDir('v03-pr16-');
  const fresh = path.join(tmp, 'fresh');
  const userHome = path.join(tmp, 'user');
  const bare = seededRemote(tmp, { name: 'other' });
  for (const args of [['setup', '--help'], ['setup', '-h'], ['init', '--help'], ['setup', '--remote', bare, '--help'], ['version', '--help'], ['history', '--show', '-h'], ['remote', '--help'], ['history', '-h'], ['restore', '-h']]) {
    const res = runCli(args, { homeDir: fresh, userHome });
    assert.equal(res.status, 0, res.stderr);
    assert.match(res.stdout, /Commands:|faber-memory history/);
  }
  assert.equal(fs.existsSync(path.join(fresh, 'config.json')), false);
  assert.equal(fs.existsSync(path.join(userHome, '.faber', 'memory')), false);

  const { homeDir, personal, bare: linked } = linkedPersonal(tmp);
  commitMarkdownFile(personal, 'a.md', ENTRY('Rule A'));
  const before = snapshot(personal, linked, homeDir);
  for (const args of [['push', '--help'], ['remote', 'remove', '-h']]) {
    const res = runCli(args, { homeDir });
    assert.equal(res.status, 0, res.stderr);
    assert.match(res.stdout, /Commands:/);
  }
  assert.deepEqual(snapshot(personal, linked, homeDir), before);
});

test('PR-17: a new machine follows a remote whose default branch is not main', () => {
  const cases: [string, (bare: string) => void][] = [
    ['default', () => {}],
    // The host still names a default branch that does not exist, so none is advertised.
    ['no default', (bare) => git(['-C', bare, 'symbolic-ref', 'HEAD', 'refs/heads/gone'])],
    ['main exists too', (bare) => git(['-C', bare, 'branch', 'main', 'master'])],
  ];
  for (const [name, prepare] of cases) {
    const tmp = makeTempDir('v03-pr17-');
    const bare = seededRemote(tmp, { branch: 'master' });
    prepare(bare);
    const before = refs(bare);
    const homeDir = path.join(tmp, 'home');
    const personal = path.join(tmp, 'personal');
    const res = runCli(['setup', personal, '--remote', bare], { homeDir });
    assert.equal(res.status, 0, `${name}: ${res.stderr}`);
    assert.equal(git(['-C', personal, 'symbolic-ref', '--short', 'HEAD']), 'master', name);
    assert.equal(git(['-C', personal, 'rev-parse', '--abbrev-ref', '@{u}']), 'origin/master', name);
    assert.equal(loadConfig(homeDir).roots.personal?.defaultBranch, 'master', name);
    assert.equal(refs(bare), before, name);
  }
});

test('PR-17: a valid default branch name such as release+stable is followed', () => {
  const tmp = makeTempDir('v03-pr17b-');
  const bare = seededRemote(tmp, { branch: 'release+stable' });
  const personal = path.join(tmp, 'personal');
  const res = runCli(['setup', personal, '--remote', bare], { homeDir: path.join(tmp, 'home') });
  assert.equal(res.status, 0, res.stderr);
  assert.equal(git(['-C', personal, 'rev-parse', '--abbrev-ref', '@{u}']), 'origin/release+stable');
});

test('PR-18: setup --remote without a path links the configured root', () => {
  const tmp = makeTempDir('v03-pr18-');
  const { homeDir, personal } = initPersonal(tmp);
  const userHome = path.join(tmp, 'user');
  const bare = bareRemote(path.join(tmp, 'remote.git'));
  const res = runCli(['setup', '--remote', bare], { homeDir, userHome });
  assert.equal(res.status, 0, res.stderr);
  assert.equal(git(['-C', personal, 'remote', 'get-url', 'origin']), bare);
  assert.equal(loadConfig(homeDir).roots.personal?.path, personal);
  assert.equal(fs.existsSync(path.join(userHome, '.faber', 'memory')), false);
});

test('PR-19: a folder inside another Git repository is not linked', () => {
  const tmp = makeTempDir('v03-pr19-');
  const bare = seededRemote(tmp);
  const project = path.join(tmp, 'project');
  git(['init', '-q', '-b', 'main', project]);
  commitMarkdownFile(project, 'code.txt', 'code\n');
  fs.writeFileSync(path.join(project, 'staged.txt'), 'staged\n');
  git(['-C', project, 'add', 'staged.txt']);
  const notes = path.join(project, 'notes');
  const before = snapshot(project, bare);

  const env = { FABER_MEMORY_ASSUME_TTY: '1' };
  const runs: [string, string[], { input?: string; env?: Record<string, string> }][] = [
    ['setup', ['setup', notes, '--remote', bare], {}],
    ['init', ['init', notes, '--remote', bare], {}],
    ['init-prompt', ['init'], { input: `${notes}\n${bare}\n`, env }],
  ];
  for (const [name, args, options] of runs) {
    const res = runCli(args, { homeDir: path.join(tmp, `home-${name}`), ...options });
    assert.equal(res.status, 1, name);
    assert.match(res.stderr, /inside another Git repository/, name);
    assert.equal(fs.existsSync(notes), false, name);
  }

  // `remote add` on a root that was configured there without a remote.
  const homeDir = path.join(tmp, 'home-remote-add');
  fs.mkdirSync(notes);
  assert.equal(runCli(['setup', notes], { homeDir }).status, 0);
  const res = runCli(['remote', 'add', bare], { homeDir });
  assert.equal(res.status, 1);
  assert.match(res.stderr, /inside another Git repository/);
  assert.deepEqual(snapshot(project, bare), before);
});

test('PR-20: linking stops when it would overwrite a file that Git ignores', () => {
  const tmp = makeTempDir('v03-pr20-');
  const bare = seededRemote(tmp);
  const { homeDir, personal } = initPersonal(tmp);
  fs.appendFileSync(path.join(personal, '.git', 'info', 'exclude'), 'first.md\n');
  fs.writeFileSync(path.join(personal, 'first.md'), 'my bytes\n');
  const before = snapshot(personal, bare, homeDir);

  const res = runCli(['remote', 'add', bare], { homeDir });
  assert.equal(res.status, 1);
  assert.match(res.stderr, /would be overwritten: first\.md/);
  assert.equal(fs.readFileSync(path.join(personal, 'first.md'), 'utf8'), 'my bytes\n');
  assert.deepEqual(snapshot(personal, bare, homeDir), before);
});

test('PR-21: linking stops when the branch to follow is unclear or its name is taken', () => {
  const tmp = makeTempDir('v03-pr21-');
  const { homeDir, personal } = initPersonal(tmp);
  const bare = seededRemote(tmp, { branch: 'one' });
  git(['-C', bare, 'branch', 'two', 'one']);
  git(['-C', bare, 'symbolic-ref', 'HEAD', 'refs/heads/gone']);
  let before = snapshot(personal, bare, homeDir);
  const unclear = runCli(['remote', 'add', bare], { homeDir });
  assert.equal(unclear.status, 1);
  assert.match(unclear.stderr, /several branches \(one, two\).*default branch/);
  assert.deepEqual(snapshot(personal, bare, homeDir), before);

  git(['-C', bare, 'symbolic-ref', 'HEAD', 'refs/heads/one']);
  git(['-C', personal, 'branch', 'one']);
  before = snapshot(personal, bare, homeDir);
  const taken = runCli(['remote', 'add', bare], { homeDir });
  assert.equal(taken.status, 1);
  assert.match(taken.stderr, /already has another branch named one/);
  assert.deepEqual(snapshot(personal, bare, homeDir), before);
});

test('PR-22: files the user has staged are never committed or pushed by linking', () => {
  const tmp = makeTempDir('v03-pr22-');
  const folder = path.join(tmp, 'folder');
  git(['init', '-q', '-b', 'main', folder]);
  fs.writeFileSync(path.join(folder, 'staged.md'), ENTRY('Staged'));
  git(['-C', folder, 'add', 'staged.md']);
  const bare = bareRemote(path.join(tmp, 'remote.git'));

  const res = runCli(['setup', folder, '--remote', bare], { homeDir: path.join(tmp, 'home') });
  assert.equal(res.status, 1);
  assert.match(res.stderr, /uncommitted edits/);
  assert.equal(git(['-C', folder, 'status', '--porcelain']), 'A  staged.md');
  assert.equal(refs(folder), '');
  assert.equal(refs(bare), '');
});

test('PR-23: a failed first push keeps the link and is reported until it succeeds', () => {
  const tmp = makeTempDir('v03-pr23-');
  const { homeDir, personal } = initPersonal(tmp);
  commitMarkdownFile(personal, 'a.md', ENTRY('Rule A'));
  const bare = bareRemote(path.join(tmp, 'remote.git'));
  const accept = rejectPushes(bare);

  const add = runCli(['remote', 'add', bare], { homeDir });
  assert.equal(add.status, 0, add.stderr);
  assert.match(add.stdout, /first push failed: .*Run faber-memory push later/);
  assert.match(runCli(['status'], { homeDir }).stdout, /push failed/);
  accept();
  assert.equal(runCli(['push'], { homeDir }).status, 0);
  assert.doesNotMatch(runCli(['status'], { homeDir }).stdout, /push failed|not pushed/);
  assert.equal(git(['-C', bare, 'rev-parse', 'main']), head(personal));
});

function runPrintedRecovery(stderr: string): void {
  const command = /first run: (git -C .+ remote remove origin)$/m.exec(stderr)?.[1];
  assert.ok(command, stderr);
  execSync(command, { stdio: 'pipe' });
}

test('PR-24: an interrupted link can be started again', () => {
  for (const other of [false, true]) {
    const tmp = makeTempDir("v03 pr24's-");
    const homeDir = path.join(tmp, 'home');
    const bare = seededRemote(tmp);
    const otherRoot = path.join(tmp, 'other');
    const otherBare = bareRemote(path.join(tmp, 'other.git'));
    if (other) assert.equal(runCli(['setup', otherRoot, '--remote', otherBare], { homeDir }).status, 0);
    // The state a cut-off link leaves: a root made by setup, with the remote recorded.
    const folder = path.join(tmp, 'folder');
    assert.equal(runCli(['setup', folder], { homeDir: other ? path.join(tmp, 'elsewhere') : homeDir }).status, 0);
    git(['-C', folder, 'remote', 'add', 'origin', bare]);

    const args = ['setup', folder, '--remote', bare];
    const again = runCli(args, { homeDir });
    assert.equal(again.status, 1);
    runPrintedRecovery(again.stderr);
    const last = runCli(args, { homeDir });
    assert.equal(last.status, 0, last.stderr);
    assert.deepEqual(rootFiles(folder), ['first.md']);
    if (other) assert.equal(git(['-C', otherRoot, 'remote', 'get-url', 'origin']), otherBare);
  }
});

test('PR-25: a refused link leaves the previous personal root active', () => {
  const tmp = makeTempDir('v03-pr25-');
  const { homeDir, personal } = initPersonal(tmp);
  const bare = seededRemote(tmp);
  const otherFolder = path.join(tmp, 'other');
  git(['init', '-q', '-b', 'main', otherFolder]);
  commitMarkdownFile(otherFolder, 'first.md', ENTRY('Another first'));
  const before = configText(homeDir);

  const res = runCli(['setup', otherFolder, '--remote', bare], { homeDir });
  assert.equal(res.status, 1);
  assert.match(res.stderr, /different versions of the same file: first\.md/);
  assert.equal(configText(homeDir), before);

  // The same through the questions of init, which goes on after the refusal.
  runCli(['init'], { homeDir, input: `${otherFolder}\n${bare}\n`, env: { FABER_MEMORY_ASSUME_TTY: '1' } });
  assert.equal(loadConfig(homeDir).roots.personal?.path, personal);
});

test('PR-25: a read-only host stays read-only when another folder is linked', () => {
  const tmp = makeTempDir('v03-pr25b-');
  const bare = seededRemote(tmp);
  const homeDir = path.join(tmp, 'home');
  assert.equal(runCli(['setup', '--read-only', bare, path.join(tmp, 'clone')], { homeDir }).status, 0);
  const before = configText(homeDir);
  const empty = bareRemote(path.join(tmp, 'empty.git'));
  const res = runCli(['setup', path.join(tmp, 'other'), '--remote', empty], { homeDir });
  assert.equal(res.status, 1);
  assert.match(res.stderr, /read-only host/);
  assert.equal(configText(homeDir), before);
  assert.equal(refs(empty), '');
});

test('PR-29: an address that Git would read as an option is refused', () => {
  const tmp = makeTempDir('v03-pr29b-');
  const { homeDir, personal } = initPersonal(tmp);
  const marker = path.join(tmp, 'ran');
  const res = runCli(['remote', 'add', `-u=touch ${marker}`], { homeDir });
  assert.equal(res.status, 1);
  assert.match(res.stderr, /is not a Git URL/);
  assert.equal(git(['-C', personal, 'remote']), '');
  assert.equal(fs.existsSync(marker), false);
});

test('PR-26: linking stops when it cannot tell whether the folder is clean', () => {
  const tmp = makeTempDir('v03-pr26-');
  const { homeDir, personal } = initPersonal(tmp);
  const bare = bareRemote(path.join(tmp, 'remote.git'));
  fs.writeFileSync(path.join(personal, 'staged.md'), ENTRY('Staged'));
  git(['-C', personal, 'add', 'staged.md']);
  fs.writeFileSync(path.join(personal, '.git', 'index'), 'broken');

  const res = runCli(['remote', 'add', bare], { homeDir });
  assert.equal(res.status, 1);
  assert.match(res.stderr, /could not be read/);
  assert.equal(git(['-C', personal, 'remote']), '');
  assert.equal(refs(bare), '');
});

test('PR-27: two memories with unrelated histories are joined without sending anything', () => {
  for (const branch of ['main', 'master']) {
    const tmp = makeTempDir('v03-pr27-');
    const { homeDir, personal, bare } = twoMemories(tmp, branch);
    const before = refs(bare);
    // User settings that would block or hide a join.
    const gitConfig = path.join(tmp, 'gitconfig');
    fs.writeFileSync(gitConfig, '[merge]\n\tff = only\n[log]\n\tshowRoot = false\n');

    const res = runCli(['remote', 'add', bare], { homeDir, env: { GIT_CONFIG_GLOBAL: gitConfig } });
    assert.equal(res.status, 0, res.stderr);
    assert.deepEqual(rootFiles(personal), ['mine-a.md', 'mine-b.md', 'theirs-a.md', 'theirs-b.md', 'theirs-c.md']);
    assert.equal(git(['-C', personal, 'rev-parse', '--abbrev-ref', '@{u}']), `origin/${branch}`);
    assert.equal(refs(bare), before);
    assert.match(res.stdout, /2 memory entries from .* 3 memory entries from the remote/);
    assert.match(res.stdout, /Nothing was sent/);
    assert.match(res.stdout, /faber-memory push: it sends this folder's whole history, including deleted files/);
  }
});

test('PR-28: a joined root is never pushed automatically', async () => {
  for (const mode of ['auto', 'ask']) {
    const tmp = makeTempDir('v03-pr28-');
    const { homeDir, personal, bare } = joined(tmp, 'main', mode);
    const before = refs(bare);
    const env = { FABER_MEMORY_ASSUME_TTY: '1' };
    const localOnly = (step: string, output: string) => {
      assert.equal(refs(bare), before, `${mode}: ${step}`);
      assert.doesNotMatch(output, /\[Y\/n\]|Pushed \d|and pushed|push failed/, `${mode}: ${step}`);
    };

    stage(homeDir, 'reviewed', 'Reviewed');
    const review = runCli(['review'], { homeDir, input: 'a\ny\n', env });
    assert.match(review.stdout, /not pushed to origin.*nothing is sent automatically/);
    localOnly('approve', review.stdout);

    const server = new FaberMemoryMcpServer({ homeDir, cwd: tmp });
    const saved = await server.handleToolCallAsync('memory_propose', {
      action: 'create', space: 'personal', summary: 'Dictated rule', type: 'rule', body: 'Dictated.',
      source: 'user', user_quote: 'remember this',
    });
    assert.equal(JSON.parse(saved.content[0].text).push, 'local');
    localOnly('direct save', saved.content[0].text);

    assert.equal(runCli(['space', 'add', 'side', '--path', path.join(tmp, 'side'), '--yes'], { homeDir }).status, 0);
    const out = runCli(['move', 'personal:mine-a', '--to', 'side'], { homeDir });
    assert.equal(out.status, 0, out.stderr);
    localOnly('move out', out.stdout);
    const back = runCli(['move', 'side:mine-a', '--to', 'personal'], { homeDir });
    assert.equal(back.status, 0, back.stderr);
    localOnly('move in', back.stdout);

    // A move that was cut off before the source was removed; sync finishes it.
    const moves = loadMoves(homeDir);
    const first = moves.find((m) => m.fromSpace === 'personal')!;
    commitMarkdownFile(path.join(tmp, 'side'), 'mine-a.md', ENTRY('Mine A'));
    first.status = 'pending_source_removal';
    saveMoves(moves, homeDir);
    const sync = runCli(['sync'], { homeDir });
    assert.ok(!rootFiles(personal).includes('mine-a.md'), sync.stdout + sync.stderr);
    localOnly('sync', sync.stdout + sync.stderr);
    assert.equal(git(['-C', personal, 'status', '--porcelain']), '');
  }
});

test('PR-28: the web page does not push a joined root by itself; its push button does', async () => {
  const tmp = makeTempDir('v03-pr28w-');
  const { homeDir, bare } = joined(tmp);
  const before = refs(bare);
  const root = loadConfig(homeDir).roots.personal!;
  const automatic = await pushPersonalRoot(root, homeDir);
  assert.equal(automatic.ok, false);
  assert.match(automatic.message, /Not pushed/);
  assert.equal(refs(bare), before);

  const web = await startWebServer({ homeDir, cwd: tmp, idleTimeoutMinutes: 0 });
  try {
    const post = async (route: string, body: unknown) => {
      const res = await fetch(new URL(route, web.baseUrl), {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json', 'X-Faber-Request': '1',
          Origin: `http://${web.host}:${web.port}`, Cookie: `faber_session=${web.token}`,
        },
        body: JSON.stringify(body),
      });
      return (await res.json()) as { ok: boolean; pushResult?: unknown };
    };
    const id = stage(homeDir, 'from-web', 'From web');
    const commit = await post('/api/review/commit', { decisions: { [id]: 'approve' } });
    assert.equal(commit.ok, true);
    assert.equal(commit.pushResult, null);
    assert.equal(refs(bare), before);
    assert.equal((await post('/api/remote/push', {})).ok, true);
    assert.match(remoteLog(bare), /from-web/);
  } finally {
    await web.close();
  }
  approve(homeDir, 'after-button');
  assert.match(remoteLog(bare), /after-button/);
});

test('PR-29: a repository without memory entries is not linked', () => {
  const contents: Record<string, string>[] = [{ 'code.ts': 'code\n' }, { 'notes.md': '# Plain notes\n' }];
  for (const files of contents) {
    const tmp = makeTempDir('v03-pr29-');
    const code = path.join(tmp, 'code');
    git(['init', '-q', '-b', 'main', code]);
    for (const [file, content] of Object.entries(files)) commitMarkdownFile(code, file, content);
    const memory = path.join(tmp, 'memory');
    git(['init', '-q', '-b', 'main', memory]);
    commitMarkdownFile(memory, 'mine.md', ENTRY('Mine'));
    const cases: [string, string, RegExp][] = [
      [code, bareRemote(path.join(tmp, 'empty.git')), /code is not a memory repository/],
      [code, seededRemote(tmp, { name: 'entries' }), /code is not a memory repository/],
      [memory, seededRemote(tmp, { name: 'code-remote', files }), /remote is not a memory repository/],
    ];
    for (const [folder, bare, message] of cases) {
      const before = snapshot(folder, bare);
      const res = runCli(['setup', folder, '--remote', bare], { homeDir: path.join(tmp, 'home') });
      assert.equal(res.status, 1);
      assert.match(res.stderr, message);
      assert.deepEqual(snapshot(folder, bare), before);
    }
  }
});

test("PR-30: the user's own push ends the hold", () => {
  const tmp = makeTempDir('v03-pr30-');
  const { homeDir, personal, bare } = joined(tmp);
  const before = refs(bare);
  approve(homeDir, 'one');
  assert.equal(refs(bare), before);
  // The approve did not rewrite the joined histories.
  assert.equal(git(['-C', personal, 'rev-list', '--merges', '--count', 'HEAD']), '1');

  const push = runCli(['push'], { homeDir });
  assert.equal(push.status, 0, push.stderr);
  const files = git(['-C', bare, 'ls-tree', '-r', '--name-only', 'main']).split('\n');
  for (const f of ['mine-a.md', 'mine-b.md', 'theirs-a.md', 'theirs-b.md', 'theirs-c.md', 'one.md']) assert.ok(files.includes(f), f);

  approve(homeDir, 'two');
  assert.match(remoteLog(bare), /two/);
});

test('PR-31: the hold stays through interruption, relinking, a config import and a push of another branch', () => {
  const cases: [string, (m: { homeDir: string; personal: string; bare: string; tmp: string }) => void][] = [
    ['interrupted', ({ homeDir, personal, bare }) => {
      // Cut off after the merge: no upstream yet.
      git(['-C', personal, 'config', '--remove-section', 'branch.main']);
      const again = runCli(['remote', 'add', bare], { homeDir });
      assert.equal(again.status, 1);
      runPrintedRecovery(again.stderr);
      assert.equal(runCli(['remote', 'add', bare], { homeDir }).status, 0);
    }],
    ['relinked', ({ homeDir, bare }) => {
      assert.equal(runCli(['remote', 'remove'], { homeDir }).status, 0);
      const res = runCli(['remote', 'add', bare], { homeDir });
      assert.equal(res.status, 0, res.stderr);
      assert.match(res.stdout, /Nothing was sent/);
    }],
    ['imported', ({ homeDir, bare, tmp }) => {
      const file = path.join(tmp, 'export.json');
      assert.equal(runCli(['config', 'export', file], { homeDir }).status, 0);
      // The export names the remote, as one from a machine set up by init does.
      const settings = JSON.parse(fs.readFileSync(file, 'utf8')) as { spaces: { remote?: string }[] };
      settings.spaces[0].remote = bare;
      fs.writeFileSync(file, JSON.stringify(settings));
      setPushMode(homeDir, 'ask');
      const res = runCli(['config', 'import', file, '--yes'], { homeDir });
      assert.equal(res.status, 0, res.stderr);
      assert.equal(loadConfig(homeDir).roots.personal?.pushMode, 'auto');
    }],
    ['other branch', ({ homeDir, personal }) => {
      git(['-C', personal, 'checkout', '-q', '--no-track', '-b', 'side', 'origin/side']);
      const res = runCli(['push'], { homeDir });
      assert.equal(res.status, 0, res.stderr);
      git(['-C', personal, 'checkout', '-q', 'main']);
    }],
  ];
  for (const [name, act] of cases) {
    const tmp = makeTempDir('v03-pr31-');
    const m = twoMemories(tmp);
    git(['-C', m.bare, 'branch', 'side', 'main']);
    assert.equal(runCli(['remote', 'add', m.bare], { homeDir: m.homeDir }).status, 0);
    const before = refs(m.bare);
    act({ ...m, tmp });
    approve(m.homeDir, 'later');
    assert.equal(refs(m.bare), before, name);
  }
});

test('PR-31: a hold also covers a new link to an empty remote', () => {
  const tmp = makeTempDir('v03-pr31b-');
  const { homeDir } = joined(tmp);
  assert.equal(runCli(['remote', 'remove'], { homeDir }).status, 0);
  const empty = bareRemote(path.join(tmp, 'empty.git'));
  const res = runCli(['remote', 'add', empty], { homeDir });
  assert.equal(res.status, 0, res.stderr);
  assert.equal(refs(empty), '');
  assert.equal(runCli(['push'], { homeDir }).status, 0);
  approve(homeDir, 'later');
  assert.match(remoteLog(empty), /later/);
});

test('PR-32: a conflict after joining keeps both histories and the hold', () => {
  const tmp = makeTempDir('v03-pr32-');
  const { homeDir, personal, bare } = joined(tmp);
  const other = path.join(tmp, 'other-machine');
  git(['clone', '-q', bare, other]);
  commitMarkdownFile(other, 'mine-a.md', ENTRY('Mine A from elsewhere'));
  git(['-C', other, 'push', '-q']);
  const before = refs(bare);
  const joinedHead = head(personal);

  const res = approve(homeDir, 'later');
  assert.match(res.stdout, /could not pull before commit/);
  assert.equal(git(['-C', personal, 'rev-parse', 'HEAD~1']), joinedHead);
  const localHead = head(personal);
  const push = runCli(['push'], { homeDir });
  assert.equal(push.status, 1);
  assert.match(push.stderr, /conflict in mine-a\.md/);
  assert.equal(head(personal), localHead);
  assert.equal(git(['-C', personal, 'status', '--porcelain']), '');
  assert.equal(refs(bare), before);
  assert.match(approve(homeDir, 'even-later').stdout, /nothing is sent automatically/);
  assert.equal(refs(bare), before);
});

test('PR-32: remote commits that do not conflict come in and both histories stay', () => {
  const tmp = makeTempDir('v03-pr32b-');
  const { homeDir, personal, bare } = joined(tmp);
  const mine = git(['-C', personal, 'rev-parse', 'HEAD^1']);
  const other = path.join(tmp, 'other-machine');
  git(['clone', '-q', bare, other]);
  commitMarkdownFile(other, 'elsewhere.md', ENTRY('Elsewhere'));
  git(['-C', other, 'push', '-q']);

  assert.doesNotMatch(approve(homeDir, 'later').stdout, /could not pull/);
  assert.ok(rootFiles(personal).includes('elsewhere.md'));
  git(['-C', personal, 'merge-base', '--is-ancestor', mine, 'HEAD']);
  assert.equal(runCli(['push'], { homeDir }).status, 0);
  assert.equal(git(['-C', bare, 'rev-parse', 'main']), head(personal));
});

test('PR-33: a push failure older than every unpushed commit is not reported; a current one is', () => {
  const tmp = makeTempDir('v03-pr33-');
  const a = linkedPersonal(tmp);
  commitMarkdownFile(a.personal, 'old.md', ENTRY('Old entry'));
  git(['-C', a.personal, 'push']);
  const stateFile = path.join(getStateDir(a.homeDir), 'personal-remote.json');
  fs.mkdirSync(getStateDir(a.homeDir), { recursive: true });
  const setFailure = (at: Date): void =>
    fs.writeFileSync(stateFile, JSON.stringify({ pushFailed: { reason: 'GH007 private email', at: at.toISOString() } }));

  // The failure predates a new commit; the old commits were pushed with a plain `git push`.
  setFailure(new Date(Date.now() - 3600_000));
  commitMarkdownFile(a.personal, 'new.md', ENTRY('New entry'));
  const stale = runCli(['status'], { homeDir: a.homeDir }).stdout;
  assert.match(stale, /1 commit\(s\) not pushed to origin/);
  assert.doesNotMatch(stale, /push failed/);

  // A failure recorded after the commit is still reported.
  setFailure(new Date(Date.now() + 3600_000));
  assert.match(runCli(['status'], { homeDir: a.homeDir }).stdout, /push failed \(GH007 private email\)/);

  // A rebase gives the failed commit a new committer time; its failure is still current.
  const hoursAgo = (h: number) => new Date(Date.now() - h * 3600_000);
  git(['-C', a.personal, 'commit', '--amend', '--no-edit', '--quiet', `--date=${hoursAgo(2).toISOString()}`]);
  setFailure(hoursAgo(1));
  const other = path.join(tmp, 'other');
  git(['clone', '--quiet', a.bare, other]);
  commitMarkdownFile(other, 'other.md', ENTRY('Other entry'));
  git(['-C', other, 'push', '--quiet']);
  const before = git(['-C', a.personal, 'rev-parse', 'HEAD']);
  git(['-C', a.personal, 'pull', '--rebase', '--quiet']);
  assert.notEqual(git(['-C', a.personal, 'rev-parse', 'HEAD']), before);
  assert.match(runCli(['status'], { homeDir: a.homeDir }).stdout, /push failed \(GH007 private email\); 1 commit/);

  // A newer commit next to the failed one does not make the failure stale.
  commitMarkdownFile(a.personal, 'newer.md', ENTRY('Newer entry'));
  assert.match(runCli(['status'], { homeDir: a.homeDir }).stdout, /push failed \(GH007 private email\); 2 commit/);
});
