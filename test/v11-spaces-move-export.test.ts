import test from 'node:test';
import assert from 'node:assert/strict';
import * as crypto from 'node:crypto';
import * as fs from 'node:fs';
import * as path from 'node:path';
import {
  getDefaultExportPath,
  gitInitSoloRepo,
  loadConfig,
  loadMoves,
  readHeadFile,
  saveConfig,
  saveMoves,
} from '../src/index.js';
import {
  commitMarkdownFile,
  createBareRemoteWithMain,
  git,
  makeTempDir,
  runCli,
} from './helpers.js';

function setupTwoSpaces(tmp: string) {
  const homeDir = path.join(tmp, 'home');
  const userHome = path.join(tmp, 'user');
  const personalDir = path.join(tmp, 'personal');
  fs.mkdirSync(userHome, { recursive: true });
  assert.equal(runCli(['setup', personalDir], { homeDir, userHome }).status, 0);
  return { homeDir, userHome, personalDir };
}

test('SPC-64, SPC-67, SPC-68, SPC-113: direct move completes at once; existing ID and read-only refused', () => {
  const tmp = makeTempDir();
  const { homeDir, userHome, personalDir } = setupTwoSpaces(tmp);
  assert.equal(runCli(['space', 'add', 'acme', '--yes'], { homeDir, userHome }).status, 0);
  assert.equal(runCli(['space', 'add', 'ro-sp', '--read-only', '--yes'], { homeDir, userHome }).status, 0);
  const cfg = loadConfig(homeDir);
  const acmePath = cfg.spaces!.find((s) => s.name === 'acme')!.path;
  const roPath = cfg.spaces!.find((s) => s.name === 'ro-sp')!.path;

  commitMarkdownFile(personalDir, 'move-me.md', `---\nsummary: Move me\ntype: rule\n---\n\nBody.\n`);
  commitMarkdownFile(personalDir, 'dup-id.md', `---\nsummary: Dup in personal\ntype: rule\n---\n\nP.\n`);
  commitMarkdownFile(acmePath, 'dup-id.md', `---\nsummary: Dup in acme\ntype: rule\n---\n\nA.\n`);
  commitMarkdownFile(roPath, 'ro-entry.md', `---\nsummary: RO entry\ntype: rule\n---\n\nRO.\n`);

  // SPC-64: move to direct space completes at once
  const mv = runCli(['move', 'personal:move-me', '--to', 'acme'], { homeDir, userHome });
  assert.equal(mv.status, 0, mv.stderr);
  assert.ok(readHeadFile(acmePath, 'move-me.md') !== null);
  assert.equal(readHeadFile(personalDir, 'move-me.md'), null);

  // SPC-67: move onto existing ID refused
  const dup = runCli(['move', 'personal:dup-id', '--to', 'acme'], { homeDir, userHome });
  assert.notEqual(dup.status, 0);
  assert.ok(readHeadFile(personalDir, 'dup-id.md') !== null);

  // SPC-68: move into read-only space refused
  const intoRo = runCli(['move', 'personal:dup-id', '--to', 'ro-sp'], { homeDir, userHome });
  assert.notEqual(intoRo.status, 0);

  // SPC-113: move out of read-only space refused
  const outRo = runCli(['move', 'ro-sp:ro-entry', '--to', 'personal'], { homeDir, userHome });
  assert.notEqual(outRo.status, 0);
  assert.ok(readHeadFile(roPath, 'ro-entry.md') !== null);
});

