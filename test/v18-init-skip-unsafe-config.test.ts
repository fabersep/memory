import * as assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { test } from 'node:test';
import { FAKE_BIN_DIR, makeTempDir, runCli } from './helpers.js';

const GLOBAL_PATH = path.join(FAKE_BIN_DIR, 'faber-memory');
const COMMENTED = '{\n  // my servers\n  "mcpServers": { "other": { "command": "x", "env": { "KEY": "s3cret-value" } } }\n}\n';
const CLAIMS_SUCCESS = /Memory is connected|already connected|already in place|already set up|would be connected/;

const UNSAFE_JSON: Record<string, string> = {
  'a // comment': COMMENTED,
  'a trailing comma': '{"mcpServers":{"other":{"command":"x"},}}',
  'a byte order mark': '\uFEFF{"mcpServers":{"other":{"command":"x"}}}',
  'broken text': '{"mcpServers":{"other":',
  'a list at the top level': '[{"other":1}]',
  'a list of servers': '{"mcpServers":[{"name":"other"}]}',
  'null servers': '{"mcpServers":null,"other":1}',
  'a text faber-memory entry': '{"mcpServers":{"other":{"command":"x"},"faber-memory":"disabled"}}',
};

const OTHER_TOML_FORMS: Record<string, string> = {
  'inline table': '[mcp_servers]\nfaber-memory = { command = "faber-memory", args = ["serve"] }\n',
  'inline table after another server': '[mcp_servers] # mine\nother = { command = "x", args = [\n  "a",\n] }\n"faber-memory" = { command = "y" }\n',
  'dotted keys in the table': "[mcp_servers]\r\n'faber-memory'.command = \"faber-memory\"\r\n",
  'dotted keys at the top level': 'mcp_servers.faber-memory.command = "faber-memory"\nmcp_servers.faber-memory.args = ["serve"]\n',
  'quoted dotted keys': 'mcp_servers."faber-memory" = { command = "y" }\n',
  'double-quoted header': '["mcp_servers".faber-memory]\ncommand = "y"\n',
  'single-quoted header': "[ 'mcp_servers' . \"faber-memory\" ]\ncommand = \"y\"\n",
  'quoted servers header with a key': '["mcp_servers"]\nfaber-memory = { command = "y" }\n',
  'only a sub-table': '[mcp_servers.faber-memory.env]\nA = "1"\n',
  'inline mcp_servers': 'mcp_servers = { other = { command = "x" } }\n',
};

function fixture() {
  const tmp = makeTempDir();
  const homeDir = path.join(tmp, 'home');
  const userHome = path.join(tmp, 'user');
  fs.mkdirSync(userHome, { recursive: true });
  assert.equal(runCli(['setup', path.join(tmp, 'personal')], { homeDir, userHome }).status, 0);
  const file = (...parts: string[]) => path.join(userHome, ...parts);
  const run = (...args: string[]) => {
    const res = runCli(['init', ...args], { homeDir, userHome });
    assert.equal(res.status, 0, res.stderr);
    return res.stdout + res.stderr;
  };
  return {
    claude: file('.claude.json'),
    claudeMd: file('.claude', 'CLAUDE.md'),
    cursor: file('.cursor', 'mcp.json'),
    codex: file('.codex', 'config.toml'),
    agentsMd: file('.codex', 'AGENTS.md'),
    run,
  };
}

function write(file: string, text: string) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, text);
}

function assertUntouched(file: string, text: string) {
  assert.equal(fs.readFileSync(file, 'utf8'), text);
  assert.ok(!fs.existsSync(`${file}.bak`));
}

for (const [name, text] of Object.entries(UNSAFE_JSON)) {
  test(`01/AC-19l: init leaves a JSON config with ${name} alone and connects the others`, () => {
    const f = fixture();
    write(f.claude, text);
    write(f.cursor, text);
    write(f.codex, 'model = "x"\n');
    f.run('--engine', 'claude-code,cursor,codex');
    assertUntouched(f.claude, text);
    assertUntouched(f.cursor, text);
    assert.match(fs.readFileSync(f.codex, 'utf8'), /^model = "x"\n\n\[mcp_servers\.faber-memory\]/);
    assert.match(fs.readFileSync(f.claudeMd, 'utf8'), /faber-memory:start/);
  });
}

for (const flags of [[], ['--preview'], ['--details']]) {
  test(`01/AC-19m: the skip message is clear and safe (init ${flags.join(' ')})`, () => {
    const f = fixture();
    write(f.cursor, COMMENTED);
    const out = f.run('--engine', 'cursor', ...flags);
    assert.match(out, /Cursor\s+MCP config skipped/);
    assert.ok(out.includes(`${f.cursor} was left as it is, because it is not plain JSON`));
    assert.match(out, /Make it plain JSON .* run "faber-memory init" again/);
    assert.ok(out.includes(`"faber-memory": ${JSON.stringify({ command: GLOBAL_PATH, args: ['serve'] })}`));
    assert.ok(!out.includes('s3cret-value') && !out.includes('my servers'));
    assert.doesNotMatch(out, CLAIMS_SUCCESS);
    assertUntouched(f.cursor, COMMENTED);
  });
}

