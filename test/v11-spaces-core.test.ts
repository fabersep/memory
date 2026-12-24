import test from 'node:test';
import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as path from 'node:path';
import {
  gitPullFfOnly,
  allocateFlatBudgets,
  CLOSING_LINE,
  compileGlobalL0,
  createProposal,
  FaberMemoryMcpServer,
  getCompiledL0Path,
  getConfigPath,
  gitInitSoloRepo,
  loadConfig,
  PRECEDENCE_LINE,
  renderSpacesIndex,
  saveConfig,
} from '../src/index.js';
import {
  commitMarkdownFile,
  createBareRemoteWithMain,
  git,
  makeTempDir,
  runCli,
} from './helpers.js';

function initDefaultSpace(tmp: string): { homeDir: string; userHome: string; personalDir: string } {
  const homeDir = path.join(tmp, 'home');
  const userHome = path.join(tmp, 'user');
  const personalDir = path.join(tmp, 'personal');
  fs.mkdirSync(userHome, { recursive: true });
  assert.equal(runCli(['setup', personalDir], { homeDir, userHome }).status, 0);
  return { homeDir, userHome, personalDir };
}

test('SPC-01, SPC-02, SPC-03: space name validation and reserved names', () => {
  const tmp = makeTempDir();
  const { homeDir, userHome } = initDefaultSpace(tmp);

  const ok = runCli(['space', 'add', 'acme', '--yes'], { homeDir, userHome });
  assert.equal(ok.status, 0, ok.stderr);
  assert.ok(loadConfig(homeDir).spaces?.some((s) => s.name === 'acme'));

  const bad = runCli(['space', 'add', 'Acme_Corp', '--yes'], { homeDir, userHome });
  assert.notEqual(bad.status, 0);
  assert.match(bad.stderr, /lower-case letters, digits and hyphens, 2 to 32/i);

  const reserved = runCli(['space', 'add', 'project', '--yes'], { homeDir, userHome });
  assert.notEqual(reserved.status, 0);
  assert.match(reserved.stderr, /reserved/i);

  const reservedAll = runCli(['space', 'add', 'all', '--yes'], { homeDir, userHome });
  assert.notEqual(reservedAll.status, 0);
  assert.match(reservedAll.stderr, /reserved/i);
});

test('SPC-04, SPC-05, SPC-18, SPC-19, SPC-20, SPC-21, SPC-133: default space protection and space management', () => {
  const tmp = makeTempDir();
  const { homeDir, userHome } = initDefaultSpace(tmp);

  // SPC-05: default space listed first as Personal (default)
  const list0 = runCli(['space', 'list'], { homeDir, userHome });
  assert.equal(list0.status, 0);
  assert.ok(list0.stdout.includes('Personal (default)'));

  // SPC-04: default space cannot be turned off
  const off = runCli(['space', 'set', 'personal', 'everywhere', 'off'], { homeDir, userHome });
  assert.notEqual(off.status, 0);
  assert.match(off.stderr, /always on/i);

  // SPC-21: default space cannot be removed
  const remDef = runCli(['space', 'remove', 'personal', '--yes'], { homeDir, userHome });
  assert.notEqual(remDef.status, 0);

  // Add two named spaces
  assert.equal(runCli(['space', 'add', 'acme', '--yes'], { homeDir, userHome }).status, 0);
  assert.equal(runCli(['space', 'add', 'client-b', '--yes'], { homeDir, userHome }).status, 0);

  // SPC-133: pr mode needs a remote
  const prNoRemote = runCli(['space', 'set', 'acme', 'submit-mode', 'pr'], { homeDir, userHome });
  assert.notEqual(prNoRemote.status, 0);
  assert.equal(loadConfig(homeDir).spaces?.find((s) => s.name === 'acme')?.submitMode, 'auto');

  // SPC-18: space list shows all spaces with details
  const list1 = runCli(['space', 'list'], { homeDir, userHome });
  assert.equal(list1.status, 0);
  assert.ok(list1.stdout.indexOf('Personal (default)') < list1.stdout.indexOf('acme'));
  assert.ok(list1.stdout.includes('client-b'));
  assert.ok(list1.stdout.includes('submit-mode:'));
  assert.ok(list1.stdout.includes('read-only:'));
  assert.ok(list1.stdout.includes('activation:'));

  // SPC-19: turn on everywhere -> enters global index
  const acmePath = loadConfig(homeDir).spaces!.find((s) => s.name === 'acme')!.path;
  commitMarkdownFile(acmePath, 'acme-rule.md', `---\nsummary: Acme rule\ntype: rule\n---\n\nBody.\n`);
  assert.equal(runCli(['space', 'set', 'acme', 'everywhere', 'on'], { homeDir, userHome }).status, 0);
  const compiled = fs.readFileSync(getCompiledL0Path(homeDir), 'utf8');
  assert.ok(compiled.includes('## acme'));
  assert.ok(compiled.includes('acme-rule'));

  // SPC-20: remove keeps files
  assert.equal(runCli(['space', 'remove', 'acme', '--yes'], { homeDir, userHome }).status, 0);
  assert.ok(fs.existsSync(acmePath));
  assert.ok(!loadConfig(homeDir).spaces?.some((s) => s.name === 'acme'));
});