test('SPC-65, SPC-66, SPC-87, SPC-111, SPC-134: pr target move stays pending, sync completes after merge, cancel, edited source conflict', () => {
  const tmp = makeTempDir();
  const { homeDir, userHome, personalDir } = setupTwoSpaces(tmp);
  const { bareDir: prBare } = createBareRemoteWithMain(path.join(tmp, 'pr-bare'));
  assert.equal(
    runCli(['space', 'add', 'acme', '--remote', prBare, '--submit-mode', 'pr', '--yes'], { homeDir, userHome }).status,
    0,
  );
  const acmePath = loadConfig(homeDir).spaces!.find((s) => s.name === 'acme')!.path;

  commitMarkdownFile(personalDir, 'pr-move.md', `---\nsummary: PR move rule\ntype: rule\n---\n\nBody.\n`);
  commitMarkdownFile(personalDir, 'cancel-move.md', `---\nsummary: Cancel move rule\ntype: rule\n---\n\nBody.\n`);
  commitMarkdownFile(personalDir, 'conflict-move.md', `---\nsummary: Conflict move rule\ntype: rule\n---\n\nOriginal.\n`);

  // SPC-65: move to pr space stays pending and entry remains in source
  const mv = runCli(['move', 'personal:pr-move', '--to', 'acme'], { homeDir, userHome });
  assert.equal(mv.status, 0, mv.stderr);
  assert.ok(readHeadFile(personalDir, 'pr-move.md') !== null);
  const rec = loadMoves(homeDir).find((m) => m.entryId === 'pr-move');
  assert.equal(rec?.status, 'pending_target');
  assert.ok(rec?.targetBranch);

  // SPC-87: doctor reports pending moves
  const doc = runCli(['doctor'], { homeDir, userHome });
  assert.match(doc.stdout, /Pending move.*pr-move/i);

  // Simulate merging the PR branch into main on the bare remote
  const merger = path.join(tmp, 'merger');
  git(['clone', prBare, merger]);
  git(['-C', merger, 'config', 'user.name', 'Test']);
  git(['-C', merger, 'config', 'user.email', 'test@local']);
  git(['-C', merger, 'merge', '--ff-only', `origin/${rec!.targetBranch}`]);
  git(['-C', merger, 'push', 'origin', 'main']);

  // SPC-66: sync completes merged move and removes entry from source
  const synced = runCli(['sync'], { homeDir, userHome });
  assert.equal(synced.status, 0, synced.stderr);
  assert.equal(readHeadFile(personalDir, 'pr-move.md'), null);
  assert.ok(readHeadFile(acmePath, 'pr-move.md') !== null);

  // SPC-111: cancel pending move
  assert.equal(runCli(['move', 'personal:cancel-move', '--to', 'acme'], { homeDir, userHome }).status, 0);
  const cancelled = runCli(['move', '--cancel', 'personal:cancel-move'], { homeDir, userHome });
  assert.equal(cancelled.status, 0, cancelled.stderr);
  assert.equal(loadMoves(homeDir).find((m) => m.entryId === 'cancel-move')?.status, 'cancelled');
  assert.ok(readHeadFile(personalDir, 'cancel-move.md') !== null);

  // SPC-134: edited source stops move as conflict on sync
  assert.equal(runCli(['move', 'personal:conflict-move', '--to', 'acme'], { homeDir, userHome }).status, 0);
  const confRec = loadMoves(homeDir).find((m) => m.entryId === 'conflict-move')!;
  // Edit source after move started
  commitMarkdownFile(personalDir, 'conflict-move.md', `---\nsummary: Conflict move rule\ntype: rule\n---\n\nEdited locally.\n`);
  // Merge PR on target
  git(['-C', merger, 'fetch', 'origin']);
  git(['-C', merger, 'merge', '--no-edit', `origin/${confRec.targetBranch}`]);
  git(['-C', merger, 'push', 'origin', 'main']);

  const syncConf = runCli(['sync'], { homeDir, userHome });
  assert.notEqual(syncConf.status, 0);
  assert.match(syncConf.stderr, /conflict/i);
  assert.ok(readHeadFile(personalDir, 'conflict-move.md') !== null);
  assert.ok(readHeadFile(acmePath, 'conflict-move.md') !== null);
});

