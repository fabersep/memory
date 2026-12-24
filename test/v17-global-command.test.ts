import * as assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { test } from 'node:test';
import { classifyMcpEntry, getEngineSpecs, planOrApplyInit, removeMcpToml, resolveGlobalCommand, upsertMcpToml } from '../src/init.js';
import { loadConfig } from '../src/config.js';
import { FAKE_BIN_DIR, makeTempDir, runCli } from './helpers.js';

const GLOBAL_PATH = path.join(FAKE_BIN_DIR, 'faber-memory');
const NPX_ENTRY = { command: 'npx', args: ['-y', '@fabersep/memory', 'serve'] };

function fixture() {
  const tmp = makeTempDir();
  const homeDir = path.join(tmp, 'home');
  const userHome = path.join(tmp, 'user');
  fs.mkdirSync(userHome, { recursive: true });
  assert.equal(runCli(['setup', path.join(tmp, 'personal')], { homeDir, userHome }).status, 0);
  return { tmp, homeDir, userHome };
}

function servers(file: string): Record<string, any> {
  return JSON.parse(fs.readFileSync(file, 'utf8')).mcpServers;
}

test('AC-19h: a fresh init writes the global command, with an absolute path for GUI apps', () => {
  const { homeDir, userHome } = fixture();
  const res = runCli(['init', '--engine', 'claude-code,antigravity,cursor,claude-desktop,codex'], { homeDir, userHome });
  assert.equal(res.status, 0, res.stderr);
  const claude = servers(path.join(userHome, '.claude.json'))['faber-memory'];
  assert.deepEqual(claude, { command: 'faber-memory', args: ['serve'] });
  const agy = servers(path.join(userHome, '.gemini', 'config', 'mcp_config.json'))['faber-memory'];
  assert.deepEqual(agy, { command: 'faber-memory', args: ['serve'] });
  const cursor = servers(path.join(userHome, '.cursor', 'mcp.json'))['faber-memory'];
  assert.deepEqual(cursor, { command: GLOBAL_PATH, args: ['serve'] });
  const desktopFile = getEngineSpecs()['claude-desktop'].mcpConfigFile!(userHome);
  assert.deepEqual(servers(desktopFile)['faber-memory'], { command: GLOBAL_PATH, args: ['serve'] });
  const toml = fs.readFileSync(path.join(userHome, '.codex', 'config.toml'), 'utf8');
  assert.match(toml, /\[mcp_servers\.faber-memory\]\ncommand = "faber-memory"\nargs = \["serve"\]/);
  assert.ok(!toml.includes('npx'));
});

test('AC-19i: init replaces the old npx entry once, keeps other keys and other servers', () => {
  const { homeDir, userHome } = fixture();
  const file = path.join(userHome, '.claude.json');
  fs.writeFileSync(
    file,
    JSON.stringify({ mcpServers: { other: { command: 'x' }, 'faber-memory': { ...NPX_ENTRY, env: { A: '1' } } } }),
  );
  const tomlFile = path.join(userHome, '.codex', 'config.toml');
  fs.mkdirSync(path.dirname(tomlFile), { recursive: true });
  fs.writeFileSync(
    tomlFile,
    'model = "x"\n\n[mcp_servers.faber-memory]\ncommand = "npx"\nargs = ["-y", "@fabersep/memory", "serve"]\n\n[mcp_servers.faber-memory.tools.memory_search]\napproval_mode = "approve"\n',
  );
  const args = ['init', '--engine', 'claude-code,codex'];
  assert.equal(runCli(args, { homeDir, userHome }).status, 0);
  const s = servers(file);
  assert.deepEqual(s['faber-memory'], { command: 'faber-memory', args: ['serve'], env: { A: '1' } });
  assert.deepEqual(s.other, { command: 'x' });
  const toml = fs.readFileSync(tomlFile, 'utf8');
  assert.equal(toml.match(/\[mcp_servers\.faber-memory\]/g)?.length, 1);
  assert.ok(toml.includes('command = "faber-memory"\nargs = ["serve"]'));
  assert.ok(!toml.includes('npx'));
  assert.ok(toml.startsWith('model = "x"'));
  // A second run changes nothing.
  const again = runCli(args, { homeDir, userHome });
  assert.match(again.stdout, /already connected|nothing changed/);
  assert.equal(fs.readFileSync(tomlFile, 'utf8'), toml);
});