test('SPC-06, SPC-07, SPC-08, SPC-09, SPC-10: init default space interactive, non-TTY, remote, public refusal, rerun', () => {
  const tmp = makeTempDir();
  const homeDir = path.join(tmp, 'home');
  const userHome = path.join(tmp, 'user');
  fs.mkdirSync(path.join(userHome, '.claude'), { recursive: true });

  // SPC-09: non-TTY uses defaults
  const nonTty = runCli(['init'], { homeDir, userHome });
  assert.equal(nonTty.status, 0, nonTty.stderr);
  const expectedDefault = path.join(userHome, '.faber', 'memory');
  assert.ok(fs.existsSync(expectedDefault));
  assert.equal(loadConfig(homeDir).roots.personal?.path, expectedDefault);

  // SPC-06 & SPC-10: interactive init with Enter keeps current values
  const rerun = runCli(['init'], {
    homeDir,
    userHome,
    input: '\n\n',
    env: { FABER_MEMORY_ASSUME_TTY: '1' },
  });
  assert.equal(rerun.status, 0, rerun.stderr);
  assert.equal(loadConfig(homeDir).roots.personal?.path, expectedDefault);

  // SPC-07: interactive init links remote and pushes
  const tmp2 = makeTempDir();
  const home2 = path.join(tmp2, 'home');
  const user2 = path.join(tmp2, 'user');
  fs.mkdirSync(path.join(user2, '.claude'), { recursive: true });
  const bareDir = path.join(tmp2, 'empty.git');
  git(['init', '--bare', bareDir]);
  const linked = runCli(['init'], {
    homeDir: home2,
    userHome: user2,
    input: `\n${bareDir}\n`,
    env: { FABER_MEMORY_ASSUME_TTY: '1' },
  });
  assert.equal(linked.status, 0, linked.stderr);
  const p2 = loadConfig(home2).roots.personal!.path;
  assert.equal(git(['-C', p2, 'remote', 'get-url', 'origin']), bareDir);

  // SPC-08: public remote refused when user declines confirmation
  const tmp3 = makeTempDir();
  const home3 = path.join(tmp3, 'home');
  const user3 = path.join(tmp3, 'user');
  fs.mkdirSync(path.join(user3, '.claude'), { recursive: true });
  const pubRefused = runCli(['init'], {
    homeDir: home3,
    userHome: user3,
    input: `\nhttps://github.com/example/public-mem.git\nn\n`,
    env: { FABER_MEMORY_ASSUME_TTY: '1', FABER_MEMORY_VISIBILITY_OVERRIDE: 'public' },
  });
  assert.equal(pubRefused.status, 0, pubRefused.stderr);
  assert.match(pubRefused.stdout, /public/i);
  assert.equal(loadConfig(home3).spaces?.[0]?.remote, undefined);
});

test('SPC-11..SPC-17, SPC-94: space add interactive, clone, empty push, everywhere, duplicate, unreachable, non-memory repo, pr without remote', () => {
  const tmp = makeTempDir();
  const { homeDir, userHome } = initDefaultSpace(tmp);

  // SPC-11: interactive 4 questions
  const interactive = runCli(['space', 'add', 'inter'], {
    homeDir,
    userHome,
    input: '\n\n\n',
    env: { FABER_MEMORY_ASSUME_TTY: '1' },
  });
  assert.equal(interactive.status, 0, interactive.stderr);
  assert.match(interactive.stdout, /Folder/i);
  assert.match(interactive.stdout, /Git remote/i);
  assert.match(interactive.stdout, /On everywhere/i);
  assert.equal(
    loadConfig(homeDir).spaces?.find((s) => s.name === 'inter')?.path,
    path.join(userHome, '.faber', 'spaces', 'inter'),
  );

  // SPC-12: clone remote holding entries
  const { bareDir: filledBare, seedDir } = createBareRemoteWithMain(path.join(tmp, 'filled'));
  commitMarkdownFile(seedDir, 'remote-rule.md', `---\nsummary: From remote\ntype: rule\n---\n\nBody.\n`);
  git(['-C', seedDir, 'push', 'origin', 'main']);
  const cloned = runCli(['space', 'add', 'acme', '--remote', filledBare, '--everywhere', '--yes'], {
    homeDir,
    userHome,
  });
  assert.equal(cloned.status, 0, cloned.stderr);
  const acmePath = loadConfig(homeDir).spaces!.find((s) => s.name === 'acme')!.path;
  assert.ok(fs.existsSync(path.join(acmePath, 'remote-rule.md')));
  // SPC-14: added everywhere enters global index at once
  assert.ok(fs.readFileSync(getCompiledL0Path(homeDir), 'utf8').includes('remote-rule'));

  // SPC-13: empty remote -> create, link and push
  const emptyBare = path.join(tmp, 'empty-space.git');
  git(['init', '--bare', emptyBare]);
  const created = runCli(['space', 'add', 'fresh', '--remote', emptyBare, '--yes'], {
    homeDir,
    userHome,
  });
  assert.equal(created.status, 0, created.stderr);
  assert.ok(git(['--git-dir', emptyBare, 'branch']).includes('main'));

  // SPC-15: duplicate name refused
  const dup = runCli(['space', 'add', 'acme', '--yes'], { homeDir, userHome });
  assert.notEqual(dup.status, 0);

  // SPC-16: unreachable remote registers nothing
  const badRemote = runCli(
    ['space', 'add', 'broken', '--remote', path.join(tmp, 'does-not-exist.git'), '--yes'],
    { homeDir, userHome },
  );
  assert.notEqual(badRemote.status, 0);
  assert.ok(!loadConfig(homeDir).spaces?.some((s) => s.name === 'broken'));

  // SPC-17: folder holding source code repo is refused
  const codeRepo = path.join(tmp, 'code-repo');
  gitInitSoloRepo(codeRepo);
  fs.writeFileSync(path.join(codeRepo, 'index.ts'), 'export const x = 1;\n', 'utf8');
  git(['-C', codeRepo, 'add', 'index.ts']);
  git(['-C', codeRepo, 'commit', '-m', 'add code']);
  const refusedRepo = runCli(['space', 'add', 'badrepo', '--path', codeRepo, '--yes'], {
    homeDir,
    userHome,
  });
  assert.notEqual(refusedRepo.status, 0);
  assert.ok(!loadConfig(homeDir).spaces?.some((s) => s.name === 'badrepo'));

  // SPC-94: pr mode without remote is refused
  const prFail = runCli(['space', 'add', 'norem', '--submit-mode', 'pr', '--yes'], {
    homeDir,
    userHome,
  });
  assert.notEqual(prFail.status, 0);
  assert.ok(!loadConfig(homeDir).spaces?.some((s) => s.name === 'norem'));
});

