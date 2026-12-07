import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as path from 'node:path';
import test from 'node:test';
import {
  BLOCK_END,
  BLOCK_START,
  FaberMemoryMcpServer,
  getCompiledL0Path,
  listAllProposals,
  MCP_TOOLS,
  PROJECT_INDEX_LINE,
  serializeEntryMarkdown,
} from '../src/index.js';
import { createBareRemoteWithMain, disableL0Expand, git, makeTempDir, runCli } from './helpers.js';

// Feature 09: search and lookup efficiency (SLE-01..SLE-43).

interface EntrySpec {
  id: string;
  summary: string;
  body?: string;
  tags?: string[];
  aliases?: string[];
  l0?: 'none' | 'line' | 'body';
  type?: 'rule' | 'decision' | 'lesson' | 'preference' | 'reference';
}

function entryMarkdown(e: EntrySpec): string {
  return serializeEntryMarkdown(
    {
      summary: e.summary,
      type: e.type ?? 'reference',
      tags: e.tags ?? [],
      aliases: e.aliases,
      l0: e.l0 ?? 'none',
    },
    e.body ?? `Details about ${e.summary}.`,
  );
}

function writeEntries(repo: string, entries: EntrySpec[], message = 'entries'): void {
  for (const e of entries) {
    const file = path.join(repo, `${e.id}.md`);
    if (e.aliases && e.aliases.length > 5) {
      // Hand-written over-limit list (SLE-38): serializeEntryMarkdown would write it too.
      fs.writeFileSync(
        file,
        `---\nsummary: ${e.summary}\ntype: rule\naliases:\n${e.aliases.map((a) => `  - "${a}"`).join('\n')}\n---\n\n${e.body ?? 'x'}\n`,
      );
    } else {
      fs.writeFileSync(file, entryMarkdown(e));
    }
  }
  git(['-C', repo, 'add', '-A']);
  git(['-C', repo, 'commit', '-q', '-m', message]);
}

function setup(entries: EntrySpec[] = []): { tmp: string; homeDir: string; personal: string; userHome: string } {
  const tmp = makeTempDir('faber-sle-');
  const homeDir = path.join(tmp, 'home');
  const personal = path.join(tmp, 'personal');
  const userHome = path.join(tmp, 'user');
  fs.mkdirSync(userHome, { recursive: true });
  assert.equal(runCli(['setup', personal], { homeDir, userHome }).status, 0);
  disableL0Expand(homeDir);
  git(['-C', personal, 'config', 'user.name', 'Test User']);
  git(['-C', personal, 'config', 'user.email', 'test@example.com']);
  if (entries.length > 0) writeEntries(personal, entries);
  return { tmp, homeDir, personal, userHome };
}

function server(homeDir: string, tmp: string): FaberMemoryMcpServer {
  return new FaberMemoryMcpServer({ homeDir, cwd: tmp });
}

interface SearchAnswer {
  results: { id: string; body?: string; pending?: boolean }[];
  total_matches: number;
}

function search(s: FaberMemoryMcpServer, args: Record<string, unknown>): SearchAnswer {
  const res = s.handleToolCall('memory_search', args);
  assert.ok(!res.isError, res.content[0].text);
  return JSON.parse(res.content[0].text) as SearchAnswer;
}

function searchError(s: FaberMemoryMcpServer, args: Record<string, unknown>): string {
  const res = s.handleToolCall('memory_search', args);
  assert.ok(res.isError);
  return res.content[0].text;
}

function propose(s: FaberMemoryMcpServer, args: Record<string, unknown>) {
  const res = s.handleToolCall('memory_propose', {
    action: 'create',
    space: 'personal',
    type: 'reference',
    ...args,
  });
  return { isError: Boolean(res.isError), body: JSON.parse(res.content[0].text) as Record<string, unknown> };
}

function bytes(n: number): string {
  return 'a'.repeat(n);
}

// ---------- Group A: aliases ----------

test('SLE-01: a proposal with aliases is stored with them after approval', () => {
  const { tmp, homeDir } = setup();
  const s = server(homeDir, tmp);
  const aliases = ['requests taking too long', 'slow billing calls', 'billing hangs'];
  const res = propose(s, { summary: 'Billing API timeout is 30 seconds', body: 'Set the billing client timeout to 30 seconds.', aliases });
  assert.ok(!res.isError, JSON.stringify(res.body));
  assert.equal(runCli(['approve', String(res.body.proposal_id)], { homeDir }).status, 0);
  const got = JSON.parse(server(homeDir, tmp).handleToolCall('memory_get', { ids: [String(res.body.entry_id)] }).content[0].text);
  assert.deepEqual(got.entries[0].aliases, aliases);
});

