import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as http from 'node:http';
import * as path from 'node:path';
import test from 'node:test';
import {
  BLOCK_END,
  BLOCK_START,
  compileGlobalL0,
  DIRECT_SAVE_SESSION_CAP,
  FaberMemoryMcpServer,
  followRebasedDirectSave,
  getCompiledL0Path,
  getDirectSaveLogPath,
  listAllProposals,
  loadConfig,
  MCP_TOOLS,
  saveConfig,
  TOOL_GUIDANCE_LINE,
} from '../src/index.js';
import { startWebServer } from '../src/web.js';
import { commitMarkdownFile, createBareRemoteWithMain, disableL0Expand, git, makeTempDir, runCli } from './helpers.js';

// Feature 06: user-dictated memory (UDM-01..UDM-24).

const QUOTE = 'Remember this rule for all my future sessions: unit test files end in .check.ts';

function setup(): { tmp: string; homeDir: string; personal: string } {
  const tmp = makeTempDir('faber-udm-');
  const homeDir = path.join(tmp, 'home');
  const personal = path.join(tmp, 'personal');
  assert.equal(runCli(['setup', personal], { homeDir }).status, 0);
  disableL0Expand(homeDir);
  git(['-C', personal, 'config', 'user.name', 'Test User']);
  git(['-C', personal, 'config', 'user.email', 'test@example.com']);
  return { tmp, homeDir, personal };
}

function dictate(over: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    action: 'create',
    summary: 'Unit test files are named <module>.check.ts',
    type: 'rule',
    body: 'Name unit test files <module>.check.ts and keep them next to the module.',
    source: 'user',
    user_quote: QUOTE,
    ...over,
  };
}

function call(server: FaberMemoryMcpServer, args: Record<string, unknown>) {
  const res = server.handleToolCall('memory_propose', args);
  return { isError: Boolean(res.isError), body: JSON.parse(res.content[0].text) as Record<string, unknown> };
}

async function callAsync(server: FaberMemoryMcpServer, args: Record<string, unknown>) {
  const res = await server.handleToolCallAsync('memory_propose', args);
  return { isError: Boolean(res.isError), body: JSON.parse(res.content[0].text) as Record<string, unknown> };
}

function commitCount(repo: string): number {
  return Number(git(['-C', repo, 'rev-list', '--count', 'HEAD']));
}

function proposeEvents(homeDir: string): Record<string, unknown>[] {
  const file = path.join(homeDir, 'state', 'metrics.jsonl');
  if (!fs.existsSync(file)) return [];
  return fs
    .readFileSync(file, 'utf8')
    .split('\n')
    .filter(Boolean)
    .map((l) => JSON.parse(l) as Record<string, unknown>)
    .filter((e) => e.type === 'propose');
}

function bareRemote(tmp: string): string {
  const dir = path.join(tmp, 'remote.git');
  git(['init', '--bare', '-b', 'main', dir]);
  return dir;
}

test('UDM-01: source "user" without user_quote, or an unknown source, is a validation error', () => {
  const { homeDir, personal } = setup();
  const server = new FaberMemoryMcpServer({ homeDir, cwd: personal });
  const before = commitCount(personal);
  for (const args of [dictate({ user_quote: undefined }), dictate({ user_quote: '   ' }), dictate({ source: 'boss' })]) {
    const r = call(server, args);
    assert.equal(r.isError, true);
  }
  assert.equal(commitCount(personal), before);
  assert.equal(listAllProposals(homeDir).length, 0);
  assert.deepEqual(proposeEvents(homeDir).map((e) => e.outcome), ['validation_error', 'validation_error', 'validation_error']);
});

test('UDM-02: tool schema lists source and user_quote; still exactly 3 tools', () => {
  assert.equal(MCP_TOOLS.length, 3);
  const propose = MCP_TOOLS.find((t) => t.name === 'memory_propose')!;
  const props = propose.inputSchema.properties as Record<string, { enum?: readonly string[]; type: string }>;
  assert.deepEqual(props.source.enum, ['agent', 'user']);
  assert.equal(props.user_quote.type, 'string');
  assert.match(propose.description, /source "user"/);
  assert.match(propose.description, /user_quote/);
});

test('UDM-24: a call without source stages in pre-memory exactly as before', () => {
  const { homeDir, personal } = setup();
  const server = new FaberMemoryMcpServer({ homeDir, cwd: personal });
  const before = commitCount(personal);
  const r = call(server, dictate({ source: undefined, user_quote: undefined }));
  assert.equal(r.body.status, 'staged');
  assert.equal(r.body.staged_reason, undefined);
  assert.equal(commitCount(personal), before);
  const [p] = listAllProposals(homeDir);
  assert.equal(p.source, undefined);
  assert.equal(p.userQuote, undefined);
});