test('AC-19i (undo): undo removes both the new and the old npx entries', () => {
  const { homeDir, userHome } = fixture();
  const fresh = path.join(userHome, '.claude.json');
  const legacy = path.join(userHome, '.cursor', 'mcp.json');
  assert.equal(runCli(['init', '--engine', 'claude-code'], { homeDir, userHome }).status, 0);
  fs.mkdirSync(path.dirname(legacy), { recursive: true });
  fs.writeFileSync(legacy, JSON.stringify({ mcpServers: { 'faber-memory': NPX_ENTRY, keep: { command: 'y' } } }));
  const tomlFile = path.join(userHome, '.codex', 'config.toml');
  fs.mkdirSync(path.dirname(tomlFile), { recursive: true });
  fs.writeFileSync(tomlFile, 'a = 1\n\n[mcp_servers.faber-memory]\ncommand = "npx"\nargs = ["-y", "@fabersep/memory", "serve"]\n');
  const res = runCli(['init', '--undo', '--engine', 'claude-code,cursor,codex'], { homeDir, userHome });
  assert.equal(res.status, 0, res.stderr);
  assert.equal(servers(fresh)['faber-memory'], undefined);
  assert.deepEqual(Object.keys(servers(legacy)), ['keep']);
  assert.equal(fs.readFileSync(tomlFile, 'utf8'), 'a = 1\n');
});

test("AC-19j: a user's own faber-memory entry stays on init and on undo", () => {
  const { homeDir, userHome } = fixture();
  const pinned = { command: 'npx', args: ['-y', '@fabersep/memory@0.9.0', 'serve'] };
  const file = path.join(userHome, '.claude.json');
  const raw = JSON.stringify({ mcpServers: { 'faber-memory': pinned } }, null, 2) + '\n';
  fs.writeFileSync(file, raw);
  const tomlFile = path.join(userHome, '.codex', 'config.toml');
  fs.mkdirSync(path.dirname(tomlFile), { recursive: true });
  const toml = '[mcp_servers.faber-memory]\ncommand = "node"\nargs = ["/opt/mem/cli.js", "serve"]\n';
  fs.writeFileSync(tomlFile, toml);
  for (const extra of [[], ['--undo']]) {
    const res = runCli(['init', ...extra, '--engine', 'claude-code,codex'], { homeDir, userHome });
    assert.equal(res.status, 0, res.stderr);
    assert.equal(fs.readFileSync(file, 'utf8'), raw);
    assert.equal(fs.readFileSync(tomlFile, 'utf8'), toml);
  }
  assert.equal(classifyMcpEntry('npx', ['-y', '@fabersep/memory@0.9.0', 'serve']), 'other');
  assert.equal(classifyMcpEntry('/usr/local/bin/faber-memory', ['serve']), 'global');
});

test('AC-19k: init stops with a clear message when the global command is missing', () => {
  const { homeDir, userHome } = fixture();
  const emptyBin = makeTempDir('faber-mem-nobin-');
  const res = runCli(['init', '--engine', 'claude-code'], { homeDir, userHome, env: { PATH: emptyBin } });
  assert.notEqual(res.status, 0);
  assert.match(res.stderr + res.stdout, /npm install -g @fabersep\/memory/);
  assert.ok(!fs.existsSync(path.join(userHome, '.claude.json')));
  assert.ok(!fs.existsSync(path.join(userHome, '.claude', 'CLAUDE.md')));
  // Undo still works without the command.
  const undo = runCli(['init', '--undo', '--engine', 'claude-code'], { homeDir, userHome, env: { PATH: emptyBin } });
  assert.equal(undo.status, 0, undo.stderr);
});

test('AC-22e: doctor reports an old npx entry and a global path that no longer exists', () => {
  const { homeDir, userHome } = fixture();
  fs.writeFileSync(path.join(userHome, '.claude.json'), JSON.stringify({ mcpServers: { 'faber-memory': NPX_ENTRY } }));
  fs.mkdirSync(path.join(userHome, '.cursor'), { recursive: true });
  const gone = path.join(userHome, 'gone', 'faber-memory');
  fs.writeFileSync(
    path.join(userHome, '.cursor', 'mcp.json'),
    JSON.stringify({ mcpServers: { 'faber-memory': { command: gone, args: ['serve'] } } }),
  );
  const res = runCli(['doctor', '--json'], { homeDir, userHome });
  const wiring = JSON.parse(res.stdout).checks.find((c: any) => c.id === 'engine-wiring');
  assert.equal(wiring.status, 'WARN');
  const text = wiring.details.join('\n');
  assert.match(text, /claude-code: the MCP entry still starts Memory through npx/);
  assert.ok(text.includes(`cursor: the MCP entry points to ${gone}, which no longer exists`));
  assert.match(wiring.hint, /faber-memory init/);
});

test('AC-19k (preview): planOrApplyInit throws the missing-command message in preview too', () => {
  const { homeDir, userHome } = fixture();
  const saved = process.env.PATH;
  process.env.PATH = makeTempDir('faber-mem-nobin-');
  try {
    assert.throws(
      () => planOrApplyInit(loadConfig(homeDir), { homeDir, userHome, engines: ['claude-code'] }),
      /npm install -g @fabersep\/memory/,
    );
  } finally {
    process.env.PATH = saved;
  }
});

test('AC-19k: a missing command stops init before any personal repo or config is created', () => {
  const tmp = makeTempDir();
  const homeDir = path.join(tmp, 'home');
  const userHome = path.join(tmp, 'user');
  const emptyBin = makeTempDir('faber-mem-nobin-');
  const res = runCli(['init'], { homeDir, userHome, env: { PATH: emptyBin } });
  assert.notEqual(res.status, 0);
  assert.match(res.stderr + res.stdout, /npm install -g @fabersep\/memory/);
  assert.ok(!fs.existsSync(homeDir));
  assert.ok(!fs.existsSync(path.join(tmp, 'user', '.faber')));
});