test('SPC-22, SPC-23, SPC-24, SPC-25, SPC-26, SPC-28, SPC-30, SPC-95..97, SPC-127..128: project identity, enables, and MCP resolution', () => {
  const tmp = makeTempDir();
  const { homeDir, userHome } = initDefaultSpace(tmp);
  assert.equal(runCli(['space', 'add', 'acme', '--yes'], { homeDir, userHome }).status, 0);
  assert.equal(runCli(['space', 'add', 'beta', '--yes'], { homeDir, userHome }).status, 0);
  const acmePath = loadConfig(homeDir).spaces!.find((s) => s.name === 'acme')!.path;
  const betaPath = loadConfig(homeDir).spaces!.find((s) => s.name === 'beta')!.path;
  commitMarkdownFile(acmePath, 'acme-rule.md', `---\nsummary: Acme project rule\ntype: rule\n---\n\nAcme.\n`);
  commitMarkdownFile(betaPath, 'beta-rule.md', `---\nsummary: Beta project rule\ntype: rule\n---\n\nBeta.\n`);

  // SPC-22, SPC-23, SPC-128: two folders with HTTPS+creds vs SSH remote share one project identity
  const clone1 = path.join(tmp, 'clone1');
  const clone2 = path.join(tmp, 'clone2');
  gitInitSoloRepo(clone1);
  gitInitSoloRepo(clone2);
  git(['-C', clone1, 'remote', 'add', 'origin', 'https://user:secret@git.example.com/org/app.git']);
  git(['-C', clone2, 'remote', 'add', 'origin', 'git@git.example.com:org/app.git']);

  assert.equal(runCli(['space', 'enable', 'acme'], { homeDir, userHome, cwd: clone1 }).status, 0);
  // SPC-28: enables are not written into the project repository
  assert.equal(git(['-C', clone1, 'status', '--porcelain']), '');
  // SPC-128: stored identity does not contain secret
  const cfgRaw = fs.readFileSync(getConfigPath(homeDir), 'utf8');
  assert.ok(!cfgRaw.includes('secret'));

  // SPC-22 & SPC-23: second clone sees acme enabled
  const spaceInClone2 = runCli(['space'], { homeDir, userHome, cwd: clone2 });
  assert.equal(spaceInClone2.status, 0);
  assert.match(spaceInClone2.stdout, /acme.*on/i);

  // SPC-95 & SPC-40: project without .faber/memory gets index:project
  const srvA = new FaberMemoryMcpServer({ homeDir, cwd: clone2 });
  const idxA = JSON.parse(srvA.handleToolCall('memory_get', { ids: ['index:project'] }).content[0].text);
  assert.ok(idxA.entries[0].body.includes('## acme'));
  assert.ok(idxA.entries[0].body.includes('acme-rule'));
  assert.ok(!idxA.entries[0].body.includes('## Personal (default)'));

  // SPC-96: project B gets only beta
  const projB = path.join(tmp, 'projB');
  gitInitSoloRepo(projB);
  git(['-C', projB, 'remote', 'add', 'origin', 'https://git.example.com/org/other.git']);
  assert.equal(runCli(['space', 'enable', 'beta'], { homeDir, userHome, cwd: projB }).status, 0);
  const srvB = new FaberMemoryMcpServer({ homeDir, cwd: projB });
  const idxB = JSON.parse(srvB.handleToolCall('memory_get', { ids: ['index:project'] }).content[0].text);
  assert.ok(idxB.entries[0].body.includes('## beta'));
  assert.ok(!idxB.entries[0].body.includes('acme'));

  // SPC-41: project with no enabled spaces returns empty without error
  const projC = path.join(tmp, 'projC');
  gitInitSoloRepo(projC);
  const srvC = new FaberMemoryMcpServer({ homeDir, cwd: projC });
  const idxC = JSON.parse(srvC.handleToolCall('memory_get', { ids: ['index:project'] }).content[0].text);
  assert.equal(idxC.entries[0].body, '');

  // SPC-97: outside a Git repository -> no project detected
  const nonGit = path.join(tmp, 'non-git');
  fs.mkdirSync(nonGit, { recursive: true });
  const srvNone = new FaberMemoryMcpServer({ homeDir, cwd: nonGit });
  const idxNone = JSON.parse(srvNone.handleToolCall('memory_get', { ids: ['index:project'] }).content[0].text);
  assert.equal(idxNone.entries[0].body, '');
  assert.match(idxNone.entries[0].note, /no project detected/i);

  // SPC-127: MCP roots from two different repositories -> no project detected
  const srvMulti = new FaberMemoryMcpServer({ homeDir, cwd: clone1, mcpRoots: [clone1, projB] });
  const idxMulti = JSON.parse(srvMulti.handleToolCall('memory_get', { ids: ['index:project'] }).content[0].text);
  assert.equal(idxMulti.entries[0].body, '');
  assert.match(idxMulti.entries[0].note, /no project detected/i);

  // SPC-25: outside a repo, `space` lists global spaces with no project toggles
  const outside = runCli(['space'], { homeDir, userHome, cwd: nonGit });
  assert.equal(outside.status, 0);
  assert.ok(outside.stdout.includes('Personal (default)'));
  assert.ok(!outside.stdout.includes('acme'));

  // SPC-24: path-based project -> doctor notes enables will not survive move/another machine
  assert.equal(runCli(['space', 'enable', 'acme'], { homeDir, userHome, cwd: projC }).status, 0);
  const doc = runCli(['doctor'], { homeDir, userHome, cwd: projC });
  assert.match(doc.stdout, /will not survive a move or another machine/i);

  // SPC-30: default space cannot be disabled
  const disDef = runCli(['space', 'disable', 'personal'], { homeDir, userHome, cwd: projC });
  assert.notEqual(disDef.status, 0);

  // SPC-26: interactive numbered list toggles a space
  const toggled = runCli(['space'], {
    homeDir,
    userHome,
    cwd: projC,
    input: '3\n',
    env: { FABER_MEMORY_ASSUME_TTY: '1' },
  });
  assert.equal(toggled.status, 0);
  assert.ok(loadConfig(homeDir).projects?.[fs.realpathSync(projC)]?.enabledSpaces.includes('beta'));
});