test('UDM-03 + UDM-04 + UDM-21: a personal create is saved directly in one commit with the quote in the commit body', () => {
  const { homeDir, personal } = setup();
  const server = new FaberMemoryMcpServer({ homeDir, cwd: personal });
  const before = commitCount(personal);
  const res = server.handleToolCall('memory_propose', dictate());
  const r = JSON.parse(res.content[0].text) as Record<string, unknown>;
  assert.equal(r.status, 'saved');
  assert.equal(r.entry_id, 'unit-test-files-are-named-module-check-ts');
  assert.equal(r.l0, 'line');
  assert.equal(r.push, 'local');
  assert.match(String(r.tell_user), /faber-memory undo unit-test-files-are-named-module-check-ts/);
  assert.match(String(r.note), /new sessions/);
  // UDM-21: the response never carries compiled L0 text.
  const l0 = fs.readFileSync(getCompiledL0Path(homeDir), 'utf8');
  assert.ok(!res.content[0].text.includes(l0.trim().split('\n')[0]));

  assert.equal(commitCount(personal), before + 1);
  assert.ok(l0.includes('Unit test files are named <module>.check.ts'));
  assert.equal(listAllProposals(homeDir).length, 0);

  // UDM-04
  assert.equal(git(['-C', personal, 'log', '-1', '--format=%s']), 'memory(create): unit-test-files-are-named-module-check-ts [user]');
  assert.ok(git(['-C', personal, 'log', '-1', '--format=%b']).includes(`User asked: "${QUOTE}"`));
  const file = fs.readFileSync(path.join(personal, 'unit-test-files-are-named-module-check-ts.md'), 'utf8');
  assert.ok(!file.includes('User asked'));
  assert.ok(!file.includes('user_quote'));
  assert.match(file, /l0: line/);
});

test('UDM-05: direct update and supersede write files as approve would', () => {
  const { homeDir, personal } = setup();
  commitMarkdownFile(personal, 'tabs.md', `---\nsummary: Indent with tabs\ntype: preference\n---\n\nUse tabs.\n`);
  commitMarkdownFile(personal, 'old-db.md', `---\nsummary: Use MySQL\ntype: decision\n---\n\nMySQL.\n`);
  const server = new FaberMemoryMcpServer({ homeDir, cwd: personal });

  const before = commitCount(personal);
  const up = call(server, dictate({ action: 'update', target_id: 'tabs', summary: 'Indent with two spaces', body: 'Use two spaces.', type: 'preference' }));
  assert.equal(up.body.status, 'saved');
  assert.equal(commitCount(personal), before + 1);
  assert.match(fs.readFileSync(path.join(personal, 'tabs.md'), 'utf8'), /Indent with two spaces/);

  const sup = call(server, dictate({ action: 'supersede', target_id: 'old-db', entry_id: 'postgres', summary: 'Use Postgres', body: 'Postgres.', type: 'decision' }));
  assert.equal(sup.body.status, 'saved');
  assert.equal(commitCount(personal), before + 2);
  const old = fs.readFileSync(path.join(personal, 'old-db.md'), 'utf8');
  assert.match(old, /status: superseded/);
  assert.match(old, /superseded_by: postgres/);
  assert.ok(fs.existsSync(path.join(personal, 'postgres.md')));
});

test('UDM-06: a secret or machine path in summary, body or quote blocks the call', () => {
  const { homeDir, personal } = setup();
  const server = new FaberMemoryMcpServer({ homeDir, cwd: personal });
  const before = commitCount(personal);
  const cases = [
    dictate({ body: 'Logs live in /Users/alice/logs.' }),
    dictate({ user_quote: 'remember my logs are in /Users/alice/logs' }),
    dictate({ summary: 'Token AKIAABCDEFGHIJKLMNOP' }),
  ];
  for (const args of cases) {
    const r = call(server, args);
    assert.equal(r.isError, true);
    assert.match(String(r.body.error), /Hygiene/);
  }
  assert.equal(commitCount(personal), before);
  assert.equal(listAllProposals(homeDir).length, 0);
  assert.ok(proposeEvents(homeDir).every((e) => e.outcome === 'hygiene_blocked' && e.origin === 'user'));
});

test('UDM-07: a near-duplicate of an active entry is blocked', () => {
  const { homeDir, personal } = setup();
  const server = new FaberMemoryMcpServer({ homeDir, cwd: personal });
  assert.equal(call(server, dictate()).body.status, 'saved');
  const before = commitCount(personal);
  const r = call(server, dictate());
  assert.equal(r.isError, true);
  assert.match(String(r.body.error), /Near-duplicate/);
  assert.equal(commitCount(personal), before);
});

test('UDM-08: a read-only personal root refuses; nothing written or staged', () => {
  const { homeDir, personal } = setup();
  const config = loadConfig(homeDir);
  config.roots.personal!.readOnly = true;
  saveConfig(config, homeDir);
  const server = new FaberMemoryMcpServer({ homeDir, cwd: personal });
  const before = commitCount(personal);
  const r = call(server, dictate());
  assert.equal(r.isError, true);
  assert.match(String(r.body.error), /read-only host/);
  assert.equal(commitCount(personal), before);
  assert.equal(listAllProposals(homeDir).length, 0);
});

