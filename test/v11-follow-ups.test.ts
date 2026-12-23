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
} from '../src/index.js';
import { commitMarkdownFile, git, makeTempDir, runCli } from './helpers.js';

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
  const headBefore = git(['-C', folder, 'rev-parse', '--git-dir']);

  const res = applyImportSettings(loadConfig(homeDir), importFile(remote), {
    homeDir,
    userHome,
    folderOverrides: { personal: folder },
  });
  assert.equal(res.ok, false);
  assert.match(res.errors.join('\n'), /already is a repository with origin/);
  assert.equal(git(['-C', folder, 'remote', 'get-url', 'origin']), other);
  assert.equal(git(['-C', folder, 'rev-parse', '--git-dir']), headBefore);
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

test('SPC-152: import refuses a repository with foreign content and adds a missing origin to a memory repository', () => {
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

  const mine = path.join(tmp, 'mine');
  gitInitSoloRepo(mine);
  const kept = applyImportSettings(loadConfig(homeDir), importFile(remote), {
    homeDir,
    userHome,
    folderOverrides: { personal: mine },
  });
  assert.equal(kept.ok, true, kept.errors.join('\n'));
  assert.equal(git(['-C', mine, 'remote', 'get-url', 'origin']), remote);
});

test('SPC-154: an imported project id in another case merges into the canonical id', () => {
  const tmp = makeTempDir();
  const { homeDir, userHome } = freshHome(tmp);
  const personalDir = path.join(tmp, 'personal');
  assert.equal(runCli(['setup', personalDir], { homeDir, userHome }).status, 0);
  assert.equal(runCli(['space', 'add', 'acme', '--yes'], { homeDir, userHome }).status, 0);
  const cfg = loadConfig(homeDir);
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
});

test('CTI-212: built-in Codex models are ones the installed Codex CLI lists', () => {
  const codex = BUILTIN_CLIENTS.find((c) => c.name === 'codex')!;
  const ids = codex.models!.map((m) => m.id);
  assert.deepEqual(ids, ['gpt-6-luna', 'gpt-6.2-sol']);
  assert.equal(codex.models!.filter((m) => m.cheapest).length, 1);
});
