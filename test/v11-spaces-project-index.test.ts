import test from 'node:test';
import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as path from 'node:path';
import {
  ANTIGRAVITY_RULE_REL,
  CLAUDE_LOCAL_REL,
  FaberMemoryMcpServer,
  gitInitSoloRepo,
  loadConfig,
  PROJECT_BLOCK_START,
} from '../src/index.js';
import { commitMarkdownFile, git, makeTempDir, runCli } from './helpers.js';

function setupEnv(tmp: string) {
  const homeDir = path.join(tmp, 'home');
  const userHome = path.join(tmp, 'user');
  const personalDir = path.join(tmp, 'personal');
  fs.mkdirSync(path.join(userHome, '.claude'), { recursive: true });
  fs.mkdirSync(path.join(userHome, '.gemini'), { recursive: true });
  assert.equal(runCli(['setup', personalDir], { homeDir, userHome }).status, 0);
  assert.equal(runCli(['space', 'add', 'acme', '--yes'], { homeDir, userHome }).status, 0);
  const acmePath = loadConfig(homeDir).spaces!.find((s) => s.name === 'acme')!.path;
  commitMarkdownFile(acmePath, 'acme-rule.md', `---\nsummary: Acme project rule\ntype: rule\n---\n\nAcme body.\n`);
  return { homeDir, userHome, personalDir, acmePath };
}

test('SPC-27, SPC-29, SPC-37, SPC-38, SPC-101, SPC-130: Claude Code & Antigravity project files, exclude, disable cleanup', () => {
  const tmp = makeTempDir();
  const { homeDir, userHome } = setupEnv(tmp);
  const projDir = path.join(tmp, 'proj');
  gitInitSoloRepo(projDir);
  git(['-C', projDir, 'remote', 'add', 'origin', 'https://git.example.com/org/proj.git']);

  const en = runCli(['space', 'enable', 'acme'], { homeDir, userHome, cwd: projDir });
  assert.equal(en.status, 0, en.stderr);

  // SPC-37 & SPC-130: Claude Code CLAUDE.local.md with managed block naming project + exclude
  const claudeLocal = path.join(projDir, CLAUDE_LOCAL_REL);
  assert.ok(fs.existsSync(claudeLocal));
  const claudeText = fs.readFileSync(claudeLocal, 'utf8');
  assert.ok(claudeText.includes(PROJECT_BLOCK_START));
  assert.ok(claudeText.includes('git.example.com/org/proj'));
  assert.match(claudeText, /ignore this block/i);
  assert.ok(claudeText.includes('## acme'));
  assert.ok(claudeText.includes('acme-rule'));

  // SPC-38: Antigravity rule file with trigger: always_on + exclude
  const agyRule = path.join(projDir, ANTIGRAVITY_RULE_REL);
  assert.ok(fs.existsSync(agyRule));
  const agyText = fs.readFileSync(agyRule, 'utf8');
  assert.ok(agyText.includes('trigger: always_on'));
  assert.ok(agyText.includes('acme-rule'));

  const excludePath = path.join(projDir, '.git', 'info', 'exclude');
  const excludeText = fs.readFileSync(excludePath, 'utf8');
  assert.ok(excludeText.includes(CLAUDE_LOCAL_REL));
  assert.ok(excludeText.includes(ANTIGRAVITY_RULE_REL));
  assert.equal(git(['-C', projDir, 'status', '--porcelain']), '');

  // SPC-29 & SPC-101: disabling last space removes tool-created files and exclude lines
  const dis = runCli(['space', 'disable', 'acme'], { homeDir, userHome, cwd: projDir });
  assert.equal(dis.status, 0, dis.stderr);
  assert.ok(!fs.existsSync(claudeLocal));
  assert.ok(!fs.existsSync(agyRule));
  const excludeAfter = fs.readFileSync(excludePath, 'utf8');
  assert.ok(!excludeAfter.includes(CLAUDE_LOCAL_REL));
  assert.ok(!excludeAfter.includes(ANTIGRAVITY_RULE_REL));
});