test('UDM-09: an L0 budget overflow undoes the commit and stages the entry', () => {
  const { homeDir, personal } = setup();
  commitMarkdownFile(personal, 'keep.md', `---\nsummary: Keep this rule\ntype: rule\n---\n\nKeep.\n`);
  // Leave an uncommitted edit elsewhere: rollback must not touch it.
  fs.writeFileSync(path.join(personal, 'scratch.txt'), 'mine\n');
  const config = loadConfig(homeDir);
  const comp = compileGlobalL0(config, { homeDir });
  assert.ok(comp.ok);
  config.tokenBudget = comp.estimatedTokens + 2;
  saveConfig(config, homeDir);
  const l0Before = fs.readFileSync(getCompiledL0Path(homeDir), 'utf8');
  const head = git(['-C', personal, 'rev-parse', 'HEAD']);

  const server = new FaberMemoryMcpServer({ homeDir, cwd: personal });
  const r = call(server, dictate({ l0: 'always' }));
  assert.equal(r.body.status, 'staged');
  assert.equal(r.body.staged_reason, 'l0_budget');
  assert.equal(git(['-C', personal, 'rev-parse', 'HEAD']), head);
  assert.ok(!fs.existsSync(path.join(personal, 'unit-test-files-are-named-module-check-ts.md')));
  assert.equal(fs.readFileSync(path.join(personal, 'scratch.txt'), 'utf8'), 'mine\n');
  assert.equal(git(['-C', personal, 'status', '--porcelain']), '?? scratch.txt');
  assert.equal(fs.readFileSync(getCompiledL0Path(homeDir), 'utf8'), l0Before);
  const [p] = listAllProposals(homeDir);
  assert.equal(p.stagedReason, 'l0_budget');
  assert.equal(p.source, 'user');
  assert.equal(p.l0, 'always');
});

test('UDM-10: pushMode auto pushes a direct save; ask keeps it local and the next response reminds', async () => {
  const { tmp, homeDir, personal } = setup();
  const bare = bareRemote(tmp);
  assert.equal(runCli(['remote', 'add', bare], { homeDir }).status, 0);

  assert.equal(runCli(['config', 'set-push-mode', 'auto'], { homeDir }).status, 0);
  const server = new FaberMemoryMcpServer({ homeDir, cwd: personal });
  const a = await callAsync(server, dictate());
  assert.equal(a.body.status, 'saved');
  assert.equal(a.body.push, 'pushed');
  // Review F-3: a successful push leaves no unpushed reminder in the same response.
  assert.ok(!(a.body.warnings as string[]).some((w) => /not pushed/.test(w)), JSON.stringify(a.body.warnings));
  assert.match(git(['--git-dir', bare, 'log', '-1', '--format=%s', 'main']), /\[user\]$/);

  assert.equal(runCli(['config', 'set-push-mode', 'ask'], { homeDir }).status, 0);
  const b = await callAsync(server, dictate({ summary: 'Prefer small pull requests', body: 'Keep pull requests small.', type: 'preference' }));
  assert.equal(b.body.status, 'saved');
  assert.equal(b.body.push, 'local');
  assert.doesNotMatch(git(['--git-dir', bare, 'log', '-1', '--format=%s', 'main']), /small/);
  const next = JSON.parse(server.handleToolCall('memory_search', { query: '' }).content[0].text);
  assert.ok(next.metadata.warnings.some((w: string) => /not pushed/.test(w)));
});

test('UDM-11 + UDM-12: user-dictated l0 none or missing becomes line; body kept; agent none unchanged', () => {
  const { homeDir, personal } = setup();
  const server = new FaberMemoryMcpServer({ homeDir, cwd: personal });
  const none = call(server, dictate({ l0: 'none' }));
  assert.equal(none.body.l0, 'line');
  assert.match(String(none.body.l0_note), /was "none"/);
  assert.match(fs.readFileSync(path.join(personal, 'unit-test-files-are-named-module-check-ts.md'), 'utf8'), /l0: line/);

  const body = call(server, dictate({ l0: 'body', summary: 'Always squash merge', body: 'Squash merge every PR.' }));
  assert.equal(body.body.l0, 'body');
  assert.equal(body.body.l0_note, undefined);

  const agent = call(server, dictate({ source: undefined, user_quote: undefined, type: 'lesson', l0: 'none', summary: 'Lesson about flaky CI caches', body: 'Clear the cache.' }));
  assert.equal(agent.body.status, 'staged');
  const p = listAllProposals(homeDir).find((x) => x.summary === 'Lesson about flaky CI caches')!;
  assert.equal(p.l0, 'none');
});

