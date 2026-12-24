import * as assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { test } from 'node:test';
import { BLOCK_END, BLOCK_START, FaberMemoryMcpServer, runDoctor } from '../src/index.js';
import { commitMarkdownFile, makeTempDir, runCli } from './helpers.js';

// Amendments: 01 FR-04 (related-entry notice), 01 FR-09 (hygiene fix hint), 02 FR-06 (second memory index).

function personalWithRule(tmp: string): { homeDir: string; personal: string } {
  const homeDir = path.join(tmp, 'home');
  const personal = path.join(tmp, 'personal');
  assert.equal(runCli(['setup', personal], { homeDir }).status, 0);
  commitMarkdownFile(
    personal,
    'run-tests.md',
    `---\nsummary: Always run tests before merging\ntype: rule\n---\n\nRun the test suite on every pull request.\n`,
  );
  return { homeDir, personal };
}

function propose(server: FaberMemoryMcpServer, summary: string, body: string) {
  return JSON.parse(
    server.handleToolCall('memory_propose', { action: 'create', space: 'personal', summary, type: 'rule', body }).content[0].text,
  );
}

test('AC-10b: a staged create lists related entries below the threshold, or an empty similar list', () => {
  const tmp = makeTempDir('v03-ac10b-');
  const { homeDir } = personalWithRule(tmp);
  const server = new FaberMemoryMcpServer({ homeDir, cwd: tmp });

  const related = propose(server, 'Run the formatter before merging code changes', 'Run the formatter before merging code changes');
  assert.equal(related.status, 'staged');
  assert.equal(related.similar.length, 1);
  assert.equal(related.similar[0].id, 'run-tests');
  assert.equal(related.similar[0].scope, 'personal');
  assert.equal(related.similar[0].summary, 'Always run tests before merging');
  assert.ok(related.similar[0].similarity >= 0.25 && related.similar[0].similarity < 0.45);
  assert.equal(related.similar_note, 'a related entry exists; prefer update if it is the same fact');

  const unrelated = propose(server, 'Prefer tabs for indentation in Go files', 'Use gofmt defaults.');
  assert.equal(unrelated.status, 'staged');
  assert.deepEqual(unrelated.similar, []);
  assert.equal(unrelated.similar_note, undefined);
});

test('AC-20c: hygiene findings carry a fix hint and never print the raw secret', () => {
  const tmp = makeTempDir('v03-ac20c-');
  const { homeDir, personal } = personalWithRule(tmp);
  const server = new FaberMemoryMcpServer({ homeDir, cwd: tmp });

  const pathRes = server.handleToolCall('memory_propose', {
    action: 'create', space: 'personal', summary: 'Project folder', type: 'reference', body: 'Code is in /Users/alice/Projects/x.',
  }).content[0].text;
  assert.match(pathRes, /fix: write ~\/ or \$HOME instead of \/Users\/<name>\//);

  const token = 'Bearer abcdefghijklmnop1234567890';
  const tokenRes = server.handleToolCall('memory_propose', {
    action: 'create', space: 'personal', summary: 'API access', type: 'reference', body: `Send ${token} to the API.`,
  }).content[0].text;
  assert.match(tokenRes, /fix: remove the value; store a pointer to where it lives instead/);
  assert.ok(!tokenRes.includes('abcdefghijklmnop1234567890'));

  commitMarkdownFile(personal, 'path-entry.md', `---\nsummary: Folder\ntype: reference\n---\n\nSee /Users/alice/notes.\n`);
  const check = runCli(['compile', '--check', '--repo', personal], { homeDir });
  assert.notEqual(check.status, 0);
  assert.match(check.stdout + check.stderr, /fix: write ~\/ or \$HOME instead of \/Users\/<name>\//);

});

test('02/AC-22c: doctor warns when an engine instruction file loads a second memory index', () => {
  const tmp = makeTempDir('v03-ac22c-');
  const { homeDir } = personalWithRule(tmp);
  const userHome = path.join(tmp, 'user');
  assert.equal(runCli(['init', '--engine', 'claude-code,antigravity'], { homeDir, userHome }).status, 0);
  const claudeMd = path.join(userHome, '.claude', 'CLAUDE.md');
  const geminiMd = path.join(userHome, '.gemini', 'GEMINI.md');
  for (const f of [claudeMd, geminiMd]) assert.ok(fs.readFileSync(f, 'utf8').includes(BLOCK_START) && fs.readFileSync(f, 'utf8').includes(BLOCK_END));

  const clean = runDoctor({ homeDir, userHome, cwd: tmp }).checks.find((ch) => ch.id === 'engine-wiring');
  assert.ok(!clean?.details.some((d) => /another memory index/.test(d)), clean?.details.join('; '));

  fs.appendFileSync(claudeMd, '\n@~/.other-memory/memory/MEMORY.md\n');
  fs.appendFileSync(geminiMd, '\nAt start, read ~/.other-memory/memory/MEMORY.md too.\n');
  const before = [fs.readFileSync(claudeMd), fs.readFileSync(geminiMd)];

  const check = runDoctor({ homeDir, userHome, cwd: tmp }).checks.find((ch) => ch.id === 'engine-wiring');
  assert.equal(check?.status, 'WARN');
  assert.ok(check?.details.some((d) => d.startsWith('claude-code:') && d.includes('~/.other-memory/memory/MEMORY.md')));
  assert.ok(check?.details.some((d) => d.startsWith('antigravity:') && d.includes('~/.other-memory/memory/MEMORY.md')));
  assert.match(check?.hint || '', /Remove the other memory index lines/);
  assert.deepEqual([fs.readFileSync(claudeMd), fs.readFileSync(geminiMd)], before);
});

test('02/AC-22d: doctor lists Codex in the wired engines only when it is wired', () => {
  const tmp = makeTempDir('v03-ac22d-');
  const { homeDir } = personalWithRule(tmp);
  const userHome = path.join(tmp, 'user');
  const wiring = () => runDoctor({ homeDir, userHome, cwd: tmp }).checks.find((ch) => ch.id === 'engine-wiring');
  const wired = () => wiring()?.details.find((d) => d.startsWith('Wired engines:')) ?? '';

  assert.equal(runCli(['init', '--engine', 'claude-code'], { homeDir, userHome }).status, 0);
  assert.ok(!/codex/.test(wired()), wired());

  assert.equal(runCli(['init', '--engine', 'codex'], { homeDir, userHome }).status, 0);
  assert.match(wired(), /codex \(L0\+MCP\)/);

  const toml = path.join(userHome, '.codex', 'config.toml');
  const agents = path.join(userHome, '.codex', 'AGENTS.md');
  const tomlBefore = fs.readFileSync(toml);
  fs.writeFileSync(toml, '[other]\nx = 1\n');
  assert.match(wired(), /codex \(L0\)/);
  fs.writeFileSync(toml, tomlBefore);
  fs.writeFileSync(agents, 'no block here\n');
  assert.match(wired(), /codex \(MCP\)/);
  assert.deepEqual(fs.readFileSync(toml), tomlBefore);
  assert.equal(fs.readFileSync(agents, 'utf8'), 'no block here\n');
});
