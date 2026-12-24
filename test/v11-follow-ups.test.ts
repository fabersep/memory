import test from 'node:test';
import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as path from 'node:path';
import {
  applyImportSettings,
  BUILTIN_CLIENTS,
  getConfigPath,
  gitInitSoloRepo,
  loadConfig,
  normalizeRemoteForIdentity,
  saveConfig,
} from '../src/index.js';
import {
  commitMarkdownFile,
  createBareRemoteWithMain,
  git,
  makeTempDir,
  runCli,
} from './helpers.js';

function importFile(remote: string, projects: Record<string, { enabledSpaces: string[] }> = {}) {
  return {
    version: 1 as const,
    tokenBudget: 1500,
    staleDays: 90,
    similarityThreshold: 0.6,
    spaces: [{ name: 'personal', isDefault: true, remote, everywhere: true }],
    projects,
  };
}

/** An empty bare remote: reachable, nothing pushed (no push to a default branch is needed). */
function emptyBareRemote(tmp: string, name: string): string {
  const dir = path.join(tmp, name, 'remote.git');
  fs.mkdirSync(dir, { recursive: true });
  git(['init', '--bare', '-b', 'main', dir]);
  return dir;
}

function freshHome(tmp: string) {
  const homeDir = path.join(tmp, 'home');
  const userHome = path.join(tmp, 'user');
  fs.mkdirSync(userHome, { recursive: true });
  return { homeDir, userHome };
}

test('SPC-150: project identity ignores path case on case-insensitive hosts only', () => {
  assert.equal(normalizeRemoteForIdentity('https://github.com/Org/App.git'), 'github.com/org/app');
  assert.equal(normalizeRemoteForIdentity('git@GitHub.com:ORG/app.git'), 'github.com/org/app');
  assert.equal(normalizeRemoteForIdentity('https://gitlab.com/Group/Sub/Repo'), 'gitlab.com/group/sub/repo');
  // other hosts may be case-sensitive: the path is kept
  assert.equal(normalizeRemoteForIdentity('https://git.example.com/Org/App.git'), 'git.example.com/Org/App');
});

test('SPC-151: enables stored under an old mixed-case project id still apply and are merged', () => {
  const tmp = makeTempDir();
  const { homeDir, userHome } = freshHome(tmp);
  const personalDir = path.join(tmp, 'personal');
  assert.equal(runCli(['setup', personalDir], { homeDir, userHome }).status, 0);
  assert.equal(runCli(['space', 'add', 'acme', '--yes'], { homeDir, userHome }).status, 0);

  // Old config: two entries that differ only by case, plus a path-based and a non-GitHub id.
  const cfgPath = getConfigPath(homeDir);
  const cfg = JSON.parse(fs.readFileSync(cfgPath, 'utf8'));
  cfg.projects = {
    'github.com/Org/App': { id: 'github.com/Org/App', enabledSpaces: ['acme'], lastFolders: ['/a'] },
    'github.com/org/app': { id: 'github.com/org/app', enabledSpaces: ['beta'], lastFolders: ['/b'] },
    'git.example.com/Org/App': { id: 'git.example.com/Org/App', enabledSpaces: ['acme'], lastFolders: [] },
    '/Work/Local': { id: '/Work/Local', isPathBased: true, enabledSpaces: ['acme'], lastFolders: [] },
  };
  fs.writeFileSync(cfgPath, JSON.stringify(cfg));

  const loaded = loadConfig(homeDir);
  assert.deepEqual(Object.keys(loaded.projects!).sort(), [
    '/Work/Local',
    'git.example.com/Org/App',
    'github.com/org/app',
  ]);
  assert.deepEqual(loaded.projects!['github.com/org/app'].enabledSpaces, ['acme', 'beta']);
  assert.equal(loaded.projects!['github.com/org/app'].id, 'github.com/org/app');
  assert.deepEqual(loaded.projects!['github.com/org/app'].lastFolders, ['/a', '/b']);

  // A clone whose origin uses another letter case sees the old enable.
  const clone = path.join(tmp, 'clone');
  gitInitSoloRepo(clone);
  git(['-C', clone, 'remote', 'add', 'origin', 'https://github.com/ORG/App.git']);
  const shown = runCli(['space'], { homeDir, userHome, cwd: clone });
  assert.equal(shown.status, 0, shown.stderr);
  assert.match(shown.stdout, /acme.*on/i);
});