test('UDM-25: an agent rule or preference with l0 none is staged as line with a note; other types and project scope keep none', () => {
  const { tmp, homeDir, personal } = setup();
  const server = new FaberMemoryMcpServer({ homeDir, cwd: personal });
  const agent = (over: Record<string, unknown>) => dictate({ source: undefined, user_quote: undefined, l0: 'none', ...over });

  const rule = call(server, agent({ summary: 'Prefix every log line with the module name', body: 'Log lines start with [module].' }));
  assert.equal(rule.body.status, 'staged');
  assert.match(String(rule.body.l0_note), /was "none"/);
  const pref = call(server, agent({ type: 'preference', summary: 'Answer in short bullet points', body: 'Keep answers short.' }));
  assert.equal(pref.body.status, 'staged');
  assert.match(String(pref.body.l0_note), /preference/);
  const decision = call(server, agent({ type: 'decision', summary: 'We picked SQLite for local caches', body: 'SQLite, not LevelDB.' }));
  assert.equal(decision.body.l0_note, undefined);
  const body = call(server, agent({ l0: 'body', summary: 'Never commit generated files', body: 'Generated files stay out of git.' }));
  assert.equal(body.body.l0_note, undefined);

  const byS = (s: string) => listAllProposals(homeDir).find((x) => x.summary === s)!;
  assert.equal(byS('Prefix every log line with the module name').l0, 'line');
  assert.equal(byS('Answer in short bullet points').l0, 'line');
  assert.equal(byS('We picked SQLite for local caches').l0, 'none');
  assert.equal(byS('Never commit generated files').l0, 'body');

  const project = path.join(tmp, 'proj');
  fs.mkdirSync(project);
  git(['init', '-q', '-b', 'main', project]);
  fs.mkdirSync(path.join(project, '.faber', 'memory'), { recursive: true });
  const pServer = new FaberMemoryMcpServer({ homeDir, cwd: project });
  const pr = call(pServer, agent({ scope: 'project', summary: 'Run the linter before each commit', body: 'npm run lint first.' }));
  assert.equal(pr.body.status, 'staged');
  assert.equal(pr.body.l0_note, undefined);
  assert.equal(byS('Run the linter before each commit').l0, 'none');
});

test('UDM-26 (updated by 10 FR-01 / OQ-2): the memory_propose schema describes l0 line and always', () => {
  const propose = MCP_TOOLS.find((t) => t.name === 'memory_propose')!;
  const l0 = (propose.inputSchema.properties as Record<string, { description?: string }>).l0;
  assert.match(String(l0.description), /"line".*startup index/s);
  assert.match(String(l0.description), /"always".*pinned/s);
});

test('UDM-13: user-dictated project calls are staged with source, quote and reason scope', () => {
  const { tmp, homeDir } = setup();
  const project = path.join(tmp, 'proj');
  fs.mkdirSync(project);
  git(['init', '-q', '-b', 'main', project]);
  fs.mkdirSync(path.join(project, '.faber', 'memory'), { recursive: true });
  const server = new FaberMemoryMcpServer({ homeDir, cwd: project });
  const r = call(server, dictate({ scope: 'project', l0: 'none' }));
  assert.equal(r.body.status, 'staged');
  assert.equal(r.body.staged_reason, 'scope');
  const [p] = listAllProposals(homeDir);
  assert.equal(p.source, 'user');
  assert.equal(p.userQuote, QUOTE);
  assert.equal(p.stagedReason, 'scope');
  assert.equal(p.l0, 'none'); // project keeps its own default (FR-03)
});

test('UDM-13 + UDM-11: a user-dictated team call is staged with reason scope and l0 line', () => {
  const { tmp, homeDir, personal } = setup();
  const { bareDir } = createBareRemoteWithMain(tmp);
  const teamDir = path.join(tmp, 'team');
  assert.equal(runCli(['setup', '--team', bareDir, '--path', teamDir, '--submit-mode', 'pr'], { homeDir }).status, 0);
  const server = new FaberMemoryMcpServer({ homeDir, cwd: personal });
  const before = git(['-C', teamDir, 'rev-parse', 'HEAD']);
  const r = call(server, dictate({ space: 'team', l0: 'none', summary: 'Two reviewers on every pull request', body: 'Ask two people.' }));
  assert.equal(r.body.status, 'staged');
  assert.equal(r.body.staged_reason, 'scope');
  assert.match(String(r.body.l0_note), /was "none"/);
  const [p] = listAllProposals(homeDir);
  assert.equal(p.scope, 'team');
  assert.equal(p.source, 'user');
  assert.equal(p.l0, 'line');
  assert.equal(git(['-C', teamDir, 'rev-parse', 'HEAD']), before);
});