test('SPC-42 & SPC-102: user text in CLAUDE.local.md is preserved when block is written and removed', () => {
  const tmp = makeTempDir();
  const { homeDir, userHome } = setupEnv(tmp);
  const projDir = path.join(tmp, 'proj');
  gitInitSoloRepo(projDir);
  const claudeLocal = path.join(projDir, CLAUDE_LOCAL_REL);
  fs.writeFileSync(claudeLocal, '# My Local Notes\n\nKeep this untouched.\n', 'utf8');

  assert.equal(runCli(['space', 'enable', 'acme'], { homeDir, userHome, cwd: projDir }).status, 0);
  const withBlock = fs.readFileSync(claudeLocal, 'utf8');
  assert.ok(withBlock.startsWith('# My Local Notes\n\nKeep this untouched.'));
  assert.ok(withBlock.includes(PROJECT_BLOCK_START));

  assert.equal(runCli(['space', 'disable', 'acme'], { homeDir, userHome, cwd: projDir }).status, 0);
  assert.ok(fs.existsSync(claudeLocal));
  const afterRemove = fs.readFileSync(claudeLocal, 'utf8');
  assert.ok(afterRemove.includes('Keep this untouched.'));
  assert.ok(!afterRemove.includes(PROJECT_BLOCK_START));
});

test('SPC-103: tracked CLAUDE.local.md is never written and warns naming the file', () => {
  const tmp = makeTempDir();
  const { homeDir, userHome } = setupEnv(tmp);
  const projDir = path.join(tmp, 'proj');
  gitInitSoloRepo(projDir);
  const claudeLocal = path.join(projDir, CLAUDE_LOCAL_REL);
  fs.writeFileSync(claudeLocal, '# Tracked file\n', 'utf8');
  git(['-C', projDir, 'add', CLAUDE_LOCAL_REL]);
  git(['-C', projDir, 'commit', '-m', 'track CLAUDE.local.md']);

  const en = runCli(['space', 'enable', 'acme'], { homeDir, userHome, cwd: projDir });
  assert.equal(en.status, 0);
  assert.match(en.stderr, /CLAUDE\.local\.md.*tracked/i);
  assert.equal(fs.readFileSync(claudeLocal, 'utf8'), '# Tracked file\n');
});

test('SPC-43, SPC-44, SPC-45, SPC-46: compile refreshes remembered projects, forgets deleted, cleans reassigned, doctor reports stale', () => {
  const tmp = makeTempDir();
  const { homeDir, userHome, acmePath } = setupEnv(tmp);

  const proj1 = path.join(tmp, 'proj1');
  const proj2 = path.join(tmp, 'proj2');
  const proj3 = path.join(tmp, 'proj3');
  for (const p of [proj1, proj2, proj3]) gitInitSoloRepo(p);
  git(['-C', proj1, 'remote', 'add', 'origin', 'https://git.example.com/org/p1.git']);
  git(['-C', proj2, 'remote', 'add', 'origin', 'https://git.example.com/org/p2.git']);
  git(['-C', proj3, 'remote', 'add', 'origin', 'https://git.example.com/org/p3.git']);

  assert.equal(runCli(['space', 'enable', 'acme'], { homeDir, userHome, cwd: proj1 }).status, 0);
  assert.equal(runCli(['space', 'enable', 'acme'], { homeDir, userHome, cwd: proj2 }).status, 0);
  assert.equal(runCli(['space', 'enable', 'acme'], { homeDir, userHome, cwd: proj3 }).status, 0);

  // Add a new entry to acme -> compile outside proj1 refreshes proj1 (SPC-43)
  commitMarkdownFile(acmePath, 'acme-new.md', `---\nsummary: New acme rule\ntype: rule\n---\n\nNew.\n`);

  // Delete proj2 (SPC-44)
  fs.rmSync(proj2, { recursive: true, force: true });

  // Reassign proj3's remote to a different repo (SPC-45)
  git(['-C', proj3, 'remote', 'set-url', 'origin', 'https://git.example.com/org/other.git']);

  const comp = runCli(['compile'], { homeDir, userHome, cwd: tmp });
  assert.equal(comp.status, 0, comp.stderr);
  assert.ok(fs.readFileSync(path.join(proj1, CLAUDE_LOCAL_REL), 'utf8').includes('acme-new'));
  assert.ok(!fs.existsSync(path.join(proj3, CLAUDE_LOCAL_REL)));
  assert.match(comp.stderr, /proj3/);

  const cfgAfter = loadConfig(homeDir);
  assert.equal(cfgAfter.projects?.['git.example.com/org/p2']?.lastFolders.length, 0);

  // SPC-46: doctor reports stale project block naming engine and suggesting compile
  fs.writeFileSync(
    path.join(proj1, CLAUDE_LOCAL_REL),
    `${PROJECT_BLOCK_START}\nstale content\n<!-- faber-memory:project:end -->\n`,
    'utf8',
  );
  const doc = runCli(['doctor'], { homeDir, userHome, cwd: proj1 });
  assert.match(doc.stdout, /Claude Code.*stale/i);
  assert.match(doc.stdout, /faber-memory compile/);
});

