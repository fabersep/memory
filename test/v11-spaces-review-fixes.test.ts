import test from 'node:test';
import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { FaberMemoryMcpServer, gitInitSoloRepo, loadConfig, saveConfig } from '../src/index.js';
import { findHeadEntryPath, readHeadFile } from '../src/git.js';
import { startMove } from '../src/move.js';
import { commitMarkdownFile, git, makeTempDir, runCli } from './helpers.js';

function setup() {
  const tmp = makeTempDir();
  const homeDir = path.join(tmp, 'home');
  const userHome = path.join(tmp, 'user');
  fs.mkdirSync(userHome, { recursive: true });
  assert.equal(runCli(['setup', path.join(tmp, 'personal')], { homeDir, userHome }).status, 0);
  assert.equal(runCli(['space', 'add', 'acme', '--everywhere', '--yes'], { homeDir, userHome }).status, 0);
  const config = loadConfig(homeDir);
  const personal = config.spaces!.find((s) => s.name === 'personal')!.path;
  const acme = config.spaces!.find((s) => s.name === 'acme')!.path;
  return { tmp, homeDir, userHome, personal, acme };
}

const entry = (summary: string) => `---\nsummary: ${summary}\ntype: rule\n---\n\n${summary}.\n`;

test('review fix: a space setting changed on the space survives saveConfig (legacy roots do not overwrite it)', () => {
  const { homeDir } = setup();
  const config = loadConfig(homeDir);
  config.roots.team = { uuid: 'team-uuid', path: '/nowhere', scope: 'team', submitMode: 'auto' };
  config.spaces!.push({ uuid: 'team-uuid', name: 'team', path: '/nowhere', everywhere: true, isDefault: false, submitMode: 'auto' });
  config.roots.personal!.pushMode = 'ask';
  saveConfig(config, homeDir);

  const next = loadConfig(homeDir);
  next.spaces!.find((s) => s.name === 'team')!.submitMode = 'pr';
  next.spaces!.find((s) => s.name === 'personal')!.pushMode = 'auto';
  saveConfig(next, homeDir);

  const after = loadConfig(homeDir);
  assert.equal(after.spaces!.find((s) => s.name === 'team')!.submitMode, 'pr');
  assert.equal(after.roots.team!.submitMode, 'pr');
  assert.equal(after.spaces!.find((s) => s.name === 'personal')!.pushMode, 'auto');
});

test('review fix: move finds an entry stored in a subfolder and refuses a target holding it in a subfolder', () => {
  const { homeDir, personal, acme } = setup();
  fs.mkdirSync(path.join(personal, 'rules'), { recursive: true });
  commitMarkdownFile(personal, 'rules/use-pnpm.md', entry('Use pnpm'));
  assert.equal(findHeadEntryPath(personal, 'use-pnpm'), 'rules/use-pnpm.md');

  const moved = startMove(loadConfig(homeDir), 'personal', 'use-pnpm', 'acme', homeDir);
  assert.equal(moved.ok, true, moved.errors.join('\n'));
  assert.equal(findHeadEntryPath(personal, 'use-pnpm'), null);
  assert.ok(readHeadFile(acme, 'use-pnpm.md'));

  fs.mkdirSync(path.join(personal, 'notes'), { recursive: true });
  commitMarkdownFile(personal, 'notes/use-pnpm.md', entry('Use pnpm again'));
  fs.mkdirSync(path.join(acme, 'sub'), { recursive: true });
  git(['-C', acme, 'mv', 'use-pnpm.md', 'sub/use-pnpm.md']);
  git(['-C', acme, 'commit', '-qm', 'move into sub']);
  const dup = startMove(loadConfig(homeDir), 'personal', 'use-pnpm', 'acme', homeDir);
  assert.equal(dup.ok, false);
  assert.match(dup.errors.join('\n'), /already exists in target space/);
});

test('review fix: an update proposal must target the space that holds the entry', () => {
  const { homeDir, acme, tmp } = setup();
  commitMarkdownFile(acme, 'acme-rule.md', entry('Acme rule'));
  const repo = path.join(tmp, 'repo');
  gitInitSoloRepo(repo);
  const srv = new FaberMemoryMcpServer({ homeDir, cwd: repo });
  const res = srv.handleToolCall('memory_propose', {
    action: 'update',
    target_id: 'acme-rule',
    summary: 'Acme rule v2',
    type: 'rule',
    body: 'Acme rule v2.',
  });
  assert.equal(res.isError, true);
  assert.match(res.content[0].text, /is in space \\"acme\\"/);
  const ok = srv.handleToolCall('memory_propose', {
    action: 'update',
    space: 'acme',
    target_id: 'acme-rule',
    summary: 'Acme rule v2',
    type: 'rule',
    body: 'Acme rule v2.',
  });
  assert.notEqual(ok.isError, true, ok.content[0].text);
});