test('SPC-112, SPC-114, SPC-140, SPC-141: interrupted move, pr source removal branch, cancel names branch, doctor reports lost entry', () => {
  const tmp = makeTempDir();
  const { homeDir, userHome, personalDir } = setupTwoSpaces(tmp);
  const { bareDir: srcBare, seedDir } = createBareRemoteWithMain(path.join(tmp, 'src-pr'));
  commitMarkdownFile(seedDir, 'from-pr.md', `---\nsummary: From PR space\ntype: rule\n---\n\nBody.\n`);
  git(['-C', seedDir, 'push', 'origin', 'main']);
  assert.equal(
    runCli(['space', 'add', 'acme', '--remote', srcBare, '--submit-mode', 'pr', '--yes'], { homeDir, userHome }).status,
    0,
  );
  const acmePath = loadConfig(homeDir).spaces!.find((s) => s.name === 'acme')!.path;

  // SPC-114: moving out of a pr source commits to default space and pushes removal branch to source
  const mv = runCli(['move', 'acme:from-pr', '--to', 'personal'], { homeDir, userHome });
  assert.equal(mv.status, 0, mv.stderr);
  assert.ok(readHeadFile(personalDir, 'from-pr.md') !== null);
  const rec = loadMoves(homeDir).find((m) => m.entryId === 'from-pr')!;
  assert.equal(rec.status, 'pending_source_removal');
  assert.ok(rec.sourceRemovalBranch);

  // SPC-140: cancel names the pushed removal branch and tells user to close PR
  const canc = runCli(['move', '--cancel', 'acme:from-pr'], { homeDir, userHome });
  assert.equal(canc.status, 0, canc.stderr);
  assert.ok(canc.stdout.includes(rec.sourceRemovalBranch!));
  assert.match(canc.stdout, /close its pull request/i);

  // SPC-141: if removal PR merged after target copy was removed, doctor reports lost entry + last commit
  git(['-C', personalDir, 'rm', 'from-pr.md']);
  git(['-C', personalDir, 'commit', '-m', 'remove from personal']);
  git(['-C', acmePath, 'rm', 'from-pr.md']);
  git(['-C', acmePath, 'commit', '-m', 'simulate removal PR merge']);
  const doc = runCli(['doctor'], { homeDir, userHome });
  assert.match(doc.stdout, /Lost moved entry.*from-pr/i);
  assert.ok(doc.stdout.includes(rec.lastSourceCommit));

  // SPC-112: interrupted move (live in target, pending_source_removal with no branch) completed by sync
  assert.equal(runCli(['space', 'add', 'local-to', '--yes'], { homeDir, userHome }).status, 0);
  const toPath = loadConfig(homeDir).spaces!.find((s) => s.name === 'local-to')!.path;
  commitMarkdownFile(personalDir, 'interrupted.md', `---\nsummary: Interrupted\ntype: rule\n---\n\nBody.\n`);
  const content = readHeadFile(personalDir, 'interrupted.md')!;
  commitMarkdownFile(toPath, 'interrupted.md', content);
  const moves = loadMoves(homeDir);
  const cfg = loadConfig(homeDir);
  const pSpace = cfg.spaces!.find((s) => s.name === 'personal')!;
  const toSpace = cfg.spaces!.find((s) => s.name === 'local-to')!;
  moves.push({
    id: 'personal:interrupted->local-to',
    entryId: 'interrupted',
    fromSpace: 'personal',
    fromUuid: pSpace.uuid,
    toSpace: 'local-to',
    toUuid: toSpace.uuid,
    contentHash: crypto.createHash('sha256').update(content, 'utf8').digest('hex'),
    lastSourceCommit: git(['-C', personalDir, 'rev-parse', 'HEAD']),
    status: 'pending_source_removal',
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  });
  saveMoves(moves, homeDir);
  runCli(['sync'], { homeDir, userHome });
  assert.equal(readHeadFile(personalDir, 'interrupted.md'), null);
});