test('SPC-31..SPC-36, SPC-98..SPC-100, SPC-109, SPC-129: index ordering, precedence, and N-space budget sharing', () => {
  // SPC-35, SPC-98, SPC-99, SPC-129: exact budget allocation
  assert.deepEqual(allocateFlatBudgets([800, 800], 1000), [500, 500]);
  assert.deepEqual(allocateFlatBudgets([500, 500, 500], 1000), [334, 333, 333]);
  assert.deepEqual(allocateFlatBudgets([100, 1200], 1000), [100, 900]);
  assert.deepEqual(allocateFlatBudgets([1200, 100], 1000), [900, 100]);

  // SPC-33, SPC-34, SPC-109: section order and precedence line
  const makeEntry = (id: string, space: string, summary: string, l0: 'line' | 'body' = 'line') => ({
    id,
    scope: (space === 'personal' ? 'personal' : 'team') as 'personal' | 'team',
    space,
    filePath: `${id}.md`,
    summary,
    type: 'rule' as const,
    tags: [],
    status: 'active' as const,
    l0,
    body: summary,
    links: [],
  });

  const rendered = renderSpacesIndex(
    [
      { name: 'alpha', label: 'alpha', entries: [makeEntry('a1', 'alpha', 'Alpha one')] },
      { name: 'zeta', label: 'zeta', entries: [makeEntry('z1', 'zeta', 'Zeta one')] },
      { name: 'personal', label: 'Personal (default)', entries: [makeEntry('p1', 'personal', 'Personal one')] },
    ],
    { budget: 1500 },
  );
  assert.equal(rendered.pinnedOverflow, false);
  assert.ok(rendered.output.includes(PRECEDENCE_LINE));
  assert.equal(rendered.output.split(PRECEDENCE_LINE).length - 1, 1);
  assert.match(PRECEDENCE_LINE, /ask the user/i);
  assert.ok(rendered.output.indexOf('## alpha') < rendered.output.indexOf('## zeta'));
  assert.ok(rendered.output.indexOf('## zeta') < rendered.output.indexOf('## Personal (default)'));

  // SPC-35: overflow writes closing line once
  const manyA = Array.from({ length: 30 }, (_, i) =>
    makeEntry(`a-${String(i).padStart(2, '0')}`, 'alpha', `Alpha rule number ${i} with enough text to fill tokens`),
  );
  const manyB = Array.from({ length: 30 }, (_, i) =>
    makeEntry(`b-${String(i).padStart(2, '0')}`, 'beta', `Beta rule number ${i} with enough text to fill tokens`),
  );
  const split = renderSpacesIndex(
    [
      { name: 'alpha', label: 'alpha', entries: manyA },
      { name: 'beta', label: 'beta', entries: manyB },
    ],
    { budget: 200 },
  );
  assert.equal(split.pinnedOverflow, false);
  assert.equal(split.output.split(CLOSING_LINE).length - 1, 1);
  assert.ok(split.omittedBySpace.length > 0);

  // SPC-100: pinned entries over budget stop compile naming both spaces
  const pinnedOver = renderSpacesIndex(
    [
      { name: 'acme', label: 'acme', entries: [makeEntry('big-a', 'acme', 'Big A', 'body')] },
      { name: 'personal', label: 'Personal (default)', entries: [makeEntry('big-p', 'personal', 'Big P', 'body')] },
    ],
    { budget: 5 },
  );
  assert.equal(pinnedOver.pinnedOverflow, true);
  assert.deepEqual(pinnedOver.overflowSpaces, ['acme', 'personal']);
});