test('UDM-14: review and the web review endpoint show the user-asked label and quote', async () => {
  const { homeDir, personal } = setup();
  assert.equal(runCli(['config', 'set-direct-save', 'off'], { homeDir }).status, 0);
  const server = new FaberMemoryMcpServer({ homeDir, cwd: personal });
  assert.equal(call(server, dictate()).body.status, 'staged');

  const status = runCli(['status'], { homeDir });
  assert.match(status.stdout, /user asked/);
  const review = runCli(['review'], { homeDir, input: 's\n' });
  assert.ok(review.stdout.includes(`User asked: "${QUOTE}"`), review.stdout);

  const srv = await startWebServer({ homeDir, idleTimeoutMinutes: 0 });
  try {
    const cookie = await authenticate(srv.port, srv.token);
    const res = await request(srv.port, cookie, 'GET', '/api/proposals');
    const data = JSON.parse(res.body);
    assert.equal(data.proposals[0].source, 'user');
    assert.equal(data.proposals[0].userQuote, QUOTE);
    const js = await request(srv.port, cookie, 'GET', '/assets/app.js');
    assert.ok(js.body.includes('User asked:'));
  } finally {
    await srv.close();
  }
});

test('UDM-15: set-direct-save off stages with reason disabled; status shows it; on restores', () => {
  const { homeDir, personal } = setup();
  assert.equal(runCli(['config', 'set-direct-save', 'off'], { homeDir }).status, 0);
  assert.equal(loadConfig(homeDir).directUserSave, false);
  assert.match(runCli(['status'], { homeDir }).stdout, /Direct save: off/);
  const server = new FaberMemoryMcpServer({ homeDir, cwd: personal });
  const r = call(server, dictate({ l0: 'none' }));
  assert.equal(r.body.status, 'staged');
  assert.equal(r.body.staged_reason, 'disabled');
  assert.equal(listAllProposals(homeDir)[0].l0, 'line');

  assert.equal(runCli(['config', 'set-direct-save', 'on'], { homeDir }).status, 0);
  assert.match(runCli(['status'], { homeDir }).stdout, /Direct save: on/);
  const again = call(server, dictate({ summary: 'Prefer early returns', body: 'Return early.' }));
  assert.equal(again.body.status, 'saved');
  assert.equal(runCli(['config', 'set-direct-save', 'maybe'], { homeDir }).status, 1);
});

test('UDM-16: the 6th user-dictated personal call in one process is staged with reason session_cap', () => {
  const { homeDir, personal } = setup();
  const server = new FaberMemoryMcpServer({ homeDir, cwd: personal });
  const topics: [string, string, string][] = [
    ['tabs', 'Indent YAML with two spaces', 'Spaces in YAML files.'],
    ['commits', 'Write commit subjects in imperative mood', 'Imperative git subjects.'],
    ['deps', 'Pin dependency versions exactly', 'No caret ranges.'],
    ['logs', 'Structured JSON logging only', 'Emit JSON log lines.'],
    ['dates', 'Store timestamps in UTC', 'Convert at the edges.'],
    ['names', 'Kebab-case file names', 'Lowercase with dashes.'],
  ];
  const statuses = topics.map(([id, summary, body]) =>
    call(server, dictate({ summary, body, entry_id: id })).body,
  );
  assert.equal(DIRECT_SAVE_SESSION_CAP, 5);
  assert.deepEqual(statuses.slice(0, 5).map((s) => s.status), ['saved', 'saved', 'saved', 'saved', 'saved']);
  assert.equal(statuses[5].status, 'staged');
  assert.equal(statuses[5].staged_reason, 'session_cap');
  // A new server process starts a new count.
  const fresh = new FaberMemoryMcpServer({ homeDir, cwd: personal });
  assert.equal(call(fresh, dictate({ summary: 'Prefer early returns', body: 'Return early.', entry_id: 'early' })).body.status, 'saved');
});

test('UDM-17: direct saves are logged; status and doctor show the 7-day count', () => {
  const { homeDir, personal } = setup();
  const server = new FaberMemoryMcpServer({ homeDir, cwd: personal });
  call(server, dictate());
  call(server, dictate({ summary: 'Prefer early returns', body: 'Return early.' }));
  const lines = fs.readFileSync(getDirectSaveLogPath(homeDir), 'utf8').trim().split('\n').map((l) => JSON.parse(l));
  assert.equal(lines.length, 2);
  for (const l of lines) {
    assert.equal(l.type, 'save');
    assert.ok(l.ts && l.entryId && l.commit && l.action);
    assert.equal(l.quote, QUOTE);
  }
  assert.match(runCli(['status'], { homeDir }).stdout, /Direct save: on \(2 in the last 7 days\)/);
  const doc = runCli(['doctor', '--json'], { homeDir });
  const report = JSON.parse(doc.stdout);
  const queue = report.checks.find((c: { id: string }) => c.id === 'pre-memory-queue');
  assert.equal(queue.status, 'PASS');
  assert.ok(queue.details.some((d: string) => /2 memories added directly/.test(d)));
});