test('SLE-02: more than 5 aliases is rejected', () => {
  const { tmp, homeDir } = setup();
  const res = propose(server(homeDir, tmp), { summary: 'Six aliases', body: 'b', aliases: ['a1', 'a2', 'a3', 'a4', 'a5', 'a6'] });
  assert.ok(res.isError);
  assert.match(String(res.body.error), /at most 5/);
  assert.equal(listAllProposals(homeDir).length, 0);
});

test('SLE-03: an alias over 60 characters is rejected', () => {
  const { tmp, homeDir } = setup();
  const res = propose(server(homeDir, tmp), { summary: 'Long alias', body: 'b', aliases: ['x'.repeat(61)] });
  assert.ok(res.isError);
  assert.match(String(res.body.error), /at most 60 are allowed/);
  assert.equal(listAllProposals(homeDir).length, 0);
});

test('SLE-04: an alias with a secret fails hygiene at compile', () => {
  const { homeDir } = setup([
    { id: 'leaky', summary: 'Leaky entry', aliases: ['key AKIAABCDEFGHIJKLMNOP'] },
  ]);
  const res = runCli(['compile'], { homeDir });
  assert.notEqual(res.status, 0);
  assert.match(res.stderr + res.stdout, /leaky\.md/);
});

test('SLE-05 + SLE-05b: a store without aliases compiles, and an entry is found by its identifier', () => {
  const { tmp, homeDir } = setup([
    { id: 'deploy-window', summary: 'Deploys happen on Tuesdays' },
    { id: 'code-review', summary: 'Two reviewers on every change' },
  ]);
  assert.equal(runCli(['compile'], { homeDir }).status, 0);
  assert.equal(search(server(homeDir, tmp), { query: 'code-review' }).results[0].id, 'code-review');
});

test('SLE-38: an over-limit alias list in a committed entry fails compile', () => {
  const { homeDir } = setup([
    { id: 'too-many', summary: 'Too many aliases', aliases: ['a1', 'a2', 'a3', 'a4', 'a5', 'a6'] },
  ]);
  const res = runCli(['compile'], { homeDir });
  assert.notEqual(res.status, 0);
  assert.match(res.stderr + res.stdout, /too-many\.md/);
  assert.match(res.stderr + res.stdout, /at most 5/);
});

// ---------- Group B: ranking and word forms ----------

test('SLE-06: a paraphrase matching an alias ranks the entry first among same-system entries', () => {
  const others: EntrySpec[] = Array.from({ length: 14 }, (_, i) => ({
    id: `billing-rule-${String(i).padStart(2, '0')}`,
    summary: `Billing rule number ${i} for invoices`,
    tags: ['billing'],
    body: `Billing requests for invoices follow rule ${i}; keep the long audit trail.`,
  }));
  const { tmp, homeDir } = setup([
    ...others,
    {
      id: 'billing-timeout',
      summary: 'Billing API client timeout is 30 seconds',
      tags: ['billing'],
      aliases: ['requests taking too long', 'slow billing calls'],
      body: 'Set the billing client timeout to 30 seconds.',
    },
  ]);
  assert.equal(search(server(homeDir, tmp), { query: 'billing requests taking too long' }).results[0].id, 'billing-timeout');
});

test('SLE-07: a tag match outranks a body-only match', () => {
  const { tmp, homeDir } = setup([
    { id: 'entry-x', summary: 'Payment handling note', tags: ['refund'], body: 'Customers get money back within five days.' },
    { id: 'entry-y', summary: 'Payment handling memo', tags: ['other'], body: 'Customers get a refund within five days.' },
  ]);
  const ids = search(server(homeDir, tmp), { query: 'refund' }).results.map((r) => r.id);
  assert.deepEqual(ids, ['entry-x', 'entry-y']);
});

test('SLE-08: adding aliases does not lower an entry score for a summary-word query', () => {
  const { tmp, homeDir, personal } = setup([
    { id: 'a-ledger', summary: 'The ledger closes monthly', body: 'Close it on the first day.' },
    { id: 'b-ledger', summary: 'The ledger is append only', body: 'Never edit past rows now.' },
  ]);
  assert.equal(search(server(homeDir, tmp), { query: 'ledger' }).results[0].id, 'a-ledger');
  writeEntries(personal, [
    {
      id: 'a-ledger',
      summary: 'The ledger closes monthly',
      body: 'Close it on the first day.',
      aliases: ['month end close', 'books closing', 'period end', 'accounting cutoff', 'closing day'],
    },
  ]);
  assert.equal(search(server(homeDir, tmp), { query: 'ledger' }).results[0].id, 'a-ledger');
});