test('SPC-69..SPC-74, SPC-115..SPC-118, SPC-135..SPC-136: config export and import', () => {
  const tmp = makeTempDir();
  const { homeDir, userHome } = setupTwoSpaces(tmp);
  const { bareDir: acmeBare, seedDir } = createBareRemoteWithMain(path.join(tmp, 'acme-rem'));
  commitMarkdownFile(seedDir, 'acme-r.md', `---\nsummary: Acme exported rule\ntype: rule\n---\n\nBody.\n`);
  git(['-C', seedDir, 'push', 'origin', 'main']);

  assert.equal(runCli(['space', 'add', 'acme', '--yes'], { homeDir, userHome }).status, 0);
  assert.equal(runCli(['space', 'add', 'file-rem', '--yes'], { homeDir, userHome }).status, 0);

  // Configure remote with credentials on acme, file:// remote on file-rem, and tree preference
  const cfg = loadConfig(homeDir);
  cfg.spaces!.find((s) => s.name === 'acme')!.remote = 'https://user:secret@git.example.com/org/acme.git';
  cfg.spaces!.find((s) => s.name === 'file-rem')!.remote = 'file:///srv/file-rem.git';
  cfg.tree = { client: 'nonexistent-tree-cli-xyz', model: 'fast' };
  cfg.projects = {
    'git.example.com/org/app': { id: 'git.example.com/org/app', enabledSpaces: ['acme'], lastFolders: ['/tmp/app'] },
    '/local/path/proj': { id: '/local/path/proj', isPathBased: true, enabledSpaces: ['acme'], lastFolders: ['/local/path/proj'] },
    '/srv/local-origin.git': { id: '/srv/local-origin.git', enabledSpaces: ['acme'], lastFolders: ['/tmp/lo'] },
  };
  saveConfig(cfg, homeDir);

  // SPC-118: export defaults to user home folder, not cwd project
  const projCwd = path.join(tmp, 'proj-cwd');
  gitInitSoloRepo(projCwd);
  const exp = runCli(['config', 'export'], { homeDir, userHome, cwd: projCwd });
  assert.equal(exp.status, 0, exp.stderr);
  assert.match(exp.stdout, /omitted local-path remote/i); // SPC-117
  const prevHome = process.env.FABER_USER_HOME;
  process.env.FABER_USER_HOME = userHome;
  const defaultExportFile = getDefaultExportPath();
  if (prevHome === undefined) delete process.env.FABER_USER_HOME;
  else process.env.FABER_USER_HOME = prevHome;
  assert.ok(fs.existsSync(defaultExportFile));
  assert.ok(!fs.existsSync(path.join(projCwd, 'faber-memory-settings.json')));

  const rawExport = fs.readFileSync(defaultExportFile, 'utf8');
  // SPC-70 & SPC-115: no local paths, no credentials/secret
  assert.ok(!rawExport.includes('secret'));
  assert.ok(!rawExport.includes('/tmp/app'));
  assert.ok(rawExport.includes('https://git.example.com/org/acme.git'));
  // SPC-116 & SPC-136: path-identified and local-path origin projects excluded
  assert.ok(!rawExport.includes('/local/path/proj'));
  assert.ok(!rawExport.includes('/srv/local-origin.git'));
  assert.ok(rawExport.includes('git.example.com/org/app'));
  const parsedExport = JSON.parse(rawExport);
  assert.equal(parsedExport.spaces.find((s: { name: string }) => s.name === 'file-rem').remote, undefined);

  // SPC-72: import and decline changes nothing
  const home2 = path.join(tmp, 'home2');
  const user2 = path.join(tmp, 'user2');
  fs.mkdirSync(user2, { recursive: true });
  const declined = runCli(['config', 'import', defaultExportFile], {
    homeDir: home2,
    userHome: user2,
    input: 'n\n',
    env: { FABER_MEMORY_ASSUME_TTY: '1' },
  });
  assert.equal(declined.status, 0);
  assert.equal(loadConfig(home2).spaces, undefined);

  // SPC-71 & SPC-74: import on new machine with real local bare remote for cloning + missing tree client warning
  const portableFile = path.join(tmp, 'portable.json');
  const importPayload = {
    version: 1,
    tokenBudget: 1800,
    staleDays: 14,
    similarityThreshold: 0.45,
    tree: { client: 'nonexistent-tree-cli-xyz', model: 'fast' },
    spaces: [
      { name: 'personal', isDefault: true, everywhere: true },
      { name: 'acme', remote: acmeBare, submitMode: 'auto', everywhere: false },
    ],
    projects: {
      'git.example.com/org/app': { enabledSpaces: ['acme'] },
    },
  };
  fs.writeFileSync(portableFile, JSON.stringify(importPayload, null, 2), 'utf8');
  const imp = runCli(['config', 'import', portableFile, '--yes'], { homeDir: home2, userHome: user2 });
  assert.equal(imp.status, 0, imp.stderr);
  assert.match(imp.stderr, /nonexistent-tree-cli-xyz/); // SPC-74
  const cfg2 = loadConfig(home2);
  assert.equal(cfg2.tokenBudget, 1800);
  assert.equal(cfg2.tree?.client, 'nonexistent-tree-cli-xyz');
  assert.ok(cfg2.spaces?.some((s) => s.name === 'acme'));
  assert.deepEqual(cfg2.projects?.['git.example.com/org/app']?.enabledSpaces, ['acme']);

  // SPC-73 & SPC-135: conflicting remote skips space AND does not apply its project enables
  const conflictFile = path.join(tmp, 'conflict.json');
  fs.writeFileSync(
    conflictFile,
    JSON.stringify({
      version: 1,
      tokenBudget: 1800,
      staleDays: 14,
      similarityThreshold: 0.45,
      spaces: [{ name: 'acme', remote: 'https://git.example.com/other/acme.git', submitMode: 'auto', everywhere: false }],
      projects: { 'git.example.com/org/new-proj': { enabledSpaces: ['acme'] } },
    }),
    'utf8',
  );
  const impConf = runCli(['config', 'import', conflictFile, '--yes'], { homeDir: home2, userHome: user2 });
  assert.equal(impConf.status, 0);
  assert.match(impConf.stderr, /Skipped space "acme"/i);
  assert.equal(loadConfig(home2).projects?.['git.example.com/org/new-proj'], undefined);
});