test('SPC-47..SPC-58, SPC-105..SPC-108, SPC-132, SPC-137: write target, search, fetch, retarget, orphan', async () => {
  const tmp = makeTempDir();
  const { homeDir, userHome, personalDir } = initDefaultSpace(tmp);
  const { bareDir: acmeBare } = createBareRemoteWithMain(path.join(tmp, 'acme-remote'));
  assert.equal(runCli(['space', 'add', 'acme', '--remote', acmeBare, '--yes'], { homeDir, userHome }).status, 0);
  const acmePath = loadConfig(homeDir).spaces!.find((s) => s.name === 'acme')!.path;
  commitMarkdownFile(personalDir, 'shared-id.md', `---\nsummary: Personal shared rule\ntype: rule\n---\n\nPersonal body.\n`);
  commitMarkdownFile(acmePath, 'shared-id.md', `---\nsummary: Acme shared rule\ntype: rule\n---\n\nAcme body.\n`);
  commitMarkdownFile(acmePath, 'acme-only.md', `---\nsummary: Unique zebra rule\ntype: rule\n---\n\nZebra body.\n`);

  const projDir = path.join(tmp, 'proj');
  gitInitSoloRepo(projDir);
  fs.mkdirSync(path.join(projDir, '.faber', 'memory'), { recursive: true });

  // SPC-55: acme not active -> search does not return acme-only
  const srvBefore = new FaberMemoryMcpServer({ homeDir, cwd: projDir });
  const searchOff = JSON.parse(srvBefore.handleToolCall('memory_search', { query: 'zebra' }).content[0].text);
  assert.equal(searchOff.results.length, 0);

  // SPC-49: proposing to inactive space is refused listing active spaces
  const propInactive = srvBefore.handleToolCall('memory_propose', {
    action: 'create',
    space: 'acme',
    summary: 'Inactive test',
    type: 'rule',
    body: 'Body.',
  });
  assert.equal(propInactive.isError, true);
  assert.match(propInactive.content[0].text, /personal/);

  // SPC-50: old scope values refused naming `space` field
  const oldScope = srvBefore.handleToolCall('memory_propose', {
    action: 'create',
    scope: 'team',
    summary: 'Old scope',
    type: 'rule',
    body: 'Body.',
  });
  assert.equal(oldScope.isError, true);
  assert.match(oldScope.content[0].text, /space/i);

  // SPC-47: default target is personal
  const propDefault = JSON.parse(
    srvBefore.handleToolCall('memory_propose', {
      action: 'create',
      summary: 'Default target rule',
      type: 'rule',
      body: 'Goes to personal.',
    }).content[0].text,
  );
  assert.equal(propDefault.space, 'personal');

  // SPC-51: project scope still works
  const propProj = JSON.parse(
    srvBefore.handleToolCall('memory_propose', {
      action: 'create',
      scope: 'project',
      summary: 'Database migrations use squashed SQL files',
      type: 'decision',
      body: 'Keep schema migrations in db/migrations with sequential timestamps.',
    }).content[0].text,
  );
  assert.equal(propProj.scope, 'project');

  // Now enable acme in projDir
  assert.equal(runCli(['space', 'enable', 'acme'], { homeDir, userHome, cwd: projDir }).status, 0);
  const srv = new FaberMemoryMcpServer({ homeDir, cwd: projDir });

  // SPC-56 & SPC-57: search names space & space filter limits results
  const searchAll = JSON.parse(srv.handleToolCall('memory_search', { query: 'shared' }).content[0].text);
  assert.ok(searchAll.results.some((r: { space: string }) => r.space === 'acme'));
  assert.ok(searchAll.results.some((r: { space: string }) => r.space === 'personal'));

  const searchAcme = JSON.parse(srv.handleToolCall('memory_search', { query: 'shared', space: 'acme' }).content[0].text);
  assert.ok(searchAcme.results.every((r: { space: string }) => r.space === 'acme'));

  // SPC-58: bare id in two active spaces returns both labelled
  const getBoth = JSON.parse(srv.handleToolCall('memory_get', { ids: ['shared-id'] }).content[0].text);
  assert.equal(getBoth.entries.length, 2);
  assert.ok(getBoth.entries.some((e: { space: string }) => e.space === 'acme'));
  assert.ok(getBoth.entries.some((e: { space: string }) => e.space === 'personal'));

  // Qualified <space>:<id> returns only that space
  const getOne = JSON.parse(srv.handleToolCall('memory_get', { ids: ['acme:shared-id'] }).content[0].text);
  assert.equal(getOne.entries.length, 1);
  assert.equal(getOne.entries[0].space, 'acme');

  // SPC-48 & SPC-108: agent proposal for active named space is staged, never direct-saved
  const propAcme = JSON.parse(
    srv.handleToolCall('memory_propose', {
      action: 'create',
      space: 'acme',
      summary: 'Acme agent rule',
      type: 'rule',
      body: 'Staged for review.',
    }).content[0].text,
  );
  assert.equal(propAcme.status, 'staged');
  assert.equal(propAcme.space, 'acme');

  // SPC-52: dictated memory for non-default space goes to review marked "user asked"
  const propUserAcme = JSON.parse(
    srv.handleToolCall('memory_propose', {
      action: 'create',
      space: 'acme',
      source: 'user',
      user_quote: 'remember that staging deployments freeze on Fridays',
      summary: 'Staging deployments freeze every Friday afternoon',
      type: 'rule',
      body: 'Do not deploy to staging after 14:00 UTC on Fridays.',
    }).content[0].text,
  );
  assert.equal(propUserAcme.status, 'staged');
  assert.equal(propUserAcme.label, 'user asked');

  // SPC-132: standalone approve names target space and remote
  const appAcme = runCli(['approve', propAcme.proposal_id], { homeDir, userHome });
  assert.equal(appAcme.status, 0, appAcme.stderr);
  assert.ok(appAcme.stdout.includes('acme'));
  assert.ok(appAcme.stdout.includes(acmeBare));

  // SPC-137: removing a space orphans its proposals even if a new space with same name is added
  assert.equal(runCli(['space', 'remove', 'acme', '--yes'], { homeDir, userHome }).status, 0);
  const { bareDir: acmeBare2 } = createBareRemoteWithMain(path.join(tmp, 'acme-remote-2'));
  assert.equal(runCli(['space', 'add', 'acme', '--remote', acmeBare2, '--yes'], { homeDir, userHome }).status, 0);
  const appOrphan = runCli(['approve', propUserAcme.proposal_id], { homeDir, userHome });
  assert.notEqual(appOrphan.status, 0);
  assert.match(appOrphan.stderr, /no target space/i);
});