test('01/AC-19m: --details does not call a skipped file that mentions faber-memory already in place', () => {
  const f = fixture();
  write(f.cursor, '{ // faber-memory\n}');
  const out = f.run('--engine', 'cursor', '--details');
  assert.match(out, /skipped: the file was left as it is/);
  assert.match(out, /If the faber-memory entry already in the file works, nothing is needed/);
  assert.doesNotMatch(out, CLAIMS_SUCCESS);
});

for (const [name, text, kept] of [
  ['empty', '', {}],
  ['whitespace-only', ' \n\n', {}],
  ['fresh', '{"theme":"dark"}', { theme: 'dark' }],
] as const) {
  test(`01/AC-19n: ${name} JSON config still gets the entry`, () => {
    const f = fixture();
    write(f.claude, text);
    f.run('--engine', 'claude-code');
    assert.deepEqual(JSON.parse(fs.readFileSync(f.claude, 'utf8')), {
      ...kept,
      mcpServers: { 'faber-memory': { command: 'faber-memory', args: ['serve'] } },
    });
  });
}

for (const [name, text] of Object.entries(OTHER_TOML_FORMS)) {
  test(`01/AC-19o: init adds no second faber-memory key to a Codex config (${name})`, () => {
    const f = fixture();
    write(f.codex, text);
    const out = f.run('--engine', 'codex');
    assertUntouched(f.codex, text);
    assert.match(out, /Codex\s+MCP config skipped/);
    assert.ok(out.includes(`${f.codex} was left as it is`));
    assert.ok(out.includes('Turn that setting into [mcp_servers.<name>] tables'));
    assert.ok(!out.includes('[mcp_servers.faber-memory]') && !out.includes('pre-approves'));
    assert.doesNotMatch(out, CLAIMS_SUCCESS);
    assert.match(fs.readFileSync(f.agentsMd, 'utf8'), /faber-memory:start/);
  });
}

test('01/AC-19p: other mentions in a Codex config do not cause a skip', () => {
  const f = fixture();
  const text = [
    '# faber-memory = { command = "x" }',
    'notes = "mcp_servers.faber-memory = 1"',
    '[projects."/work/faber-memory"]',
    'trust_level = "trusted"',
    '[mcp_servers]',
    'other = { command = "x" }',
    '[mcp_servers.faber-memory-old]',
    'command = "y"',
    '[features]',
    'faber-memory = true',
  ].join('\n');
  write(f.codex, text);
  f.run('--engine', 'codex');
  const after = fs.readFileSync(f.codex, 'utf8');
  assert.ok(after.startsWith(`${text}\n\n[mcp_servers.faber-memory]\n`));
  assert.equal(after.match(/^\[mcp_servers\.faber-memory\]$/gm)?.length, 1);
});

test('01/AC-19q: init --undo leaves a file it cannot edit, names it, and removes the instruction block', () => {
  const f = fixture();
  write(f.claudeMd, 'My own rules.\n');
  f.run('--engine', 'claude-code');
  const claude = '{\n  // mine\n  "mcpServers": { "faber-memory": { "command": "faber-memory", "args": ["serve"] } }\n}\n';
  fs.rmSync(`${f.claude}.bak`, { force: true });
  write(f.claude, claude);
  write(f.cursor, COMMENTED);
  const out = f.run('--undo', '--engine', 'claude-code,cursor');
  assertUntouched(f.claude, claude);
  assertUntouched(f.cursor, COMMENTED);
  assert.equal(fs.readFileSync(f.claudeMd, 'utf8'), 'My own rules.\n');
  assert.ok(out.includes(`${f.claude} was left as it is`));
  assert.match(out, /Remove its "faber-memory" entry by hand/);
  assert.ok(!out.includes(f.cursor));
});

test('01/AC-19q: init --undo leaves and names a Codex config with an inline entry', () => {
  const f = fixture();
  write(f.codex, OTHER_TOML_FORMS['inline table']);
  const out = f.run('--undo', '--engine', 'codex');
  assertUntouched(f.codex, OTHER_TOML_FORMS['inline table']);
  assert.ok(out.includes(`${f.codex} was left as it is`));
});

test('01/AC-19r: a repeated init with one skipped file does not say all is set up', () => {
  const f = fixture();
  f.run('--engine', 'codex');
  write(f.cursor, COMMENTED);
  const out = f.run('--engine', 'cursor,codex');
  assert.match(out, /Codex\s+already connected/);
  assert.match(out, /Cursor\s+MCP config skipped/);
  assert.doesNotMatch(out, /already set up/);
});