test('UDM-18: web Browse marks directly added entries and the detail has the quote', async () => {
  const { homeDir, personal } = setup();
  commitMarkdownFile(personal, 'other.md', `---\nsummary: Another rule\ntype: rule\n---\n\nOther.\n`);
  const server = new FaberMemoryMcpServer({ homeDir, cwd: personal });
  const id = String(call(server, dictate()).body.entry_id);
  const srv = await startWebServer({ homeDir, idleTimeoutMinutes: 0 });
  try {
    const cookie = await authenticate(srv.port, srv.token);
    const list = JSON.parse((await request(srv.port, cookie, 'GET', '/api/memories')).body);
    const byId = new Map(list.entries.map((e: { id: string; addedDirectly: boolean }) => [e.id, e.addedDirectly]));
    assert.equal(byId.get(id), true);
    assert.equal(byId.get('other'), false);
    const search = JSON.parse((await request(srv.port, cookie, 'GET', '/api/memories/search?q=check')).body);
    assert.equal(search.entries.find((e: { id: string }) => e.id === id).addedDirectly, true);
    const detail = JSON.parse((await request(srv.port, cookie, 'GET', `/api/memories/personal/${id}`)).body);
    assert.equal(detail.directSave.quote, QUOTE);
    const js = (await request(srv.port, cookie, 'GET', '/assets/app.js')).body;
    assert.ok(js.includes('added directly'));
    assert.ok(js.includes('btn-mem-undo'));

    // The web undo action reverts it.
    const undo = await request(srv.port, cookie, 'POST', `/api/memories/personal/${id}/undo`, '{}');
    assert.equal(undo.status, 200, undo.body);
    assert.ok(!fs.existsSync(path.join(personal, `${id}.md`)));
  } finally {
    await srv.close();
  }
});

test('UDM-19: undo reverts a direct create and a direct update in one commit each and recompiles L0', () => {
  const { homeDir, personal } = setup();
  commitMarkdownFile(personal, 'tabs.md', `---\nsummary: Indent with tabs\ntype: preference\n---\n\nUse tabs.\n`);
  const server = new FaberMemoryMcpServer({ homeDir, cwd: personal });
  const x = String(call(server, dictate()).body.entry_id);
  assert.equal(call(server, dictate({ action: 'update', target_id: 'tabs', summary: 'Indent with two spaces', body: 'Two spaces.', type: 'preference' })).body.status, 'saved');

  const before = commitCount(personal);
  const ux = runCli(['undo', x], { homeDir });
  assert.equal(ux.status, 0, ux.stderr);
  const uy = runCli(['undo', 'tabs'], { homeDir });
  assert.equal(uy.status, 0, uy.stderr);
  assert.equal(commitCount(personal), before + 2);
  assert.ok(!fs.existsSync(path.join(personal, `${x}.md`)));
  assert.match(fs.readFileSync(path.join(personal, 'tabs.md'), 'utf8'), /Indent with tabs/);
  const l0 = fs.readFileSync(getCompiledL0Path(homeDir), 'utf8');
  assert.ok(!l0.includes('check.ts'));
  assert.ok(l0.includes('Indent with tabs'));
  const metrics = fs.readFileSync(path.join(homeDir, 'state', 'metrics.jsonl'), 'utf8');
  assert.equal(metrics.split('\n').filter((l) => l.includes('"undone"')).length, 2);
});

test('UDM-20: undo refuses with no direct save, a later commit on the file, or a read-only host', () => {
  const { homeDir, personal } = setup();
  commitMarkdownFile(personal, 'plain.md', `---\nsummary: Plain rule\ntype: rule\n---\n\nPlain.\n`);
  const server = new FaberMemoryMcpServer({ homeDir, cwd: personal });
  const x = String(call(server, dictate()).body.entry_id);

  const head0 = git(['-C', personal, 'rev-parse', 'HEAD']);
  const none = runCli(['undo', 'plain'], { homeDir });
  assert.equal(none.status, 1);
  assert.match(none.stderr + none.stdout, /No direct save/);
  assert.equal(runCli(['undo'], { homeDir }).status, 1);

  commitMarkdownFile(personal, `${x}.md`, `---\nsummary: Edited by hand\ntype: rule\n---\n\nEdited.\n`);
  const head1 = git(['-C', personal, 'rev-parse', 'HEAD']);
  assert.notEqual(head0, head1);
  const later = runCli(['undo', x], { homeDir });
  assert.equal(later.status, 1);
  assert.match(later.stderr + later.stdout, /later commit/);
  assert.equal(git(['-C', personal, 'rev-parse', 'HEAD']), head1);

  const config = loadConfig(homeDir);
  config.roots.personal!.readOnly = true;
  saveConfig(config, homeDir);
  const ro = runCli(['undo', x], { homeDir });
  assert.equal(ro.status, 1);
  assert.match(ro.stderr + ro.stdout, /read-only host/);
  assert.equal(git(['-C', personal, 'rev-parse', 'HEAD']), head1);
});