test('SPC-152: import of the default space refuses an existing repository with another origin', () => {
  const tmp = makeTempDir();
  const { homeDir, userHome } = freshHome(tmp);
  const remote = emptyBareRemote(tmp, 'r1');
  const other = emptyBareRemote(tmp, 'r2');
  const folder = path.join(tmp, 'existing');
  gitInitSoloRepo(folder);
  git(['-C', folder, 'remote', 'add', 'origin', other]);
  const headBefore = git(['-C', folder, 'rev-parse', 'HEAD']);

  const res = applyImportSettings(loadConfig(homeDir), importFile(remote), {
    homeDir,
    userHome,
    folderOverrides: { personal: folder },
  });
  assert.equal(res.ok, false);
  assert.match(res.errors.join('\n'), /differs from the export remote/);
  assert.equal(git(['-C', folder, 'remote', 'get-url', 'origin']), other);
  assert.equal(git(['-C', folder, 'rev-parse', 'HEAD']), headBefore);
  assert.equal((loadConfig(homeDir).spaces ?? []).length, 0);
});

test('SPC-153: import of the default space keeps an existing repository with the same origin', () => {
  const tmp = makeTempDir();
  const { homeDir, userHome } = freshHome(tmp);
  const remote = emptyBareRemote(tmp, 'r1');
  const folder = path.join(tmp, 'existing');
  gitInitSoloRepo(folder);
  git(['-C', folder, 'remote', 'add', 'origin', remote]);

  const res = applyImportSettings(loadConfig(homeDir), importFile(remote), {
    homeDir,
    userHome,
    folderOverrides: { personal: folder },
  });
  assert.equal(res.ok, true, res.errors.join('\n'));
  assert.equal(git(['-C', folder, 'remote', 'get-url', 'origin']), remote);
  assert.equal(loadConfig(homeDir).spaces?.[0].path, folder);
});

test('SPC-161: import refuses a repository with other content', () => {
  const tmp = makeTempDir();
  const { homeDir, userHome } = freshHome(tmp);
  const remote = emptyBareRemote(tmp, 'r1');

  const foreign = path.join(tmp, 'foreign');
  gitInitSoloRepo(foreign);
  commitMarkdownFile(foreign, 'src.ts', 'export const x = 1;\n');
  const refused = applyImportSettings(loadConfig(homeDir), importFile(remote), {
    homeDir,
    userHome,
    folderOverrides: { personal: foreign },
  });
  assert.equal(refused.ok, false);
  assert.equal((loadConfig(homeDir).spaces ?? []).length, 0);

});

test('SPC-154: an imported project id in another case merges into the canonical id', () => {
  const tmp = makeTempDir();
  const { homeDir, userHome } = freshHome(tmp);
  const personalDir = path.join(tmp, 'personal');
  assert.equal(runCli(['setup', personalDir], { homeDir, userHome }).status, 0);
  assert.equal(runCli(['space', 'add', 'acme', '--yes'], { homeDir, userHome }).status, 0);
  const cfg = loadConfig(homeDir);
  cfg.projects = { 'github.com/org/app': { id: 'github.com/org/app', enabledSpaces: ['beta'], lastFolders: [] } };
  const res = applyImportSettings(
    cfg,
    {
      ...importFile(''),
      spaces: [{ name: 'acme', everywhere: false }],
      projects: { 'github.com/Org/App': { enabledSpaces: ['acme'] } },
    },
    { homeDir, userHome },
  );
  assert.equal(res.ok, true, res.errors.join('\n'));
  assert.deepEqual(Object.keys(loadConfig(homeDir).projects!), ['github.com/org/app']);
  assert.deepEqual(loadConfig(homeDir).projects!['github.com/org/app'].enabledSpaces, ['acme', 'beta']);
});

function importInto(tmp: string, folder: string, remote?: string) {
  const { homeDir, userHome } = freshHome(tmp);
  const file = importFile(remote ?? '');
  if (!remote) delete (file.spaces[0] as { remote?: string }).remote;
  const res = applyImportSettings(loadConfig(homeDir), file, {
    homeDir,
    userHome,
    folderOverrides: { personal: folder },
  });
  return { res, homeDir, userHome, spaces: loadConfig(homeDir).spaces ?? [] };
}

function codeRepo(dir: string): string {
  gitInitSoloRepo(dir);
  commitMarkdownFile(dir, 'src.ts', 'export const x = 1;\n');
  return dir;
}

test('SPC-155: import refuses a folder inside another repository and leaves that repository alone', () => {
  const tmp = makeTempDir();
  const outer = codeRepo(path.join(tmp, 'outer'));
  fs.mkdirSync(path.join(outer, 'sub'));
  for (const folder of [path.join(outer, 'sub'), path.join(outer, 'new')]) {
    const { res, spaces } = importInto(tmp, folder, emptyBareRemote(tmp, path.basename(folder)));
    assert.equal(res.ok, false);
    assert.match(res.errors.join('\n'), /inside another Git repository/);
    assert.equal(spaces.length, 0);
  }
  assert.equal(git(['-C', outer, 'remote']), '');
});