test('SPC-81..SPC-84, SPC-125: migration from legacy personal/team config and interrupted migration retry', () => {
  const tmp = makeTempDir();
  const homeDir = path.join(tmp, 'home');
  const personalDir = path.join(tmp, 'personal');
  const { bareDir, seedDir } = createBareRemoteWithMain(path.join(tmp, 'team-remote'));
  commitMarkdownFile(seedDir, 'team-rule.md', `---\nsummary: Team rule\ntype: rule\n---\n\nBody.\n`);
  git(['-C', seedDir, 'push', 'origin', 'main']);

  gitInitSoloRepo(personalDir);
  commitMarkdownFile(personalDir, 'personal-rule.md', `---\nsummary: Personal rule\ntype: rule\n---\n\nBody.\n`);
  const teamDir = path.join(tmp, 'team');
  git(['clone', bareDir, teamDir]);

  // Write a legacy v1 config.json (without `spaces` or `spacesMigrated`)
  fs.mkdirSync(homeDir, { recursive: true });
  const legacyConfig = {
    version: 1,
    userTag: 'dev',
    tokenBudget: 1500,
    staleDays: 14,
    similarityThreshold: 0.45,
    roots: {
      personal: { uuid: 'uuid-p', path: personalDir, scope: 'personal', pushMode: 'auto' },
      team: { uuid: 'uuid-t', path: teamDir, scope: 'team', remote: bareDir, submitMode: 'pr' },
    },
  };
  fs.writeFileSync(getConfigPath(homeDir), JSON.stringify(legacyConfig, null, 2), 'utf8');

  // SPC-125: fail first compile (pinned over budget) -> migration is NOT recorded yet
  const cfgFail = loadConfig(homeDir);
  cfgFail.tokenBudget = 1;
  commitMarkdownFile(personalDir, 'pinned-fail.md', `---\nsummary: Pinned\ntype: rule\nl0: body\n---\n\nLong pinned body.\n`);
  saveConfig(cfgFail, homeDir);
  const compFail = compileGlobalL0(loadConfig(homeDir), { homeDir });
  assert.equal(compFail.ok, false);
  assert.notEqual(loadConfig(homeDir).spacesMigrated, true);
  assert.ok(fs.existsSync(`${getConfigPath(homeDir)}.pre-spaces.bak`));

  // Fix budget -> compile succeeds -> migration completes & prints note once (SPC-81, SPC-82, SPC-84)
  const cfgOk = loadConfig(homeDir);
  cfgOk.tokenBudget = 1500;
  saveConfig(cfgOk, homeDir);
  const comp1 = runCli(['compile'], { homeDir });
  assert.equal(comp1.status, 0, comp1.stderr);
  assert.match(comp1.stdout, /faber-memory space list/);
  const migrated = loadConfig(homeDir);
  assert.equal(migrated.spacesMigrated, true);
  assert.equal(migrated.spaces?.find((s) => s.name === 'personal')?.pushMode, 'auto');
  assert.equal(migrated.spaces?.find((s) => s.name === 'team')?.everywhere, true);
  assert.equal(migrated.spaces?.find((s) => s.name === 'team')?.submitMode, 'pr');

  // SPC-84: second run prints no migration note
  const comp2 = runCli(['compile'], { homeDir });
  assert.equal(comp2.status, 0);
  assert.ok(!comp2.stdout.includes('Migrated your personal/team setup'));
});