test('SLE-09: a plural query finds a singular-only entry', () => {
  const { tmp, homeDir } = setup([{ id: 'net-policy', summary: 'Network policy', body: 'Use one retry with backoff.' }]);
  assert.ok(search(server(homeDir, tmp), { query: 'retries' }).results.some((r) => r.id === 'net-policy'));
});

test('SLE-09b: a past-tense query finds an entry written in the present', () => {
  const { tmp, homeDir } = setup([{ id: 'release-note', summary: 'Release steps', body: 'We deploy from main only.' }]);
  assert.ok(search(server(homeDir, tmp), { query: 'deployed' }).results.some((r) => r.id === 'release-note'));
});

test('SLE-10: a filler-only query lists entries like an empty query', () => {
  const entries = Array.from({ length: 12 }, (_, i) => ({ id: `e-${String(i).padStart(2, '0')}`, summary: `Entry ${i}`, body: 'Short.' }));
  const { tmp, homeDir } = setup(entries);
  const ans = search(server(homeDir, tmp), { query: 'the and of' });
  assert.equal(ans.results.length, 12);
  assert.ok(ans.results.every((r) => r.body === undefined));
});

test('SLE-11: same query, same committed store, same order', () => {
  const entries: EntrySpec[] = Array.from({ length: 10 }, (_, i) => ({
    id: `cache-${i}`,
    summary: `Cache rule ${i % 3}`,
    tags: ['cache'],
    body: `Cache entries expire after ${i % 2 ? 'one' : 'two'} hours.`,
  }));
  const a = setup(entries);
  const b = setup(entries);
  const q = { query: 'cache expire hours' };
  assert.deepEqual(
    search(server(a.homeDir, a.tmp), q).results.map((r) => r.id),
    search(server(b.homeDir, b.tmp), q).results.map((r) => r.id),
  );
});

// ---------- Group C: bounded results ----------

const thirtyBilling: EntrySpec[] = Array.from({ length: 30 }, (_, i) => ({
  id: `bill-${String(i).padStart(2, '0')}`,
  summary: `Invoice rule ${i}`,
  tags: ['billing'],
  body: `Rule ${i} for invoices.`,
}));

test('SLE-12 + SLE-12b + SLE-13: a broad query returns 8 results, total_matches counts all, limit changes the count', () => {
  const { tmp, homeDir } = setup(thirtyBilling);
  const s = server(homeDir, tmp);
  const ans = search(s, { query: 'billing' });
  assert.equal(ans.results.length, 8);
  assert.equal(ans.total_matches, 30);
  const three = search(s, { query: 'billing', limit: 3 });
  assert.equal(three.results.length, 3);
  assert.equal(three.total_matches, 30);
});

test('SLE-14 + SLE-14b + SLE-14c: limit 0, 51 and 2.5 are rejected naming the range', () => {
  const { tmp, homeDir } = setup(thirtyBilling.slice(0, 2));
  const s = server(homeDir, tmp);
  for (const limit of [0, 51, 2.5]) {
    assert.match(searchError(s, { query: 'billing', limit }), /1 to 50/);
  }
});

test('SLE-15: an empty query lists up to 50 entries', () => {
  const entries = Array.from({ length: 60 }, (_, i) => ({ id: `n-${String(i).padStart(2, '0')}`, summary: `Note ${i}` }));
  const { tmp, homeDir } = setup(entries);
  const ans = search(server(homeDir, tmp), { query: '' });
  assert.equal(ans.results.length, 50);
  assert.equal(ans.total_matches, 60);
});

test('SLE-16: the search answer is unindented JSON', () => {
  const { tmp, homeDir } = setup(thirtyBilling.slice(0, 3));
  const text = server(homeDir, tmp).handleToolCall('memory_search', { query: 'billing' }).content[0].text;
  assert.ok(!text.includes('\n'));
  JSON.parse(text);
});

// ---------- Group D: inlined bodies ----------