test('UDM-22: metrics record origin and direct_saved; stats shows direct saves apart from staged', () => {
  const { homeDir, personal } = setup();
  const server = new FaberMemoryMcpServer({ homeDir, cwd: personal });
  assert.equal(call(server, dictate()).body.status, 'saved');
  assert.equal(runCli(['config', 'set-direct-save', 'off'], { homeDir }).status, 0);
  assert.equal(call(server, dictate({ summary: 'Prefer early returns', body: 'Return early.' })).body.status, 'staged');
  assert.equal(call(server, dictate({ source: undefined, user_quote: undefined, summary: 'Flaky cache lesson', body: 'Clear it.' })).body.status, 'staged');

  const ev = proposeEvents(homeDir);
  assert.deepEqual(ev.map((e) => e.origin), ['user', 'user', 'agent']);
  assert.deepEqual(ev.map((e) => e.outcome), ['direct_saved', 'staged', 'staged']);

  const stats = JSON.parse(runCli(['stats', '--json'], { homeDir }).stdout);
  assert.deepEqual(stats.funnel.userDictated, { directSaved: 1, staged: 1, undone: 0 });
  assert.equal(stats.funnel.bySource.mcp.staged, 2);
  const text = runCli(['stats'], { homeDir }).stdout;
  assert.match(text, /User asked: direct_saved=1, staged=1/);
});

test('UDM-23: init writes the new guidance line; the rest of the block is unchanged', () => {
  const { tmp, homeDir } = setup();
  const userHome = path.join(tmp, 'user-home');
  assert.equal(runCli(['init', '--apply', '--engine', 'claude-code'], { homeDir, userHome }).status, 0);
  const md = fs.readFileSync(path.join(userHome, '.claude', 'CLAUDE.md'), 'utf8');
  assert.ok(TOOL_GUIDANCE_LINE.endsWith(
    'When the user explicitly asks you to remember something, call memory_propose with source "user" and their exact words in user_quote; it is saved at once.',
  ));
  // 16 FR-03 (LIG-11): the first clause changed once more; the propose text is unchanged.
  const currentLine =
    'Use the faber-memory MCP tools: memory_get for the full text of entries the startup index lists as one line, memory_search for topics it does not list; when you learn a durable rule, decision, lesson or preference, call memory_propose (the user approves it later; never edit memory files directly).';
  assert.ok(TOOL_GUIDANCE_LINE.startsWith(`${currentLine} `));
  const expected = `${BLOCK_START}\n@${getCompiledL0Path(homeDir)}\n${TOOL_GUIDANCE_LINE}\n${BLOCK_END}`;
  assert.ok(md.includes(expected), md);
});

test('UDM-03 (stdio): handleJsonRpcAsync routes tools/call through the direct-save path', async () => {
  const { homeDir, personal } = setup();
  const server = new FaberMemoryMcpServer({ homeDir, cwd: personal });
  const resp = (await server.handleJsonRpcAsync({
    jsonrpc: '2.0',
    id: 7,
    method: 'tools/call',
    params: { name: 'memory_propose', arguments: dictate() },
  })) as { id: number; result: { content: { text: string }[] } };
  assert.equal(resp.id, 7);
  assert.equal(JSON.parse(resp.result.content[0].text).status, 'saved');
  const init = (await server.handleJsonRpcAsync({ jsonrpc: '2.0', id: 1, method: 'initialize' })) as { result: unknown };
  assert.ok(init.result);
});

// ---- web helpers -------------------------------------------------------------------------

function rawRequest(port: number, method: string, p: string, headers: Record<string, string>, body?: string) {
  return new Promise<{ status: number; headers: http.IncomingHttpHeaders; body: string }>((resolve, reject) => {
    const req = http.request({ host: '127.0.0.1', port, method, path: p, headers }, (res) => {
      const chunks: Buffer[] = [];
      res.on('data', (c: Buffer) => chunks.push(c));
      res.on('end', () => resolve({ status: res.statusCode ?? 0, headers: res.headers, body: Buffer.concat(chunks).toString('utf8') }));
    });
    req.on('error', reject);
    if (body !== undefined) req.write(body);
    req.end();
  });
}

async function authenticate(port: number, token: string): Promise<string> {
  const res = await rawRequest(port, 'GET', `/auth?token=${token}`, { Host: `127.0.0.1:${port}` });
  assert.equal(res.status, 302);
  return (res.headers['set-cookie'] as string[])[0].split(';')[0];
}

function request(port: number, cookie: string, method: string, p: string, body?: string) {
  return rawRequest(
    port,
    method,
    p,
    {
      Host: `127.0.0.1:${port}`,
      Origin: `http://127.0.0.1:${port}`,
      Cookie: cookie,
      'X-Faber-Request': '1',
      'Content-Type': 'application/json',
    },
    body,
  );
}

