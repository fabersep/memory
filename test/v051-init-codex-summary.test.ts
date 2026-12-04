import * as assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { test } from 'node:test';
import {
  BLOCK_START,
  detectTargetEngines,
  removeMcpToml,
  upsertMcpToml,
} from '../src/init.js';
import { makeTempDir, runCli } from './helpers.js';

const CODEX_TOML = `notify = ["x"]

[mcp_servers.node_repl]
command = "/bin/node_repl"

[mcp_servers.node_repl.env]
A = "1"
`;

test('AC-19f: init detects Codex and wires AGENTS.md plus a config.toml MCP table', () => {
  const tmp = makeTempDir();
  const homeDir = path.join(tmp, 'home');
  const userHome = path.join(tmp, 'user');
  const codexDir = path.join(userHome, '.codex');
  fs.mkdirSync(codexDir, { recursive: true });
  const tomlPath = path.join(codexDir, 'config.toml');
  fs.writeFileSync(tomlPath, CODEX_TOML, 'utf8');

  assert.deepEqual(detectTargetEngines(userHome), ['codex']);

  const res = runCli(['init', path.join(tmp, 'personal')], { homeDir, userHome });
  assert.equal(res.status, 0, res.stderr);
  assert.match(res.stdout, /Codex\s+connected/);

  const agents = fs.readFileSync(path.join(codexDir, 'AGENTS.md'), 'utf8');
  assert.ok(agents.includes(BLOCK_START));
  // 09 FR-06: the compiled index is inlined instead of a read instruction.
  assert.ok(agents.includes('# Memory (L0)'));
  assert.ok(!agents.includes('At session start, read'));

  const toml = fs.readFileSync(tomlPath, 'utf8');
  assert.ok(toml.startsWith(CODEX_TOML.trimEnd()), 'existing TOML kept verbatim');
  assert.match(toml, /\[mcp_servers\.faber-memory\]\ncommand = "npx"\nargs = \["-y", "@fabersep\/memory", "serve"\]/);
  assert.equal(fs.readFileSync(`${tomlPath}.bak`, 'utf8'), CODEX_TOML);

  // Second run leaves both files byte-for-byte alone.
  const again = runCli(['init'], { homeDir, userHome });
  assert.equal(again.status, 0, again.stderr);
  assert.match(again.stdout, /Codex\s+already connected, nothing changed/);
  assert.equal(fs.readFileSync(tomlPath, 'utf8'), toml);

  // Undo removes only the faber-memory table (and its subtables).
  const undo = runCli(['init', '--undo'], { homeDir, userHome });
  assert.equal(undo.status, 0, undo.stderr);
  assert.match(undo.stdout, /Codex\s+disconnected/);
  assert.equal(fs.readFileSync(tomlPath, 'utf8'), CODEX_TOML);
  assert.ok(!fs.readFileSync(path.join(codexDir, 'AGENTS.md'), 'utf8').includes(BLOCK_START));
});

test('AC-19f: TOML upsert keeps a faber-memory table written by the user or the Codex app', () => {
  const reordered = `${CODEX_TOML}\n[mcp_servers."faber-memory"]\nargs = ["serve"]\ncommand = "faber-memory"\n\n[mcp_servers."faber-memory".env]\nX = "1"\n\n[features]\ny = true\n`;
  assert.equal(upsertMcpToml(reordered), reordered);
  const removed = removeMcpToml(reordered);
  assert.ok(!removed.includes('faber-memory'), removed);
  assert.ok(removed.includes('[features]\ny = true'));
  assert.ok(removed.includes('[mcp_servers.node_repl.env]'));
  assert.equal(
    upsertMcpToml(null),
    '[mcp_servers.faber-memory]\ncommand = "npx"\nargs = ["-y", "@fabersep/memory", "serve"]\n\n' +
      '[mcp_servers.faber-memory.tools.memory_search]\napproval_mode = "approve"\n\n' +
      '[mcp_servers.faber-memory.tools.memory_get]\napproval_mode = "approve"\n',
  );
});

test('AC-19g: init prints one plain line per assistant; Before/After only with --details', () => {
  const tmp = makeTempDir();
  const homeDir = path.join(tmp, 'home');
  const userHome = path.join(tmp, 'user');
  const mcpPath = path.join(userHome, '.gemini', 'config', 'mcp_config.json');
  fs.mkdirSync(path.dirname(mcpPath), { recursive: true });
  // Same entry as init writes, different key order and formatting.
  const raw = '{"mcpServers":{"faber-memory":{"args":["-y","@fabersep/memory","serve"],"command":"npx"}}}';
  fs.writeFileSync(mcpPath, raw, 'utf8');

  const res = runCli(['init', path.join(tmp, 'personal')], { homeDir, userHome });
  assert.equal(res.status, 0, res.stderr);
  assert.match(res.stdout, /Antigravity\s+connected/);
  assert.doesNotMatch(res.stdout, /Before:|After:|═/);
  assert.match(res.stdout, /faber-memory init --details/);
  assert.match(res.stdout, /faber-memory init --undo/);
  // An MCP entry that is already right is never rewritten or reformatted.
  assert.equal(fs.readFileSync(mcpPath, 'utf8'), raw);

  const details = runCli(['init', '--details'], { homeDir, userHome });
  assert.equal(details.status, 0, details.stderr);
  assert.match(details.stdout, /Antigravity\s+already connected, nothing changed/);
  assert.match(details.stdout, /\[antigravity\] mcp-config/);
  assert.match(details.stdout, /already in place/);
  assert.match(details.stdout, /Everything was already set up/);
});