test('SLE-17 + SLE-18: a short top body is inlined; one over 250 estimated tokens is not', () => {
  const { tmp, homeDir } = setup([
    { id: 'short-one', summary: 'Kiwi rule', tags: ['kiwi'], body: bytes(480) },
    { id: 'long-one', summary: 'Mango rule', tags: ['mango'], body: bytes(1004) },
  ]);
  const s = server(homeDir, tmp);
  assert.equal(search(s, { query: 'kiwi' }).results[0].body, bytes(480));
  const long = search(s, { query: 'mango' }).results[0];
  assert.equal(long.id, 'long-one');
  assert.equal(long.body, undefined);
});

test('SLE-41 + SLE-42: a body of exactly 1,000 bytes is inlined; 1,001 bytes is not', () => {
  const { tmp, homeDir } = setup([
    { id: 'at-cap', summary: 'Papaya rule', tags: ['papaya'], body: bytes(1000) },
    { id: 'over-cap', summary: 'Lychee rule', tags: ['lychee'], body: bytes(1001) },
  ]);
  const s = server(homeDir, tmp);
  assert.equal(search(s, { query: 'papaya' }).results[0].body?.length, 1000);
  assert.equal(search(s, { query: 'lychee' }).results[0].body, undefined);
});

test('SLE-19: a near-tie second result gets its short body', () => {
  const { tmp, homeDir } = setup([
    { id: 'twin-a', summary: 'Quokka handling guide', tags: ['animals'], body: 'Feed them twice a day.' },
    { id: 'twin-b', summary: 'Quokka handling guide', tags: ['animals'], body: 'Feed them twice a day.' },
  ]);
  const ans = search(server(homeDir, tmp), { query: 'quokka' });
  assert.equal(ans.results.length, 2);
  assert.ok(ans.results.every((r) => r.body === 'Feed them twice a day.'));
});

test('SLE-20: a weak second result gets no body', () => {
  const { tmp, homeDir } = setup([
    { id: 'walrus', summary: 'Walrus feeding', tags: ['walrus'], body: 'Fish only.' },
    {
      id: 'zoo-diary',
      summary: 'Zoo diary',
      body: 'A long diary of the day at the zoo with many animals, keepers and visitors, where a walrus was seen once near the pool.',
    },
  ]);
  const ans = search(server(homeDir, tmp), { query: 'walrus' });
  assert.equal(ans.results[0].id, 'walrus');
  assert.equal(ans.results[0].body, 'Fish only.');
  assert.equal(ans.results[1].id, 'zoo-diary');
  assert.equal(ans.results[1].body, undefined);
});

test('SLE-21: an empty-query listing has no bodies', () => {
  const { tmp, homeDir } = setup([{ id: 'one', summary: 'One' }, { id: 'two', summary: 'Two' }]);
  assert.ok(search(server(homeDir, tmp), { query: '' }).results.every((r) => r.body === undefined));
});

test('SLE-21b + SLE-40: a pending proposal carries no body and does not take a body slot', () => {
  const { tmp, homeDir } = setup([
    { id: 'gecko-a', summary: 'Gecko terrarium', body: 'Keep it warm.' },
    { id: 'gecko-b', summary: 'Gecko terrarium', body: 'Keep it warm.' },
  ]);
  const s = server(homeDir, tmp);
  const res = propose(s, {
    summary: 'Gecko gecko lighting schedule',
    entry_id: 'gecko-lighting',
    tags: ['gecko'],
    aliases: ['gecko lamp'],
    body: 'Twelve hours of light.',
    force_new: true,
    reason: 'different topic',
  });
  assert.ok(!res.isError, JSON.stringify(res.body));
  const ans = search(s, { query: 'gecko', include_pending: true });
  assert.ok(ans.results[0].pending, JSON.stringify(ans));
  assert.equal(ans.results[0].body, undefined);
  assert.equal(ans.results[1].body, 'Keep it warm.');
  assert.equal(ans.results[2].body, 'Keep it warm.');
});

// ---------- Group E: inlined startup index ----------

function codexFile(userHome: string): string {
  return path.join(userHome, '.codex', 'AGENTS.md');
}
function geminiFile(userHome: string): string {
  return path.join(userHome, '.gemini', 'GEMINI.md');
}
function blockOf(file: string): string {
  const text = fs.readFileSync(file, 'utf8');
  return text.slice(text.indexOf(BLOCK_START), text.indexOf(BLOCK_END) + BLOCK_END.length);
}
function compiled(homeDir: string): string {
  return fs.readFileSync(getCompiledL0Path(homeDir), 'utf8').trimEnd();
}
function initCodex(f: { homeDir: string; userHome: string }, engines = 'codex'): void {
  const res = runCli(['init', '--engine', engines], { homeDir: f.homeDir, userHome: f.userHome });
  assert.equal(res.status, 0, res.stderr + res.stdout);
}
const listed: EntrySpec = { id: 'always-test', summary: 'Run tests before a merge', type: 'rule', l0: 'line' };