test('AC-19i: a stale absolute path is replaced and env is kept; Codex TOML with a comment and CRLF upgrades', () => {
  const { homeDir, userHome } = fixture();
  const file = path.join(userHome, '.cursor', 'mcp.json');
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(
    file,
    JSON.stringify({ mcpServers: { 'faber-memory': { command: '/gone/faber-memory', args: ['serve'], env: { A: '1' } } } }),
  );
  const tomlFile = path.join(userHome, '.codex', 'config.toml');
  fs.mkdirSync(path.dirname(tomlFile), { recursive: true });
  fs.writeFileSync(
    tomlFile,
    '[mcp_servers.faber-memory]\r\ncommand = "npx" # old\r\nargs = ["-y", "@fabersep/memory", "serve"]\r\n',
  );
  assert.equal(runCli(['init', '--engine', 'cursor,codex'], { homeDir, userHome }).status, 0);
  assert.deepEqual(servers(file)['faber-memory'], { command: GLOBAL_PATH, args: ['serve'], env: { A: '1' } });
  const toml = fs.readFileSync(tomlFile, 'utf8');
  assert.ok(toml.includes('command = "faber-memory"\r\nargs = ["serve"]\r\n'), JSON.stringify(toml));
});

test('AC-22e: doctor also flags an old npx table in Codex and ignores a user-owned entry', () => {
  const { homeDir, userHome } = fixture();
  fs.mkdirSync(path.join(userHome, '.codex'), { recursive: true });
  const tomlFile = path.join(userHome, '.codex', 'config.toml');
  fs.writeFileSync(tomlFile, '[mcp_servers.faber-memory]\ncommand = "npx"\nargs = ["-y", "@fabersep/memory", "serve"]\n');
  fs.writeFileSync(
    path.join(userHome, '.claude.json'),
    JSON.stringify({ mcpServers: { 'faber-memory': { command: 'node', args: ['/opt/x.js'] } } }),
  );
  const run = () =>
    JSON.parse(runCli(['doctor', '--json'], { homeDir, userHome }).stdout).checks.find((c: any) => c.id === 'engine-wiring');
  const text = run().details.join('\n');
  assert.match(text, /codex: the MCP entry still starts Memory through npx/);
  assert.ok(!text.includes('claude-code: the MCP'));
});

test('AC-19k: the temporary command of an npx run does not count as installed', () => {
  const bin = path.join(makeTempDir(), '_npx', 'abc123', 'node_modules', '.bin');
  fs.mkdirSync(bin, { recursive: true });
  fs.writeFileSync(path.join(bin, 'faber-memory'), '#!/bin/sh\nexit 0\n', { mode: 0o755 });
  assert.equal(resolveGlobalCommand(bin), null);
  assert.equal(resolveGlobalCommand(path.relative(process.cwd(), bin)), null);
  assert.equal(resolveGlobalCommand([bin, FAKE_BIN_DIR].join(path.delimiter)), GLOBAL_PATH);
});

test('AC-19i: a Codex entry whose args are split over lines is upgraded and removed', () => {
  for (const eol of ['\n', '\r\n']) {
    const file = (...entry: string[]) => ['[mcp_servers.faber-memory]', ...entry, 'enabled = true', '', '[other]', 'x = 1', ''].join(eol);
    const args = ['args = [', '  "-y",', '  "@fabersep/memory",', '  "serve",', ']'];
    const next = file('command = "faber-memory"', 'args = ["serve"]');
    assert.equal(upsertMcpToml(file('command = "npx"', ...args)), next);
    assert.equal(upsertMcpToml(file(...args, 'command = "npx"')), file('args = ["serve"]', 'command = "faber-memory"'));
    assert.equal(removeMcpToml(file('command = "npx"', ...args)).trim(), `[other]${eol}x = 1`);
    // Still the user's own: another package version, and an array that never closes.
    const pinned = file('command = "npx"', 'args = [', '  "-y",', '  "@fabersep/memory@0.9.0",', '  "serve",', ']');
    assert.equal(upsertMcpToml(pinned), pinned);
    assert.equal(removeMcpToml(pinned), pinned);
    const open = file('command = "npx"', 'args = [', '  "-y",');
    assert.equal(upsertMcpToml(open), open);
  }
});

test('a very long config line is read quickly', () => {
  const pad = ' '.repeat(100_000);
  const toml = `[mcp_servers.faber-memory]\ncommand = "faber-memory"\nargs =${pad}["serve"${pad}x\n${pad}args${pad}x\n`;
  const t0 = Date.now();
  assert.equal(upsertMcpToml(toml), toml);
  assert.ok(Date.now() - t0 < 2000, `took ${Date.now() - t0} ms`);
});