test('SPC-62, SPC-63, SPC-110, SPC-86, SPC-88: sync all spaces, push skips pr/ro, doctor unpushed, stats per space', () => {
  const tmp = makeTempDir();
  const { homeDir, userHome } = initDefaultSpace(tmp);
  const { bareDir: autoBare } = createBareRemoteWithMain(path.join(tmp, 'auto-rem'));
  const { bareDir: prBare } = createBareRemoteWithMain(path.join(tmp, 'pr-rem'));
  const { bareDir: roBare } = createBareRemoteWithMain(path.join(tmp, 'ro-rem'));

  assert.equal(runCli(['space', 'add', 'auto-sp', '--remote', autoBare, '--yes'], { homeDir, userHome }).status, 0);
  assert.equal(runCli(['space', 'add', 'pr-sp', '--remote', prBare, '--submit-mode', 'pr', '--yes'], { homeDir, userHome }).status, 0);
  assert.equal(runCli(['space', 'add', 'ro-sp', '--remote', roBare, '--read-only', '--yes'], { homeDir, userHome }).status, 0);

  // Add local commits to all three
  const cfg = loadConfig(homeDir);
  for (const name of ['auto-sp', 'pr-sp', 'ro-sp']) {
    const spPath = cfg.spaces!.find((s) => s.name === name)!.path;
    commitMarkdownFile(spPath, `${name}-local.md`, `---\nsummary: Local in ${name}\ntype: rule\n---\n\nBody.\n`);
  }

  // SPC-86: doctor reports unpushed commits per space
  const doc = runCli(['doctor'], { homeDir, userHome });
  assert.match(doc.stdout, /auto-sp.*1 unpushed commit/i);

  // SPC-110: push pushes only auto-sp, leaves pr-sp and ro-sp alone
  const pushed = runCli(['push'], { homeDir, userHome });
  assert.equal(pushed.status, 0, pushed.stderr);
  assert.ok(pushed.stdout.includes('[auto-sp]'));
  assert.ok(!pushed.stdout.includes('[pr-sp]'));
  assert.ok(!pushed.stdout.includes('[ro-sp]'));

  // SPC-63: one unreachable space does not stop sync of others
  fs.rmSync(roBare, { recursive: true, force: true });
  const synced = runCli(['sync'], { homeDir, userHome });
  assert.notEqual(synced.status, 0);
  assert.match(synced.stderr, /ro-sp/);

  // SPC-88: stats counts lookups per space
  assert.equal(runCli(['space', 'set', 'auto-sp', 'everywhere', 'on'], { homeDir, userHome }).status, 0);
  const srv = new FaberMemoryMcpServer({ homeDir, cwd: tmp });
  srv.handleToolCall('memory_get', { ids: ['auto-sp:auto-sp-local'] });
  const stats = runCli(['stats'], { homeDir, userHome });
  assert.equal(stats.status, 0);
  assert.match(stats.stdout, /Lookups by space:.*auto-sp=1/);
});

test('SPC-148, SPC-149: project-scope zero results hint at active spaces; scope description says to leave it out', () => {
  const tmp = makeTempDir();
  const { homeDir, personalDir } = initDefaultSpace(tmp);
  commitMarkdownFile(personalDir, 'zebra-rule.md', `---\nsummary: Zebra crossing rule\ntype: rule\n---\n\nZebra body.\n`);
  const projDir = path.join(tmp, 'proj');
  gitInitSoloRepo(projDir);
  fs.mkdirSync(path.join(projDir, '.faber', 'memory'), { recursive: true });
  const srv = new FaberMemoryMcpServer({ homeDir, cwd: projDir });

  // SPC-149 (amended by Feature 15 FR-01 / RSG-01: scope replaced by project_only boolean)
  const tool = srv.listTools().find((t) => t.name === 'memory_search')!;
  const props = tool.inputSchema.properties as Record<string, { description?: string }>;
  assert.equal(props.scope, undefined);
  const projectOnlyDesc = props.project_only.description!;
  assert.match(projectOnlyDesc, /leave false/i);
  assert.match(projectOnlyDesc, /every active space/);
  assert.match(projectOnlyDesc, /exclude all spaces/);

  // SPC-148: single query
  const scoped = JSON.parse(srv.handleToolCall('memory_search', { query: 'zebra', scope: 'project' }).content[0].text);
  assert.equal(scoped.results.length, 0);
  const hint = scoped.metadata.warnings.find((w: string) => w.startsWith('scope "project" found no matches'));
  assert.ok(hint, JSON.stringify(scoped.metadata.warnings));
  assert.match(hint, /\(personal\)/);
  assert.match(hint, /without scope/);

  // SPC-148: multi-query mode
  const multi = JSON.parse(
    srv.handleToolCall('memory_search', { queries: ['zebra', 'nothing-here-xyz'], scope: 'project' }).content[0].text,
  );
  assert.equal(multi.entries.length, 0);
  const multiHint = multi.metadata.warnings.find((w: string) => w.startsWith('scope "project" found no matches'));
  assert.ok(multiHint);
  assert.match(multiHint, /for "zebra", "nothing-here-xyz"/);

  // No hint when nothing matches anywhere, or when scope is left out
  const none = JSON.parse(srv.handleToolCall('memory_search', { query: 'nothing-here-xyz', scope: 'project' }).content[0].text);
  assert.ok(!none.metadata.warnings.some((w: string) => w.startsWith('scope "project"')));
  const unscoped = JSON.parse(srv.handleToolCall('memory_search', { query: 'zebra' }).content[0].text);
  assert.equal(unscoped.results.length, 1);
  assert.ok(!unscoped.metadata.warnings.some((w: string) => w.startsWith('scope "project"')));
});