// 14 FR-01 (FRT-01) amends SLE-43: without folders that have enabled spaces the Codex block has no project-index line.
test('SLE-22 + SLE-43: init writes the compiled index into the Codex block, without a project-index line when no folder has enabled spaces', () => {
  const f = setup([listed]);
  initCodex(f);
  const block = blockOf(codexFile(f.userHome));
  assert.ok(block.includes(compiled(f.homeDir)));
  assert.ok(block.includes('`always-test`'));
  assert.ok(!block.includes('At session start, read'));
  assert.ok(!block.includes('index:project'));
  assert.ok(PROJECT_INDEX_LINE.includes('index:project'));
});

test('SLE-22b: Antigravity and Codex get the inlined block; Claude Code keeps its import', () => {
  const f = setup([listed]);
  initCodex(f, 'claude-code,antigravity,codex');
  for (const file of [codexFile(f.userHome), geminiFile(f.userHome)]) {
    const block = blockOf(file);
    assert.ok(block.includes(compiled(f.homeDir)), file);
    assert.ok(!block.includes('read '), file);
  }
  assert.ok(!blockOf(geminiFile(f.userHome)).includes(PROJECT_INDEX_LINE));
  const claude = blockOf(path.join(f.userHome, '.claude', 'CLAUDE.md'));
  assert.ok(claude.includes(`@${getCompiledL0Path(f.homeDir)}`));
  assert.ok(!claude.includes('# Memory (L0)'));
});

test('SLE-23 + SLE-24: compile updates the block when the index changes and leaves it untouched otherwise', () => {
  const f = setup([listed]);
  initCodex(f);
  writeEntries(f.personal, [{ id: 'new-rule', summary: 'Use UTC timestamps', type: 'rule', l0: 'line' }]);
  assert.equal(runCli(['compile'], { homeDir: f.homeDir, userHome: f.userHome }).status, 0);
  assert.ok(blockOf(codexFile(f.userHome)).includes('`new-rule`'));
  const before = fs.statSync(codexFile(f.userHome)).mtimeMs;
  const bytesBefore = fs.readFileSync(codexFile(f.userHome));
  assert.equal(runCli(['compile'], { homeDir: f.homeDir, userHome: f.userHome }).status, 0);
  assert.equal(fs.statSync(codexFile(f.userHome)).mtimeMs, before);
  assert.ok(fs.readFileSync(codexFile(f.userHome)).equals(bytesBefore));
});

function makeStale(file: string, inner: string): void {
  const text = fs.readFileSync(file, 'utf8');
  const start = text.indexOf(BLOCK_START);
  const end = text.indexOf(BLOCK_END) + BLOCK_END.length;
  fs.writeFileSync(file, text.slice(0, start) + `${BLOCK_START}\n${inner}\n${BLOCK_END}` + text.slice(end));
}

test('SLE-24b: compile repairs a stale block when the index file is unchanged', () => {
  const f = setup([listed]);
  initCodex(f);
  makeStale(codexFile(f.userHome), '# Memory (L0)\n- `old-entry` (rule): old');
  assert.equal(runCli(['compile'], { homeDir: f.homeDir, userHome: f.userHome }).status, 0);
  assert.ok(blockOf(codexFile(f.userHome)).includes(compiled(f.homeDir)));
  assert.ok(!blockOf(codexFile(f.userHome)).includes('old-entry'));
});

test('SLE-24c: compile replaces an older read-instruction block with the index', () => {
  const f = setup([listed]);
  initCodex(f);
  makeStale(codexFile(f.userHome), `At session start, read ${getCompiledL0Path(f.homeDir)} (global L0 memory).`);
  assert.equal(runCli(['compile'], { homeDir: f.homeDir, userHome: f.userHome }).status, 0);
  const block = blockOf(codexFile(f.userHome));
  assert.ok(block.includes(compiled(f.homeDir)));
  assert.ok(!block.includes('At session start, read'));
});

test('SLE-24d: compile --check never writes the instruction file', () => {
  const f = setup([listed]);
  initCodex(f);
  makeStale(codexFile(f.userHome), 'stale');
  const before = fs.readFileSync(codexFile(f.userHome));
  assert.equal(runCli(['compile', '--check'], { homeDir: f.homeDir, userHome: f.userHome }).status, 0);
  assert.ok(fs.readFileSync(codexFile(f.userHome)).equals(before));
});