test('SPC-156: import without a remote refuses a repository holding other content', () => {
  const tmp = makeTempDir();
  const { res, spaces } = importInto(tmp, codeRepo(path.join(tmp, 'code')));
  assert.equal(res.ok, false);
  assert.equal(spaces.length, 0);

  const linked = path.join(tmp, 'linked');
  gitInitSoloRepo(linked);
  git(['-C', linked, 'remote', 'add', 'origin', emptyBareRemote(tmp, 'r1')]);
  assert.match(importInto(tmp, linked).res.errors.join('\n'), /the export names none/);
});

test('SPC-157: import refuses a repository that follows another remote or pushes elsewhere', () => {
  const tmp = makeTempDir();
  const remote = emptyBareRemote(tmp, 'r1');
  const other = emptyBareRemote(tmp, 'r2');

  const upstreamOnly = path.join(tmp, 'upstream-only');
  gitInitSoloRepo(upstreamOnly);
  git(['-C', upstreamOnly, 'remote', 'add', 'upstream', other]);
  assert.equal(importInto(tmp, upstreamOnly, remote).res.ok, false);
  assert.equal(git(['-C', upstreamOnly, 'remote']), 'upstream');

  const pushElsewhere = path.join(tmp, 'push-elsewhere');
  gitInitSoloRepo(pushElsewhere);
  git(['-C', pushElsewhere, 'remote', 'add', 'origin', remote]);
  git(['-C', pushElsewhere, 'remote', 'set-url', '--push', 'origin', other]);
  assert.equal(importInto(tmp, pushElsewhere, remote).res.ok, false);
});

test('SPC-158: import keeps an existing repository only when it can already sync, and never changes it', () => {
  const tmp = makeTempDir();
  const { bareDir } = createBareRemoteWithMain(tmp);
  const snapshot = (dir: string) =>
    [
      fs.readFileSync(path.join(dir, '.git', 'config'), 'utf8'),
      git(['-C', dir, 'for-each-ref']),
      String(fs.existsSync(path.join(dir, '.git', 'FETCH_HEAD'))),
    ].join('\n');
  const refusedUnchanged = (dir: string) => {
    const before = snapshot(dir);
    const { res, spaces } = importInto(makeTempDir(), dir, bareDir);
    assert.equal(res.ok, false, dir);
    assert.equal(spaces.length, 0);
    assert.equal(snapshot(dir), before);
  };
  const clone = (name: string) => {
    const dir = path.join(tmp, name);
    git(['clone', bareDir, dir]);
    return dir;
  };

  const noOrigin = clone('no-origin');
  git(['-C', noOrigin, 'remote', 'remove', 'origin']);
  refusedUnchanged(noOrigin);

  const noUpstream = clone('no-upstream');
  git(['-C', noUpstream, 'branch', '--unset-upstream']);
  refusedUnchanged(noUpstream);

  const elsewhere = clone('elsewhere');
  git(['-C', elsewhere, 'remote', 'add', 'other', emptyBareRemote(tmp, 'r9')]);
  git(['-C', elsewhere, 'config', 'branch.main.remote', 'other']);
  refusedUnchanged(elsewhere);

  const { res, homeDir, userHome } = importInto(tmp, clone('linked'), bareDir);
  assert.equal(res.ok, true, res.errors.join('\n'));
  const synced = runCli(['sync'], { homeDir, userHome });
  assert.equal(synced.status, 0, synced.stderr);

  // The remote moves on: a clone that has not fetched it, and then one whose branch is gone.
  const behind = clone('behind');
  const writer = clone('writer');
  commitMarkdownFile(writer, 'later.md', 'later\n');
  git(['-C', writer, 'push', 'origin', 'HEAD:main']);
  refusedUnchanged(behind);
  git(['-C', writer, 'push', 'origin', 'HEAD:other']);
  git(['-C', bareDir, 'update-ref', '-d', 'refs/heads/main']);
  refusedUnchanged(writer);
});

test('SPC-159: import refuses a named space folder that follows another origin', () => {
  const tmp = makeTempDir();
  const { homeDir, userHome } = freshHome(tmp);
  const folder = path.join(tmp, 'acme');
  gitInitSoloRepo(folder);
  git(['-C', folder, 'remote', 'add', 'origin', emptyBareRemote(tmp, 'r2')]);
  const res = applyImportSettings(
    loadConfig(homeDir),
    { ...importFile(''), spaces: [{ name: 'acme', remote: emptyBareRemote(tmp, 'r1'), everywhere: false }] },
    { homeDir, userHome, folderOverrides: { acme: folder } },
  );
  assert.equal(res.ok, false);
  assert.equal((loadConfig(homeDir).spaces ?? []).some((sp) => sp.name === 'acme'), false);
});