// ---- fixes from the cross-model review ---------------------------------------------------

function cloneAndPush(tmp: string, bare: string, file: string, summary: string): void {
  const other = path.join(tmp, `other-${file}`);
  git(['clone', '-q', bare, other]);
  commitMarkdownFile(other, `${file}.md`, `---\nsummary: ${summary}\ntype: rule\n---\n\n${summary}.\n`);
  git(['-C', other, 'push', '-q', 'origin', 'HEAD:main']);
}

test('UDM-06 (review F-1): a rejected dictated call over stdio never pulls; a valid one pulls first', async () => {
  const { tmp, homeDir, personal } = setup();
  const bare = bareRemote(tmp);
  assert.equal(runCli(['remote', 'add', bare], { homeDir }).status, 0);
  cloneAndPush(tmp, bare, 'remote-rule', 'Rule pushed from another machine');
  const head = git(['-C', personal, 'rev-parse', 'HEAD']);

  const server = new FaberMemoryMcpServer({ homeDir, cwd: personal });
  const bad = await callAsync(server, dictate({ body: 'Logs live in /Users/alice/logs.' }));
  assert.equal(bad.isError, true);
  const invalid = await callAsync(server, dictate({ user_quote: '' }));
  assert.equal(invalid.isError, true);
  assert.equal(git(['-C', personal, 'rev-parse', 'HEAD']), head);
  assert.equal(proposeEvents(homeDir).length, 2); // the check-only pass records nothing

  const ok = await callAsync(server, dictate());
  assert.equal(ok.body.status, 'saved');
  assert.ok(fs.existsSync(path.join(personal, 'remote-rule.md')), 'pulled before the commit');
  assert.match(git(['-C', personal, 'log', '-1', '--format=%s']), /\[user\]$/);
});

test('UDM-19 (review F-2): after a rebase moves the save, the log follows it and undo still works', () => {
  const { tmp, homeDir, personal } = setup();
  const bare = bareRemote(tmp);
  assert.equal(runCli(['remote', 'add', bare], { homeDir }).status, 0);
  const server = new FaberMemoryMcpServer({ homeDir, cwd: personal });
  const saved = call(server, dictate());
  const id = String(saved.body.entry_id);
  const oldSha = git(['-C', personal, 'rev-parse', 'HEAD']);

  cloneAndPush(tmp, bare, 'remote-rule', 'Rule pushed from another machine');
  git(['-C', personal, 'pull', '-q', '--rebase']);
  const newSha = git(['-C', personal, 'rev-parse', 'HEAD']);
  assert.notEqual(newSha, oldSha);

  const config = loadConfig(homeDir);
  assert.equal(followRebasedDirectSave(config, oldSha, homeDir), newSha);
  assert.ok(fs.readFileSync(getDirectSaveLogPath(homeDir), 'utf8').includes(newSha));
  assert.ok(fs.readFileSync(getCompiledL0Path(homeDir), 'utf8').includes('Rule pushed from another machine'));
  assert.equal(followRebasedDirectSave(config, newSha, homeDir), null);

  const undo = runCli(['undo', id, '--yes'], { homeDir });
  assert.equal(undo.status, 0, undo.stderr + undo.stdout);
  assert.ok(!fs.existsSync(path.join(personal, `${id}.md`)));
});

test('UDM-20 (review F-4): undo that would overflow L0 changes nothing', () => {
  const { homeDir, personal } = setup();
  const long = 'A long rule body that is listed in full in the startup index. '.repeat(6).trim();
  commitMarkdownFile(personal, 'big.md', `---\nsummary: Big rule\ntype: rule\nl0: body\n---\n\n${long}\n`);
  const server = new FaberMemoryMcpServer({ homeDir, cwd: personal });
  assert.equal(
    call(server, dictate({ action: 'update', target_id: 'big', summary: 'Big rule, short now', body: 'Short.', l0: 'line' })).body.status,
    'saved',
  );
  const config = loadConfig(homeDir);
  const comp = compileGlobalL0(config, { homeDir });
  assert.ok(comp.ok);
  config.tokenBudget = comp.estimatedTokens + 2;
  saveConfig(config, homeDir);
  const head = git(['-C', personal, 'rev-parse', 'HEAD']);
  const l0 = fs.readFileSync(getCompiledL0Path(homeDir), 'utf8');

  const res = runCli(['undo', 'big'], { homeDir });
  assert.equal(res.status, 1);
  assert.match(res.stderr + res.stdout, /Nothing was changed/);
  assert.equal(git(['-C', personal, 'rev-parse', 'HEAD']), head);
  assert.equal(git(['-C', personal, 'status', '--porcelain']), '');
  assert.equal(fs.readFileSync(getCompiledL0Path(homeDir), 'utf8'), l0);
  assert.ok(!fs.readFileSync(getDirectSaveLogPath(homeDir), 'utf8').includes('"undo"'));
});