test('SLE-25 + SLE-25b: compile neither adds a block nor creates a missing instruction file', () => {
  const f = setup([listed]);
  fs.mkdirSync(path.dirname(geminiFile(f.userHome)), { recursive: true });
  fs.writeFileSync(geminiFile(f.userHome), '# My rules\n');
  assert.equal(runCli(['compile'], { homeDir: f.homeDir, userHome: f.userHome }).status, 0);
  assert.equal(fs.readFileSync(geminiFile(f.userHome), 'utf8'), '# My rules\n');
  assert.ok(!fs.existsSync(codexFile(f.userHome)));
});

test('SLE-26: text outside the block is kept byte for byte', () => {
  const f = setup([listed]);
  initCodex(f);
  const above = '# Mine\n\n\n\nkeep   this  \n\n';
  const below = '\n\n\n# After\ntrailing text without newline';
  const text = fs.readFileSync(codexFile(f.userHome), 'utf8');
  const block = text.slice(text.indexOf(BLOCK_START), text.indexOf(BLOCK_END) + BLOCK_END.length);
  fs.writeFileSync(codexFile(f.userHome), above + block + below);
  writeEntries(f.personal, [{ id: 'new-rule', summary: 'Use UTC timestamps', type: 'rule', l0: 'line' }]);
  assert.equal(runCli(['compile'], { homeDir: f.homeDir, userHome: f.userHome }).status, 0);
  const after = fs.readFileSync(codexFile(f.userHome), 'utf8');
  assert.ok(after.startsWith(above + BLOCK_START));
  assert.ok(after.endsWith(BLOCK_END + below));
  assert.ok(after.includes('`new-rule`'));
});

test('SLE-27: a symlinked instruction file stays a symlink', () => {
  const f = setup([listed]);
  initCodex(f);
  const target = path.join(f.tmp, 'dotfiles', 'AGENTS.md');
  fs.mkdirSync(path.dirname(target), { recursive: true });
  fs.renameSync(codexFile(f.userHome), target);
  fs.symlinkSync(target, codexFile(f.userHome));
  writeEntries(f.personal, [{ id: 'new-rule', summary: 'Use UTC timestamps', type: 'rule', l0: 'line' }]);
  assert.equal(runCli(['compile'], { homeDir: f.homeDir, userHome: f.userHome }).status, 0);
  assert.ok(fs.lstatSync(codexFile(f.userHome)).isSymbolicLink());
  assert.ok(fs.readFileSync(target, 'utf8').includes('`new-rule`'));
});

test('SLE-28: an unwritable instruction file gives a stale warning, not a failure', () => {
  const f = setup([listed]);
  initCodex(f);
  fs.chmodSync(codexFile(f.userHome), 0o444);
  try {
    writeEntries(f.personal, [{ id: 'new-rule', summary: 'Use UTC timestamps', type: 'rule', l0: 'line' }]);
    const res = runCli(['compile'], { homeDir: f.homeDir, userHome: f.userHome });
    assert.equal(res.status, 0, res.stderr);
    assert.match(res.stderr, /Codex: the memory block .* is stale/);
    assert.ok(compiled(f.homeDir).includes('`new-rule`'));
    assert.ok(!fs.readFileSync(codexFile(f.userHome), 'utf8').includes('`new-rule`'));
  } finally {
    fs.chmodSync(codexFile(f.userHome), 0o644);
  }
});

test('SLE-29: a listed entry holding the start marker fails compile', () => {
  const f = setup([listed]);
  initCodex(f);
  const indexBefore = compiled(f.homeDir);
  const fileBefore = fs.readFileSync(codexFile(f.userHome));
  writeEntries(f.personal, [{ id: 'marker-entry', summary: `Bad ${BLOCK_START} summary`, type: 'rule', l0: 'line' }]);
  const res = runCli(['compile'], { homeDir: f.homeDir, userHome: f.userHome });
  assert.notEqual(res.status, 0);
  assert.match(res.stderr + res.stdout, /marker-entry/);
  assert.equal(compiled(f.homeDir), indexBefore);
  assert.ok(fs.readFileSync(codexFile(f.userHome)).equals(fileBefore));
});