test('SPC-163, SPC-164, SPC-165: an empty space remote is a known state; a broken space still fails', async () => {
  const tmp = makeTempDir();
  const { homeDir, userHome, personalDir } = initDefaultSpace(tmp);
  commitMarkdownFile(personalDir, 'zebra-rule.md', `---\nsummary: Zebra crossing rule\ntype: rule\n---\n\nZebra body.\n`);
  const emptyBare = path.join(tmp, 'empty.git');
  git(['init', '--bare', '-b', 'main', emptyBare]);
  const clonePath = path.join(tmp, 'acme-clone');
  git(['clone', '-q', emptyBare, clonePath]);

  const cfg = loadConfig(homeDir);
  cfg.spaces = [
    ...(cfg.spaces || []),
    { uuid: 'u-empty', name: 'acme', path: clonePath, remote: emptyBare, everywhere: true, submitMode: 'auto' },
  ];
  saveConfig(cfg, homeDir);

  // SPC-163: doctor says WARN with a one-line hint, no FAIL for the space
  const doc = runCli(['doctor'], { homeDir, userHome });
  assert.match(doc.stdout, /\[WARN\] Spaces/);
  assert.ok(!/\[FAIL\] Spaces/.test(doc.stdout));
  assert.match(doc.stdout, /Space "acme" remote is empty/);
  assert.match(doc.stdout, /Push a first commit to that remote/);
  assert.ok(!/Space "acme".*(missing|not a Git)/.test(doc.stdout));

  // SPC-164: sync and memory_search give no warning about the empty remote
  const synced = runCli(['sync'], { homeDir, userHome });
  assert.equal(synced.status, 0, synced.stderr);
  assert.ok(!/no such ref|acme\]/.test(synced.stdout + synced.stderr));
  const srv = new FaberMemoryMcpServer({ homeDir, cwd: tmp });
  srv.startNonBlockingSync();
  await srv.waitForStartupSyncForTest();
  const res = JSON.parse(srv.handleToolCall('memory_search', { query: 'zebra' }).content[0].text);
  assert.equal(res.results.length, 1);
  assert.ok(!res.metadata.warnings.some((w: string) => /no such ref|acme/.test(w)), JSON.stringify(res.metadata.warnings));

  // The space is read once its remote receives a first commit.
  const seed = path.join(tmp, 'seed');
  git(['clone', '-q', emptyBare, seed]);
  git(['-C', seed, 'config', 'user.name', 'Seed']);
  git(['-C', seed, 'config', 'user.email', 'seed@example.com']);
  commitMarkdownFile(seed, 'late.md', `---\nsummary: Late rule\ntype: rule\n---\n\nBody.\n`);
  git(['-C', seed, 'push', '-q', 'origin', 'HEAD:main']);
  assert.equal(runCli(['sync'], { homeDir, userHome }).status, 0);
  assert.ok(fs.existsSync(path.join(clonePath, 'late.md')));

  // SPC-165: a space folder that is not a Git repository still FAILs
  const cfg2 = loadConfig(homeDir);
  cfg2.spaces = [
    ...(cfg2.spaces || []).filter((s) => s.name !== 'acme'),
    { uuid: 'u-broken', name: 'broken', path: path.join(tmp, 'missing'), everywhere: true, submitMode: 'auto' },
  ];
  saveConfig(cfg2, homeDir);
  const doc2 = runCli(['doctor'], { homeDir, userHome });
  assert.match(doc2.stdout, /\[FAIL\] Spaces/);
});

test('SPC-163: a legacy team root with an empty remote is a doctor WARN, not a FAIL', () => {
  const tmp = makeTempDir();
  const { homeDir, userHome } = initDefaultSpace(tmp);
  const emptyBare = path.join(tmp, 'team.git');
  git(['init', '--bare', '-b', 'main', emptyBare]);
  const clonePath = path.join(tmp, 'team-clone');
  git(['clone', '-q', emptyBare, clonePath]);
  const cfg = loadConfig(homeDir);
  delete cfg.spaces;
  cfg.roots.team = { scope: 'team', uuid: 'u-team', path: clonePath, remote: emptyBare } as never;
  saveConfig(cfg, homeDir);
  const doc = runCli(['doctor'], { homeDir, userHome });
  assert.match(doc.stdout, /\[WARN\] Config & Git roots/);
  assert.match(doc.stdout, /team root remote is empty/);
  assert.match(doc.stdout, /Push a first commit to the team remote/);
  assert.ok(!/Space "team" remote is empty/.test(doc.stdout));
  assert.ok(!/no valid HEAD commit/.test(doc.stdout));
});

test('SPC-164: an unreachable remote of an empty space is waited for once', async () => {
  const tmp = makeTempDir();
  const emptyBare = path.join(tmp, 'empty.git');
  git(['init', '--bare', '-b', 'main', emptyBare]);
  const clonePath = path.join(tmp, 'clone');
  git(['clone', '-q', emptyBare, clonePath]);
  const countFile = path.join(tmp, 'calls.txt');
  const slow = path.join(tmp, 'slow-upload-pack.sh');
  fs.writeFileSync(slow, `#!/bin/sh\necho x >> "${countFile}"\nsleep 3\n`, { mode: 0o755 });
  git(['-C', clonePath, 'config', 'remote.origin.uploadpack', slow]);

  const res = await gitPullFfOnly(clonePath, 1000);
  assert.equal(res.ok, false);
  assert.equal(res.timedOut, true);
  assert.equal(fs.readFileSync(countFile, 'utf8').trim().split('\n').length, 1);
});
