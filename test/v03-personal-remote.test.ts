import * as assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { test } from 'node:test';
import {
  createProposal,
  FaberMemoryMcpServer,
  getCompiledL0Path,
  loadConfig,
  recordSuccessfulPull,
  runDoctor,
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

test('PR-04: remote add stops on a remote with entries and unrelated history', () => {
  const tmp = makeTempDir('v03-pr04-');
  const { homeDir, personal } = initPersonal(tmp);
  commitMarkdownFile(personal, 'a.md', ENTRY('Rule A'));
  const headBefore = git(['-C', personal, 'rev-parse', 'HEAD']);
  const configBefore = JSON.stringify(loadConfig(homeDir));
  const bare = bareRemote(path.join(tmp, 'remote.git'));
  const seed = path.join(tmp, 'seed');
  git(['clone', bare, seed]);
  commitMarkdownFile(seed, 'other.md', ENTRY('Other rule'));
  git(['-C', seed, 'push', 'origin', 'HEAD:main']);

  const res = runCli(['remote', 'add', bare], { homeDir });
  assert.equal(res.status, 1);
  assert.match(res.stderr, /unrelated history/);
  assert.match(res.stderr, /allow-unrelated-histories/);
  assert.equal(git(['-C', personal, 'rev-parse', 'HEAD']), headBefore);
  assert.equal(git(['-C', personal, 'remote']), '');
  assert.equal(JSON.stringify(loadConfig(homeDir)), configBefore);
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

test('PR-15: setup --remote on a new machine takes over a remote that holds entries', () => {
  const tmp = makeTempDir('v03-pr15-');
  const a = { bare: bareRemote(path.join(tmp, 'remote.git')) };
  const seed = path.join(tmp, 'seed');
  git(['clone', a.bare, seed]);
  commitMarkdownFile(seed, 'first.md', ENTRY('First entry'));
  git(['-C', seed, 'push', 'origin', 'HEAD:main']);

  const homeDir = path.join(tmp, 'second-home');
  const personal = path.join(tmp, 'second-personal');
  const res = runCli(['setup', personal, '--remote', a.bare], { homeDir });
  assert.equal(res.status, 0, res.stderr);
  assert.ok(fs.existsSync(path.join(personal, 'first.md')));
  assert.equal(git(['-C', personal, 'rev-parse', 'HEAD']), git(['--git-dir', a.bare, 'rev-parse', 'main']));
  assert.equal(git(['-C', personal, 'rev-parse', '--abbrev-ref', '@{u}']), 'origin/main');
  assert.doesNotMatch(runCli(['status'], { homeDir }).stdout, /not pushed/);
});

test('PR-15: a root with its own entries is still left untouched by setup --remote', () => {
  const tmp = makeTempDir('v03-pr15b-');
  const bare = bareRemote(path.join(tmp, 'remote.git'));
  const seed = path.join(tmp, 'seed');
  git(['clone', bare, seed]);
  commitMarkdownFile(seed, 'first.md', ENTRY('First entry'));
  git(['-C', seed, 'push', 'origin', 'HEAD:main']);

  const { homeDir, personal } = initPersonal(tmp, 'other');
  commitMarkdownFile(personal, 'mine.md', ENTRY('Mine'));
  const headBefore = git(['-C', personal, 'rev-parse', 'HEAD']);
  const res = runCli(['setup', personal, '--remote', bare], { homeDir });
  assert.equal(res.status, 1);
  assert.match(res.stderr, /unrelated history/);
  assert.equal(git(['-C', personal, 'rev-parse', 'HEAD']), headBefore);
  assert.equal(git(['-C', personal, 'remote']), '');
});

test('PR-16: --help on any command prints help and changes nothing', () => {
  const tmp = makeTempDir('v03-pr16-');
  const homeDir = path.join(tmp, 'home');
  const personal = path.join(tmp, 'personal');
  for (const args of [['setup', personal, '--help'], ['setup', '-h'], ['version', '--help'], ['history', '--show', '-h'], ['remote', '--help'], ['init', '--help'], ['history', '-h'], ['restore', '-h']]) {
    const res = runCli(args, { homeDir });
    assert.equal(res.status, 0, res.stderr);
    assert.match(res.stdout, /Commands:|faber-memory history/);
  }
  assert.equal(fs.existsSync(personal), false);
  assert.equal(fs.existsSync(path.join(homeDir, 'config.json')), false);
});

function seededRemote(tmp: string, branch = 'main', file = 'first.md'): string {
  const bare = path.join(tmp, 'remote.git');
  git(['init', '--bare', '-b', branch, bare]);
  const seed = path.join(tmp, 'seed');
  git(['clone', bare, seed]);
  commitMarkdownFile(seed, file, ENTRY('First entry'));
  git(['-C', seed, 'push', 'origin', `HEAD:${branch}`]);
  return bare;
}

const refs = (bare: string) => git(['--git-dir', bare, 'for-each-ref', '--format=%(refname) %(objectname)']);

test('PR-15: a new machine follows a remote whose default branch is master', () => {
  const tmp = makeTempDir('v03-pr15c-');
  const bare = seededRemote(tmp, 'master');
  const homeDir = path.join(tmp, 'home');
  const userHome = path.join(tmp, 'user');

  const res = runCli(['setup', '--remote', bare], { homeDir, userHome });
  assert.equal(res.status, 0, res.stderr);
  const personal = path.join(userHome, '.faber', 'memory');
  assert.ok(fs.existsSync(path.join(personal, 'first.md')));
  assert.equal(git(['-C', personal, 'rev-parse', '--abbrev-ref', '@{u}']), 'origin/master');
  assert.equal(git(['--git-dir', bare, 'for-each-ref', '--format=%(refname)']), 'refs/heads/master');
  assert.equal(loadConfig(homeDir).roots.personal?.defaultBranch, 'master');
});

test('PR-15: a global merge.ff=only does not block the takeover', () => {
  const tmp = makeTempDir('v03-pr15d-');
  const bare = seededRemote(tmp);
  const gitConfig = path.join(tmp, 'gitconfig');
  fs.writeFileSync(gitConfig, '[merge]\n\tff = only\n');

  const personal = path.join(tmp, 'personal');
  const res = runCli(['setup', personal, '--remote', bare], {
    homeDir: path.join(tmp, 'home'),
    env: { GIT_CONFIG_GLOBAL: gitConfig },
  });
  assert.equal(res.status, 0, res.stderr);
  assert.ok(fs.existsSync(path.join(personal, 'first.md')));
});

test('PR-04: a root that is not new stops and nothing changes', () => {
  // [name, remote branch, remote file, prepare the local root]
  const cases: [string, string, string, (dir: string) => void][] = [
    ['deleted entry', 'main', 'first.md', (dir) => {
      commitMarkdownFile(dir, 'secret.md', ENTRY('Secret'));
      git(['-C', dir, 'rm', '-q', 'secret.md']);
      git(['-C', dir, 'commit', '-qm', 'drop']);
    }],
    ['non-ASCII entry name', 'main', 'first.md', (dir) => commitMarkdownFile(dir, '\u00f6zel.md', ENTRY('Mine'))],
    ['other default branch', 'master', 'first.md', (dir) => commitMarkdownFile(dir, 'mine.md', ENTRY('Mine'))],
  ];
  for (const [name, branch, file, prepare] of cases) {
    const tmp = makeTempDir('v03-pr04b-');
    const bare = seededRemote(tmp, branch, file);
    const { homeDir, personal } = initPersonal(tmp, 'other');
    prepare(personal);
    const snapshot = () => [
      git(['-C', personal, 'for-each-ref', '--format=%(refname) %(objectname)']),
      git(['-C', personal, 'config', '--local', '--list']),
      fs.readFileSync(path.join(homeDir, 'config.json'), 'utf8'),
      refs(bare),
    ];
    const before = snapshot();
    const res = runCli(['setup', '--remote', bare], { homeDir });
    assert.equal(res.status, 1, name);
    assert.match(res.stderr, /unrelated history/, name);
    assert.deepEqual(snapshot(), before, name);
  }
});

test('PR-04: a folder inside another repository is not taken over', () => {
  const tmp = makeTempDir('v03-pr04c-');
  const bare = seededRemote(tmp);
  const project = path.join(tmp, 'project');
  git(['init', '-q', '-b', 'main', project]);
  git(['-C', project, 'config', 'user.name', 'Test User']);
  git(['-C', project, 'config', 'user.email', 'test@example.com']);
  commitMarkdownFile(project, 'code.txt', 'code\n');
  fs.mkdirSync(path.join(project, 'notes'));
  const before = refs(bare);

  const res = runCli(['setup', path.join(project, 'notes'), '--remote', bare], { homeDir: path.join(tmp, 'home') });
  assert.equal(res.status, 1);
  assert.match(res.stderr, /inside another Git repository/);
  assert.equal(refs(bare), before);
  assert.equal(git(['-C', project, 'remote']), '');
});

test('PR-04: log.showRoot=false does not make a root with entries look new', () => {
  const tmp = makeTempDir('v03-pr04d-');
  const bare = seededRemote(tmp);
  const personal = path.join(tmp, 'personal');
  git(['init', '-q', '-b', 'main', personal]);
  commitMarkdownFile(personal, 'mine.md', ENTRY('Mine'));
  const gitConfig = path.join(tmp, 'gitconfig');
  fs.writeFileSync(gitConfig, '[log]\n\tshowRoot = false\n');
  const before = refs(bare);

  const res = runCli(['setup', personal, '--remote', bare], {
    homeDir: path.join(tmp, 'home'),
    env: { GIT_CONFIG_GLOBAL: gitConfig },
  });
  assert.equal(res.status, 1);
  assert.match(res.stderr, /unrelated history/);
  assert.equal(refs(bare), before);
});

test('PR-04: nothing is committed in a surrounding repository that has no commit yet', () => {
  const tmp = makeTempDir('v03-pr04e-');
  const bare = seededRemote(tmp);
  const project = path.join(tmp, 'project');
  git(['init', '-q', '-b', 'main', project]);
  fs.writeFileSync(path.join(project, 'staged.txt'), 'staged\n');
  git(['-C', project, 'add', 'staged.txt']);

  for (const command of ['setup', 'init']) {
    const res = runCli([command, path.join(project, 'notes'), '--remote', bare], { homeDir: path.join(tmp, `home-${command}`) });
    assert.equal(res.status, 1, command);
    assert.match(res.stderr, /inside another Git repository/, command);
    assert.equal(git(['-C', project, 'for-each-ref']), '', command);
    assert.equal(fs.existsSync(path.join(project, 'notes')), false, command);
  }
});

test('PR-04: an ignored file that the join would overwrite stops it', () => {
  const tmp = makeTempDir('v03-pr04f-');
  const bare = seededRemote(tmp);
  const { homeDir, personal } = initPersonal(tmp);
  fs.appendFileSync(path.join(personal, '.git', 'info', 'exclude'), 'first.md\n');
  fs.writeFileSync(path.join(personal, 'first.md'), 'my bytes\n');
  const before = refs(bare);

  const res = runCli(['remote', 'add', bare], { homeDir });
  assert.equal(res.status, 1);
  assert.match(res.stderr, /would be overwritten: first\.md/);
  assert.equal(fs.readFileSync(path.join(personal, 'first.md'), 'utf8'), 'my bytes\n');
  assert.equal(refs(bare), before);
  assert.equal(git(['-C', personal, 'remote']), '');
});

test('PR-15: a valid default branch name such as release+stable is followed', () => {
  const tmp = makeTempDir('v03-pr15e-');
  const bare = seededRemote(tmp, 'release+stable');
  const personal = path.join(tmp, 'personal');

  const res = runCli(['setup', personal, '--remote', bare], { homeDir: path.join(tmp, 'home') });
  assert.equal(res.status, 0, res.stderr);
  assert.equal(git(['-C', personal, 'rev-parse', '--abbrev-ref', '@{u}']), 'origin/release+stable');
});

test('PR-04: the manual steps quote a branch name a shell would interpret', () => {
  const tmp = makeTempDir('v03-pr04g-');
  const bare = seededRemote(tmp, 'x;$(id)');
  const { homeDir, personal } = initPersonal(tmp);
  commitMarkdownFile(personal, 'mine.md', ENTRY('Mine'));

  const res = runCli(['remote', 'add', bare], { homeDir });
  assert.equal(res.status, 1);
  assert.match(res.stderr, /git merge --allow-unrelated-histories 'origin\/x;\$\(id\)'/);
  assert.match(res.stderr, /git push -u origin 'HEAD:x;\$\(id\)'/);
});

test('PR-04: interactive init refuses a nested folder when the remote comes from the prompt', () => {
  const tmp = makeTempDir('v03-pr04h-');
  const bare = seededRemote(tmp);
  const project = path.join(tmp, 'project');
  git(['init', '-q', '-b', 'main', project]);
  fs.writeFileSync(path.join(project, 'staged.txt'), 'staged\n');
  git(['-C', project, 'add', 'staged.txt']);
  const notes = path.join(project, 'notes');

  const res = runCli(['init'], {
    homeDir: path.join(tmp, 'home'),
    input: `${notes}\n${bare}\n`,
    env: { FABER_MEMORY_ASSUME_TTY: '1' },
  });
  assert.equal(res.status, 1, res.stdout);
  assert.match(res.stderr, /inside another Git repository/);
  assert.equal(git(['-C', project, 'for-each-ref']), '');
  assert.equal(fs.existsSync(notes), false);
});