test('SLE-29b: an entry marked body holding the end marker fails compile', () => {
  const f = setup([{ id: 'body-marker', summary: 'Body entry', type: 'rule', l0: 'body', body: `Text ${BLOCK_END} more` }]);
  const res = runCli(['compile'], { homeDir: f.homeDir, userHome: f.userHome });
  assert.notEqual(res.status, 0);
  assert.match(res.stderr + res.stdout, /body-marker/);
});

test('SLE-30 + SLE-31: doctor reports a stale block and the block size', () => {
  const f = setup([listed]);
  initCodex(f);
  const fresh = runCli(['doctor'], { homeDir: f.homeDir, userHome: f.userHome });
  assert.match(fresh.stdout, /Codex block: \d+ bytes \(~\d+ estimated tokens\)/);
  assert.doesNotMatch(fresh.stdout, /is stale/);
  makeStale(codexFile(f.userHome), 'old');
  const stale = runCli(['doctor'], { homeDir: f.homeDir, userHome: f.userHome });
  assert.match(stale.stdout, /Codex: the memory block .* is stale/);
  assert.match(stale.stdout, /faber-memory compile/);
});

test('SLE-31b: a large Codex global file gives no size warning', () => {
  const f = setup([listed]);
  initCodex(f);
  fs.appendFileSync(codexFile(f.userHome), `\n${'x'.repeat(35500)}\n`);
  writeEntries(f.personal, [{ id: 'new-rule', summary: 'Use UTC timestamps', type: 'rule', l0: 'line' }]);
  const res = runCli(['compile'], { homeDir: f.homeDir, userHome: f.userHome });
  assert.equal(res.status, 0, res.stderr);
  assert.ok(fs.statSync(codexFile(f.userHome)).size >= 36000);
  assert.ok(blockOf(codexFile(f.userHome)).includes(compiled(f.homeDir)));
  assert.doesNotMatch(res.stderr + res.stdout, /limit/);
});

test('SLE-31c: init with a failing compile writes no inlined block', () => {
  const f = setup([{ id: 'marker-entry', summary: `Bad ${BLOCK_START} summary`, type: 'rule', l0: 'line' }]);
  fs.mkdirSync(path.dirname(codexFile(f.userHome)), { recursive: true });
  fs.writeFileSync(codexFile(f.userHome), '# Codex rules\n');
  const res = runCli(['init', '--engine', 'codex'], { homeDir: f.homeDir, userHome: f.userHome });
  assert.notEqual(res.status, 0);
  assert.match(res.stderr + res.stdout, /marker-entry/);
  assert.equal(fs.readFileSync(codexFile(f.userHome), 'utf8'), '# Codex rules\n');
});

test('SLE-32: a direct save updates the inlined block', () => {
  const f = setup([listed]);
  initCodex(f);
  const prev = process.env.FABER_USER_HOME;
  process.env.FABER_USER_HOME = f.userHome;
  try {
    const res = server(f.homeDir, f.tmp).handleToolCall('memory_propose', {
      action: 'create',
      space: 'personal',
      type: 'rule',
      summary: 'Always write commit messages in English',
      body: 'Commit messages are in English.',
      source: 'user',
      user_quote: 'Remember: commit messages in English',
    });
    assert.ok(!res.isError, res.content[0].text);
  } finally {
    if (prev === undefined) delete process.env.FABER_USER_HOME;
    else process.env.FABER_USER_HOME = prev;
  }
  assert.ok(blockOf(codexFile(f.userHome)).includes('Always write commit messages in English'));
});

test('SLE-32b: approving a proposal updates the inlined block', () => {
  const f = setup([listed]);
  initCodex(f);
  const res = propose(server(f.homeDir, f.tmp), { summary: 'Prefer small pull requests', type: 'rule', l0: 'line', body: 'Keep PRs small.' });
  assert.ok(!res.isError);
  assert.equal(runCli(['approve', String(res.body.proposal_id)], { homeDir: f.homeDir, userHome: f.userHome }).status, 0);
  assert.ok(blockOf(codexFile(f.userHome)).includes('Prefer small pull requests'));
});