test('SPC-160: settings are backed up once before old project ids are rewritten', () => {
  const tmp = makeTempDir();
  const { homeDir } = freshHome(tmp);
  const cfgPath = getConfigPath(homeDir);
  const old = JSON.stringify({
    version: 1,
    projects: { 'github.com/Org/App': { id: 'github.com/Org/App', enabledSpaces: ['acme'], lastFolders: [] } },
  });
  fs.mkdirSync(homeDir, { recursive: true });
  fs.writeFileSync(cfgPath, old);
  saveConfig(loadConfig(homeDir), homeDir);
  saveConfig(loadConfig(homeDir), homeDir);
  assert.equal(fs.readFileSync(`${cfgPath}.pre-lowercase.bak`, 'utf8'), old);
  if (process.platform !== 'win32') {
    assert.equal(fs.statSync(`${cfgPath}.pre-lowercase.bak`).mode & 0o777, 0o600);
  }
});

test('SPC-162: import refuses a bare repository and a remote that looks like a command option', () => {
  const tmp = makeTempDir();
  const bare = emptyBareRemote(tmp, 'bare');
  assert.match(importInto(tmp, bare).res.errors.join('\n'), /bare repository/);

  const marker = path.join(tmp, 'ran');
  const folder = path.join(tmp, 'plain');
  const { res } = importInto(tmp, folder, `--upload-pack=touch ${marker}`);
  assert.equal(res.ok, false);
  assert.equal(fs.existsSync(marker), false);
  assert.equal(fs.existsSync(folder), false);

  const { homeDir, userHome } = freshHome(tmp);
  const here = path.join(tmp, 'here');
  git(['clone', bare, here]);
  const file = path.join(tmp, 'named.json');
  const spaces = [{ name: 'acme', remote: ` --upload-pack=touch ${marker};`, everywhere: false }];
  fs.writeFileSync(file, JSON.stringify({ ...importFile(''), spaces }));
  const named = runCli(['config', 'import', file, '--yes'], { homeDir, userHome, cwd: here });
  assert.notEqual(named.status, 0);
  assert.equal(fs.existsSync(marker), false);
});

test('SPC-162: adding a space never hands an option-like remote to Git as an option', () => {
  const tmp = makeTempDir();
  const { homeDir, userHome } = freshHome(tmp);
  const here = path.join(tmp, 'here');
  git(['clone', emptyBareRemote(tmp, 'r1'), here]);
  const marker = path.join(tmp, 'ran');
  // git takes --upload-pack only if it reads the address as an option and then uses the folder's origin
  const added = runCli(['space', 'add', 'acme', `--remote=--upload-pack=touch ${marker};`, '--yes'], {
    homeDir,
    userHome,
    cwd: here,
  });
  assert.notEqual(added.status, 0);
  assert.equal(fs.existsSync(marker), false);
});

test('SPC-162: every clone hands the remote to Git after the option separator', () => {
  const tmp = makeTempDir();
  const { bareDir } = createBareRemoteWithMain(tmp);
  const clones = (name: string, args: string[]): string[] => {
    const { homeDir, userHome } = freshHome(path.join(tmp, name));
    const trace = path.join(tmp, `${name}.trace`);
    const res = runCli(args, { homeDir, userHome, env: { GIT_TRACE: trace } });
    assert.equal(res.status, 0, res.stderr);
    return fs.readFileSync(trace, 'utf8').split('\n').filter((l) => l.includes('built-in: git clone '));
  };
  const file = path.join(tmp, 'settings.json');
  fs.writeFileSync(file, JSON.stringify(importFile(bareDir)));
  const runs: Record<string, string[]> = {
    space: ['space', 'add', 'acme', `--remote=${bareDir}`, '--path', path.join(tmp, 'space-folder'), '--yes'],
    readonly: ['setup', '--read-only', bareDir, path.join(tmp, 'readonly-folder')],
    team: ['setup', '--team', bareDir, '--path', path.join(tmp, 'team-folder')],
    import: ['config', 'import', file, '--yes'],
  };
  for (const [name, args] of Object.entries(runs)) {
    const lines = clones(name, args);
    assert.ok(lines.length > 0, `${name}: no clone ran`);
    for (const line of lines) assert.match(line, /git clone -- /, name);
  }
});

test('CTI-212: built-in Codex models are ones the installed Codex CLI lists', () => {
  const codex = BUILTIN_CLIENTS.find((c) => c.name === 'codex')!;
  const ids = codex.models!.map((m) => m.id);
  assert.deepEqual(ids, ['gpt-6-luna', 'gpt-6.2-sol']);
  assert.deepEqual(codex.models!.filter((m) => m.cheapest).map((m) => m.id), ['gpt-6-luna']);
});