test('SPC-104: linked worktrees share exclude line and deleting one keeps main block & exclude', () => {
  const tmp = makeTempDir();
  const { homeDir, userHome } = setupEnv(tmp);
  const mainRepo = path.join(tmp, 'main-repo');
  const linkedWt = path.join(tmp, 'linked-wt');
  gitInitSoloRepo(mainRepo);
  git(['-C', mainRepo, 'remote', 'add', 'origin', 'https://git.example.com/org/wt-app.git']);
  git(['-C', mainRepo, 'worktree', 'add', '-b', 'feat', linkedWt]);

  assert.equal(runCli(['space', 'enable', 'acme'], { homeDir, userHome, cwd: mainRepo }).status, 0);
  assert.equal(runCli(['space', 'enable', 'acme'], { homeDir, userHome, cwd: linkedWt }).status, 0);
  assert.ok(fs.existsSync(path.join(mainRepo, CLAUDE_LOCAL_REL)));
  assert.ok(fs.existsSync(path.join(linkedWt, CLAUDE_LOCAL_REL)));

  // Delete linked worktree and compile
  fs.rmSync(linkedWt, { recursive: true, force: true });
  git(['-C', mainRepo, 'worktree', 'prune']);
  assert.equal(runCli(['compile'], { homeDir, userHome, cwd: tmp }).status, 0);

  assert.ok(fs.existsSync(path.join(mainRepo, CLAUDE_LOCAL_REL)));
  const excludeText = fs.readFileSync(path.join(mainRepo, '.git', 'info', 'exclude'), 'utf8');
  assert.ok(excludeText.includes(CLAUDE_LOCAL_REL));
});

test('SPC-131, SPC-138, SPC-85: MCP startup writes fresh clone files, cleans reassigned folder, init --undo removes project files', async () => {
  const tmp = makeTempDir();
  const { homeDir, userHome } = setupEnv(tmp);
  const origClone = path.join(tmp, 'orig-clone');
  const freshClone = path.join(tmp, 'fresh-clone');
  gitInitSoloRepo(origClone);
  gitInitSoloRepo(freshClone);
  git(['-C', origClone, 'remote', 'add', 'origin', 'https://git.example.com/org/cloned.git']);
  git(['-C', freshClone, 'remote', 'add', 'origin', 'https://git.example.com/org/cloned.git']);

  assert.equal(runCli(['space', 'enable', 'acme'], { homeDir, userHome, cwd: origClone }).status, 0);
  assert.ok(!fs.existsSync(path.join(freshClone, CLAUDE_LOCAL_REL)));

  // SPC-131: MCP server starts in untouched fresh clone -> writes Claude Code & Antigravity files
  const prevUserHome = process.env.FABER_USER_HOME;
  process.env.FABER_USER_HOME = userHome;
  try {
    const srv = new FaberMemoryMcpServer({ homeDir, cwd: freshClone });
    srv.startNonBlockingSync();
    await srv.waitForStartupSyncForTest();
    assert.ok(fs.existsSync(path.join(freshClone, CLAUDE_LOCAL_REL)));
    assert.ok(fs.existsSync(path.join(freshClone, ANTIGRAVITY_RULE_REL)));

    // SPC-138: reassign freshClone's remote -> next MCP server start removes stale blocks
    git(['-C', freshClone, 'remote', 'set-url', 'origin', 'https://git.example.com/org/no-spaces.git']);
    const srv2 = new FaberMemoryMcpServer({ homeDir, cwd: freshClone });
    srv2.startNonBlockingSync();
    await srv2.waitForStartupSyncForTest();
    assert.ok(!fs.existsSync(path.join(freshClone, CLAUDE_LOCAL_REL)));
    assert.ok(!fs.existsSync(path.join(freshClone, ANTIGRAVITY_RULE_REL)));
  } finally {
    if (prevUserHome === undefined) delete process.env.FABER_USER_HOME;
    else process.env.FABER_USER_HOME = prevUserHome;
  }

  // SPC-85: init --undo removes project files
  assert.ok(fs.existsSync(path.join(origClone, CLAUDE_LOCAL_REL)));
  assert.equal(runCli(['init', '--undo'], { homeDir, userHome }).status, 0);
  assert.ok(!fs.existsSync(path.join(origClone, CLAUDE_LOCAL_REL)));
  assert.ok(!fs.existsSync(path.join(origClone, ANTIGRAVITY_RULE_REL)));
});