test('SLE-32c: a sync that brings a new listed entry updates the inlined block', () => {
  const tmp = makeTempDir('faber-sle-sync-');
  const homeDir = path.join(tmp, 'home');
  const userHome = path.join(tmp, 'user');
  const { bareDir, seedDir } = createBareRemoteWithMain(tmp);
  assert.equal(runCli(['setup', '--team', bareDir, '--path', path.join(tmp, 'team')], { homeDir, userHome }).status, 0);
  initCodex({ homeDir, userHome });
  fs.writeFileSync(path.join(seedDir, 'team-new.md'), entryMarkdown({ id: 'team-new', summary: 'Team uses trunk based development', type: 'rule', l0: 'line' }));
  git(['-C', seedDir, 'add', '-A']);
  git(['-C', seedDir, 'commit', '-q', '-m', 'new team rule']);
  git(['-C', seedDir, 'push', '-q', 'origin', 'main']);
  const res = runCli(['sync'], { homeDir, userHome });
  assert.equal(res.status, 0, res.stderr);
  assert.ok(blockOf(codexFile(userHome)).includes('Team uses trunk based development'));
});

test('SLE-33: Antigravity warns over its file limit', () => {
  const f = setup([listed]);
  initCodex(f, 'antigravity');
  fs.appendFileSync(geminiFile(f.userHome), `\n${'x'.repeat(25000)}\n`);
  writeEntries(f.personal, [{ id: 'new-rule', summary: 'Use UTC timestamps', type: 'rule', l0: 'line' }]);
  const res = runCli(['compile'], { homeDir: f.homeDir, userHome: f.userHome });
  assert.equal(res.status, 0, res.stderr);
  assert.match(res.stderr, /Antigravity.*24,000-byte limit/);
});

// ---------- Group F: read-tool pre-approval ----------

function codexToml(userHome: string): string {
  return path.join(userHome, '.codex', 'config.toml');
}

test('SLE-34: a new Codex connection pre-approves the two read tools only', () => {
  const f = setup();
  fs.mkdirSync(path.join(f.userHome, '.codex'), { recursive: true });
  fs.writeFileSync(codexToml(f.userHome), 'model = "x"\n');
  initCodex(f);
  const toml = fs.readFileSync(codexToml(f.userHome), 'utf8');
  assert.match(toml, /\[mcp_servers\.faber-memory\.tools\.memory_search\]\napproval_mode = "approve"/);
  assert.match(toml, /\[mcp_servers\.faber-memory\.tools\.memory_get\]\napproval_mode = "approve"/);
  assert.doesNotMatch(toml, /memory_propose/);
});

test('SLE-35: init preview lists the approval lines and writes nothing', () => {
  const f = setup();
  fs.mkdirSync(path.join(f.userHome, '.codex'), { recursive: true });
  fs.writeFileSync(codexToml(f.userHome), 'model = "x"\n');
  const res = runCli(['init', '--preview', '--engine', 'codex'], { homeDir: f.homeDir, userHome: f.userHome });
  assert.equal(res.status, 0, res.stderr);
  assert.match(res.stdout, /memory_search and memory_get/);
  assert.equal(fs.readFileSync(codexToml(f.userHome), 'utf8'), 'model = "x"\n');
  assert.ok(!fs.existsSync(codexFile(f.userHome)));
});

const OLD_TABLE = 'model = "x"\n\n[mcp_servers.faber-memory]\ncommand = "npx"\nargs = ["-y", "@fabersep/memory", "serve"]\n';

test('SLE-36 + SLE-36b: an existing server table is left unchanged; doctor prints the missing lines', () => {
  const f = setup();
  fs.mkdirSync(path.join(f.userHome, '.codex'), { recursive: true });
  fs.writeFileSync(codexToml(f.userHome), OLD_TABLE);
  initCodex(f);
  assert.equal(fs.readFileSync(codexToml(f.userHome), 'utf8'), OLD_TABLE);
  const doc = runCli(['doctor'], { homeDir: f.homeDir, userHome: f.userHome });
  assert.match(doc.stdout, /\[mcp_servers\.faber-memory\.tools\.memory_search\]/);
  assert.match(doc.stdout, /\[mcp_servers\.faber-memory\.tools\.memory_get\]/);
  assert.match(doc.stdout, /approval_mode = "approve"/);
});

// ---------- Group G/H: guidance and documentation ----------

test('SLE-37: the search description asks for a retry in other words', () => {
  const tool = MCP_TOOLS.find((t) => t.name === 'memory_search')!;
  assert.match(tool.description, /search again in other words/);
});

test('SLE-39: the guide explains the inlined block and its size limit', () => {
  const guide = fs.readFileSync(path.resolve(import.meta.dirname, '../../docs/guide.md'), 'utf8');
  assert.match(guide, /inlined/i);
  assert.match(guide, /Antigravity/);
  assert.match(guide, /Codex/);
  assert.match(guide, /32 KiB/);
  assert.match(guide, /faber-memory compile/);
});
