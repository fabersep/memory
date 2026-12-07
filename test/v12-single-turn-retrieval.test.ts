import test from 'node:test';
import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as path from 'node:path';
import {
  buildTree,
  FaberMemoryMcpServer,
  FALLBACK_LEAF_SLUG,
  findMissingBuildItems,
  findTreeProposalForSpace,
  getSpaceTreeStatus,
  gitInitSoloRepo,
  loadConfig,
  MCP_TOOLS,
  planBuildCost,
  runTreeBuild,
  saveConfig,
  saveTreeProposal,
  ScriptedModelClient,
  serializeTreeFile,
  startWebServer,
  SUMMARY_TREE_FORMAT_VERSION,
  SummaryTree,
  TREE_FILENAME,
  TreeItem,
  UserConfig,
} from '../src/index.js';
import { buildProductTree, supportsProductTreeBuild } from '../bench/pilot-scenarios.js';
import { type PublishedMemory } from '../bench/published.js';
import { renderUsageTable, uncachedInputTokens } from '../bench/usage.js';
import { getWebClientJs, getWebIndexHtml } from '../src/web-assets.js';
import { commitMarkdownFile, makeTempDir, runCli } from './helpers.js';

// Feature 12: single-turn retrieval and resilient tree build (STR-01..STR-24; STR-22 is a live benchmark run).

type Space = NonNullable<UserConfig['spaces']>[number];

function setupSpace(tmp: string, name: string, isDefault = false): Space {
  const dir = path.join(tmp, `space-${name}`);
  gitInitSoloRepo(dir);
  return { uuid: `uuid-${name}`, name, path: dir, everywhere: true, ...(isDefault ? { isDefault: true } : {}) };
}

function writeEntry(dir: string, id: string, summary: string, opts: { l0?: string; body?: string; tags?: string[] } = {}) {
  const tags = opts.tags ? `tags: [${opts.tags.join(', ')}]\n` : '';
  commitMarkdownFile(
    dir,
    `${id}.md`,
    `---\nsummary: ${JSON.stringify(summary)}\ntype: rule\nl0: ${opts.l0 ?? 'line'}\n${tags}---\n\n${opts.body ?? 'Body text.'}\n`,
  );
}

function makeConfig(homeDir: string, spaces: Space[], extra: Partial<UserConfig> = {}): UserConfig {
  saveConfig(
    {
      version: 1,
      userTag: 'tester',
      tokenBudget: 1500,
      staleDays: 14,
      similarityThreshold: 0.45,
      roots: {},
      spaces,
      spacesMigrated: true,
      ...extra,
    },
    homeDir,
  );
  return loadConfig(homeDir);
}

function storeWith(entries: Array<[string, string, { l0?: string; body?: string }?]>) {
  const tmp = makeTempDir('faber-str-');
  const homeDir = path.join(tmp, 'home');
  const personal = setupSpace(tmp, 'personal', true);
  for (const [id, summary, opts] of entries) writeEntry(personal.path, id, summary, opts);
  const config = makeConfig(homeDir, [personal]);
  return { tmp, homeDir, personal, config, mcp: new FaberMemoryMcpServer({ homeDir, cwd: tmp }) };
}

interface MultiAnswer {
  entries: Array<{ ref: string; id: string; summary: string; body?: string }>;
  groups: Array<{ query: string; total_matches: number; has_more: boolean; next_offset?: number; refs: string[] }>;
}

function call(mcp: FaberMemoryMcpServer, name: string, args: Record<string, unknown>) {
  const res = mcp.handleToolCall(name, args);
  return { isError: Boolean(res.isError), body: JSON.parse(res.content[0].text) as Record<string, unknown> };
}

function multi(mcp: FaberMemoryMcpServer, args: Record<string, unknown>): MultiAnswer {
  const res = call(mcp, 'memory_search', args);
  assert.equal(res.isError, false, JSON.stringify(res.body));
  return res.body as unknown as MultiAnswer;
}

// ---------------------------------------------------------------------------------------------
// Group A: multi-query memory_search

test('STR-01: 20 queries are answered in one call with one labeled group per query', () => {
  const { mcp } = storeWith(Array.from({ length: 20 }, (_, i) => [`topic-${i + 1}`, `Rule about zeta${i + 1}x handling`]));
  const queries = Array.from({ length: 20 }, (_, i) => `zeta${i + 1}x`);
  const answer = multi(mcp, { queries });
  assert.equal(answer.groups.length, 20);
  assert.deepEqual(answer.groups.map((g) => g.query), queries);
  for (const [i, g] of answer.groups.entries()) {
    assert.equal(g.total_matches, 1);
    assert.equal(g.has_more, false);
    assert.deepEqual(g.refs, [`personal:topic-${i + 1}`]);
  }
});

test('STR-02: query and queries merge, deduplicating case-insensitively in first-seen order', () => {
  const { mcp } = storeWith([
    ['release-review', 'Release review checklist'],
    ['ledger-export', 'Ledger export format'],
  ]);
  const answer = multi(mcp, { query: 'release review', queries: ['Release Review', 'ledger export'] });
  assert.deepEqual(answer.groups.map((g) => g.query), ['release review', 'ledger export']);
});

test('STR-03: too many, blank or overlong queries are refused without partial results', () => {
  const { mcp } = storeWith([['a-rule', 'Some rule']]);
  const cases: Record<string, unknown>[] = [
    { queries: Array.from({ length: 21 }, (_, i) => `word${i}`) },
    { queries: ['ok', '   '] },
    { queries: [] },
    { queries: 'not-an-array' },
    { queries: ['x'.repeat(201)] },
    { query: 'y'.repeat(201), queries: ['short'] },
    { queries: ['ok'], offset: -1 },
    { queries: null },
  ];
  for (const args of cases) {
    const res = call(mcp, 'memory_search', args);
    assert.equal(res.isError, true, JSON.stringify(args).slice(0, 80));
    assert.equal(res.body.groups, undefined);
    assert.equal(res.body.results, undefined);
  }
  const msg = String(call(mcp, 'memory_search', cases[0]).body.error);
  assert.ok(msg.includes('1 to 20') && msg.includes('200 characters'), msg);
  // 20 unique queries after merging duplicates are accepted.
  const dupes = Array.from({ length: 20 }, (_, i) => `word${i}`);
  assert.equal(call(mcp, 'memory_search', { queries: [...dupes, 'WORD0'] }).isError, false);
  // The schema leaves the unique-query cap to the server, so 21 items with one duplicate get through.
  const queriesSchema = MCP_TOOLS.find((t) => t.name === 'memory_search')!.inputSchema.properties.queries as Record<string, unknown>;
  assert.equal('maxItems' in queriesSchema, false);
});

test('STR-04, STR-23: a group pages its matches and says when more exist; the next page has no repeats', () => {
  const { mcp } = storeWith(Array.from({ length: 25 }, (_, i) => [`orbit-${String(i + 1).padStart(2, '0')}`, `Orbit rule ${i + 1}`]));
  // 14 FR-03 changed the default page to 5; an explicit limit of 20 keeps this paging check.
  const first = multi(mcp, { queries: ['orbit', 'absentword'], limit: 20 });
  const g = first.groups[0];
  assert.equal(g.refs.length, 20);
  assert.equal(g.total_matches, 25);
  assert.equal(g.has_more, true);
  assert.equal(g.next_offset, 20);
  const empty = first.groups[1];
  assert.equal(empty.has_more, false);
  assert.equal('next_offset' in empty, false);

  const second = multi(mcp, { queries: ['orbit'], offset: 20, limit: 20 });
  const g2 = second.groups[0];
  assert.equal(g2.refs.length, 5);
  assert.equal(g2.total_matches, 25);
  assert.equal(g2.has_more, false);
  assert.equal('next_offset' in g2, false);
  assert.equal(new Set([...g.refs, ...g2.refs]).size, 25);
});

// 14 FR-02 (FRT-08, FRT-11) amends STR-05: top matches now carry their short body, still once per entry.
test('STR-05: multi-query answers list each entry once, with its summary', () => {
  const { mcp } = storeWith([
    ['alpha-only', 'Alpha deploy rule', { body: 'short' }],
    ['alpha-beta', 'Alpha and beta rule', { body: 'short' }],
    ['beta-only', 'Beta deploy rule', { body: 'short' }],
    ['gamma-only', 'Gamma rule', { body: 'short' }],
  ]);
  const answer = multi(mcp, { queries: ['alpha', 'beta', 'gamma'] });
  const refs = answer.entries.map((e) => e.ref);
  assert.equal(new Set(refs).size, refs.length);
  assert.deepEqual([...refs].sort(), ['personal:alpha-beta', 'personal:alpha-only', 'personal:beta-only', 'personal:gamma-only']);
  for (const e of answer.entries) assert.ok(e.summary);
  assert.ok(answer.groups[0].refs.includes('personal:alpha-beta'));
  assert.ok(answer.groups[1].refs.includes('personal:alpha-beta'));
  for (const g of answer.groups) for (const ref of g.refs) assert.ok(refs.includes(ref));
});

test('STR-06: the empty-query listing carries no bodies', () => {
  const { mcp } = storeWith([['one', 'First rule', { body: 'tiny' }], ['two', 'Second rule', { body: 'tiny' }]]);
  const res = call(mcp, 'memory_search', { query: '' });
  const results = res.body.results as Array<Record<string, unknown>>;
  assert.equal(results.length, 2);
  for (const r of results) assert.equal('body' in r, false);
});

test('STR-07: single-query search keeps the Feature 09 response shape with inline bodies', () => {
  const { mcp } = storeWith([
    ['cache-policy', 'Cache policy for uploads', { body: 'Keep uploads cached for an hour.' }],
    ['cache-policy-b', 'Cache policy for downloads', { body: 'Keep downloads cached for a day.' }],
  ]);
  const res = call(mcp, 'memory_search', { query: 'cache policy' });
  assert.equal(res.isError, false);
  assert.ok(Array.isArray(res.body.results));
  assert.equal(res.body.total_matches, 2);
  assert.equal(res.body.groups, undefined);
  assert.equal(res.body.entries, undefined);
  const results = res.body.results as Array<{ body?: string }>;
  assert.ok(results[0].body, 'top match keeps its inline body');
});

// ---------------------------------------------------------------------------------------------
// Group B: memory_get

test('STR-08: memory_get accepts a single id, and its schema no longer requires ids', () => {
  const { mcp } = storeWith([['ledger-export', 'Ledger export format']]);
  const single = call(mcp, 'memory_get', { id: 'ledger-export' });
  const viaIds = call(mcp, 'memory_get', { ids: ['ledger-export'] });
  assert.equal(single.isError, false);
  assert.deepEqual(single.body.entries, viaIds.body.entries);
  const index = call(mcp, 'memory_get', { id: 'index:project' });
  assert.equal((index.body.entries as Array<{ id: string }>)[0].id, 'index:project');
  const getTool = MCP_TOOLS.find((t) => t.name === 'memory_get')!;
  assert.equal('required' in getTool.inputSchema, false);
  assert.ok('id' in getTool.inputSchema.properties);
});

test('STR-09: memory_get merges id and ids once each, in first-seen order', () => {
  const { mcp } = storeWith([['accounts-timeout', 'Accounts timeout'], ['billing-timeout', 'Billing timeout']]);
  const res = call(mcp, 'memory_get', { id: 'accounts-timeout', ids: ['accounts-timeout', 'billing-timeout'] });
  assert.deepEqual((res.body.entries as Array<{ id: string }>).map((e) => e.id), ['accounts-timeout', 'billing-timeout']);
});

test('STR-10: memory_get refuses missing or blank identifiers without reading the store', () => {
  const { mcp } = storeWith([['one', 'First rule']]);
  // Any store read would go through the index refresh; it must not run for invalid input.
  (mcp as unknown as { refreshIndexIfNeeded: () => never }).refreshIndexIfNeeded = () => {
    throw new Error('store was read');
  };
  for (const args of [{}, { id: '   ', ids: [] }, { id: '' }, { ids: [null] }, { ids: [42, null] }]) {
    const res = call(mcp, 'memory_get', args);
    assert.equal(res.isError, true);
    assert.ok(String(res.body.error).includes('"id"'));
  }
});

// ---------------------------------------------------------------------------------------------
// Group C: category-context boost and preserved stemming

function treeStore() {
  const tmp = makeTempDir('faber-str-tree-');
  const homeDir = path.join(tmp, 'home');
  const personal = setupSpace(tmp, 'personal', true);
  writeEntry(personal.path, 'billing-retry-window', 'Retry window for billing jobs');
  writeEntry(personal.path, 'direct-delays', 'Handle payment processing delays quickly');
  writeEntry(personal.path, 'lint-config', 'Lint configuration for the web app');
  writeEntry(personal.path, 'hidden-note', 'Search only note about invoices', { l0: 'none' });
  const tree: SummaryTree = {
    formatVersion: SUMMARY_TREE_FORMAT_VERSION,
    categories: [
      { slug: 'payments', title: 'Payments', description: 'Payment processing delays and retries.', members: ['billing-retry-window'], fingerprint: '', origin: 'build' },
      { slug: 'tooling', title: 'Tooling', description: 'Developer tooling.', members: ['direct-delays', 'lint-config'], fingerprint: '', origin: 'build' },
    ],
  };
  commitMarkdownFile(personal.path, TREE_FILENAME, serializeTreeFile(tree));
  const config = makeConfig(homeDir, [personal]);
  return { tmp, homeDir, personal, config, mcp: new FaberMemoryMcpServer({ homeDir, cwd: tmp }) };
}

test('STR-11: category context lifts a tree member without outranking a direct summary hit', () => {
  const { mcp } = treeStore();
  const res = call(mcp, 'memory_search', { query: 'payment processing delays' });
  const ids = (res.body.results as Array<{ id: string }>).map((r) => r.id);
  assert.equal(ids[0], 'direct-delays');
  assert.ok(ids.includes('billing-retry-window'), JSON.stringify(ids));
  assert.ok(!ids.includes('lint-config'));
  assert.ok(ids.indexOf('billing-retry-window') > ids.indexOf('direct-delays'));
});

test('STR-11: a category-only match on every query word stays below a one-word direct summary hit, and categories never add up', () => {
  const tmp = makeTempDir('faber-str-cap-');
  const homeDir = path.join(tmp, 'home');
  const personal = setupSpace(tmp, 'personal', true);
  writeEntry(personal.path, 'weak-direct', 'Payment terms for partners');
  writeEntry(personal.path, 'category-only', 'Window for billing jobs');
  writeEntry(personal.path, 'aa-split-categories', 'Nightly batch schedule');
  writeEntry(personal.path, 'filler-one', 'Lint configuration');
  writeEntry(personal.path, 'filler-two', 'Release notes format');
  const tree: SummaryTree = {
    formatVersion: SUMMARY_TREE_FORMAT_VERSION,
    categories: [
      { slug: 'all-words', title: 'Settlement', description: 'Payment processing delays.', members: ['category-only'], fingerprint: '', origin: 'build' },
      { slug: 'first-half', title: 'Ledger', description: 'Processing queue.', members: ['aa-split-categories'], fingerprint: '', origin: 'build' },
      { slug: 'second-half', title: 'Queues', description: 'Delays in jobs.', members: ['aa-split-categories'], fingerprint: '', origin: 'build' },
      { slug: 'general', title: 'General', description: 'Everything else.', members: ['weak-direct', 'filler-one', 'filler-two'], fingerprint: '', origin: 'build' },
    ],
  };
  commitMarkdownFile(personal.path, TREE_FILENAME, serializeTreeFile(tree));
  makeConfig(homeDir, [personal]);
  const mcp = new FaberMemoryMcpServer({ homeDir, cwd: tmp });
  const search = (query: string) =>
    (call(mcp, 'memory_search', { query }).body.results as Array<{ id: string }>).map((r) => r.id);
  const ids = search('payment processing delays');
  assert.equal(ids[0], 'weak-direct', JSON.stringify(ids));
  assert.ok(ids.indexOf('category-only') > 0, JSON.stringify(ids));
  // "aa-split-categories" matches both words only across two categories (one word each), so it ranks
  // below the entry whose single category holds both words.
  const split = search('processing delays');
  assert.ok(split.indexOf('aa-split-categories') > split.indexOf('category-only'), JSON.stringify(split));
});

test('STR-12: stemming is unchanged; tree-less spaces and l0: none entries get no category boost', () => {
  const { mcp } = storeWith([
    ['upload-retries', 'Retries for uploads'],
    ['api-version', 'Use api-v2 for partners'],
    ['bucket-rule', 'Store exports in s3'],
    ['cafe-rule', 'Order café crème for guests'],
    ['other-words', 'Unrelated summary'],
  ]);
  const ids = (q: string, m = mcp) => (call(m, 'memory_search', { query: q }).body.results as Array<{ id: string }>).map((r) => r.id);
  assert.ok(ids('retried').includes('upload-retries'));
  assert.ok(ids('api-v2').includes('api-version'));
  assert.ok(ids('s3').includes('bucket-rule'));
  assert.ok(ids('café crème').includes('cafe-rule'));
  assert.deepEqual(ids('payment processing'), []);

  const tree = treeStore();
  // The search-only entry is not lifted by the matching "Payments" category.
  assert.ok(!ids('payment processing delays', tree.mcp).includes('hidden-note'));
  assert.ok(ids('invoices', tree.mcp).includes('hidden-note'));
});

// ---------------------------------------------------------------------------------------------
// Group D: resilient tree build

const idsIn = (prompt: string) => [...prompt.matchAll(/^- `([^`]+)`/gm)].map((m) => m[1]);

/** A deterministic model: groups items by their id prefix and merges groups with the same title. */
function scriptedTree(options: { omit?: (batch: number, ids: string[]) => string[]; repair?: (ids: string[]) => string; uncategorizedTitle?: boolean } = {}) {
  let batch = 0;
  return new ScriptedModelClient((prompt) => {
    if (prompt.startsWith('TASK: GROUP_BATCH')) {
      batch++;
      const ids = idsIn(prompt);
      const omitted = new Set(options.omit ? options.omit(batch, ids) : []);
      const groups = new Map<string, string[]>();
      for (const id of ids) {
        if (omitted.has(id)) continue;
        const key = id.split('-')[0];
        groups.set(key, [...(groups.get(key) ?? []), id]);
      }
      return JSON.stringify({
        groups: [...groups].map(([key, members], i) => ({
          title: options.uncategorizedTitle && batch === 1 && i === 0 ? 'Uncategorized' : `Service ${key}`,
          description: `Rules for service ${key}.`,
          members,
        })),
      });
    }
    if (prompt.startsWith('TASK: MERGE_GROUPS')) {
      const byTitle = new Map<string, string[]>();
      for (const m of prompt.matchAll(/^- (g\d+) ([^:]+):/gm)) byTitle.set(m[2], [...(byTitle.get(m[2]) ?? []), m[1]]);
      return JSON.stringify({ groups: [...byTitle].map(([title, groups]) => ({ title, description: `Merged ${title}.`, groups })) });
    }
    if (prompt.startsWith('TASK: PLACE_MISSING')) {
      return options.repair ? options.repair(idsIn(prompt.slice(prompt.indexOf('Items to place:')))) : '{"placements": []}';
    }
    throw new Error(`Unexpected prompt: ${prompt.split('\n')[0]}`);
  });
}

function items(count: number, services: number, summary = 'rule'): TreeItem[] {
  return Array.from({ length: count }, (_, i) => {
    const id = `s${String(i % services).padStart(2, '0')}-r${String(i).padStart(4, '0')}`;
    return { id, summary: `${summary} ${i}`, sortKey: id };
  });
}

const placedIds = (tree: SummaryTree) => new Set(tree.categories.flatMap((c) => c.members ?? []));

test('STR-13: 1,000 short items split into batches of at most 150, with the timeout on every call', async () => {
  const all = items(1000, 10);
  const client = scriptedTree();
  const built = await buildTree(all, client, { timeoutMs: 60_000 });
  assert.equal(built.ok, true, built.errors.join('; '));
  const batchCalls = client.calls.filter((c) => c.prompt.startsWith('TASK: GROUP_BATCH'));
  assert.equal(batchCalls.length, 7);
  for (const c of batchCalls) assert.ok(idsIn(c.prompt).length <= 150);
  assert.ok(client.calls.some((c) => c.prompt.startsWith('TASK: MERGE_GROUPS')));
  for (const c of client.calls) assert.equal(c.timeoutMs, 60_000);
  assert.equal(placedIds(built.tree!).size, 1000);
});

test('STR-14: the cost plan counts item-bounded batches and calls itself a baseline estimate', () => {
  const plan = planBuildCost(items(400, 4));
  assert.equal(plan.plannedCalls, 4);
  assert.ok(plan.baselineNote?.includes('baseline estimate'));
  assert.ok(plan.baselineNote?.includes('repair'));
});

const longSummary = 'keeps the release process predictable for every team member';

test('STR-15: a valid draft omitting up to 20% gets one targeted repair and no full retry', async () => {
  const all = items(100, 2, longSummary);
  const omittedIds = all.slice(0, 6).map((it) => it.id);
  const client = scriptedTree({
    omit: () => omittedIds,
    repair: (ids) => JSON.stringify({ placements: ids.map((id) => ({ id, group: 'G1' })) }),
  });
  const built = await buildTree(all, client);
  assert.equal(built.ok, true, built.errors.join('; '));
  const tasks = client.calls.map((c) => c.prompt.split('\n')[0].split(' (')[0]);
  assert.deepEqual(tasks, ['TASK: GROUP_BATCH', 'TASK: PLACE_MISSING']);
  const repairPrompt = client.calls[1].prompt;
  assert.deepEqual(idsIn(repairPrompt.slice(repairPrompt.indexOf('Items to place:'))).sort(), [...omittedIds].sort());
  assert.equal(placedIds(built.tree!).size, 100);
  assert.ok(!built.tree!.categories.some((c) => c.slug === FALLBACK_LEAF_SLUG));
});

test('STR-15: an answer omitting more than 20% gets the standard retry first', async () => {
  const all = items(100, 2, longSummary);
  const client = scriptedTree({ omit: (batch, ids) => (batch === 1 ? ids.slice(0, 30) : []) });
  const built = await buildTree(all, client);
  assert.equal(built.ok, true, built.errors.join('; '));
  assert.equal(client.calls.filter((c) => c.prompt.startsWith('TASK: GROUP_BATCH')).length, 2);
  assert.ok(client.calls[1].prompt.includes('Your previous answer had these problems'));
});

test('STR-16: small post-repair omissions land in a protected uncategorized leaf with a warning', async () => {
  const all = items(100, 2, longSummary);
  const omittedIds = all.slice(0, 2).map((it) => it.id);
  const client = scriptedTree({ omit: () => omittedIds });
  const built = await buildTree(all, client);
  assert.equal(built.ok, true, built.errors.join('; '));
  const fallback = built.tree!.categories.find((c) => c.slug === FALLBACK_LEAF_SLUG);
  assert.deepEqual(fallback?.members, [...omittedIds].sort());
  assert.equal(placedIds(built.tree!).size, 100);
  assert.ok(!client.calls.some((c) => c.prompt.startsWith('TASK: MERGE_SMALL_LEAF')));
  assert.ok(built.warnings.some((w) => w.includes(FALLBACK_LEAF_SLUG) && omittedIds.every((id) => w.includes(id))));
});

test('STR-24: fallback items from several batches share one leaf kept out of merges; a model "Uncategorized" gets a suffix', async () => {
  const all = items(400, 8, longSummary);
  const fallbackIds: string[] = [];
  const client = scriptedTree({
    uncategorizedTitle: true,
    omit: (batch, ids) => {
      if (batch > 2) return [];
      fallbackIds.push(ids[0]);
      return [ids[0]];
    },
  });
  const built = await buildTree(all, client);
  assert.equal(built.ok, true, built.errors.join('; '));
  const slugs = built.tree!.categories.map((c) => c.slug);
  assert.equal(slugs.filter((s) => s === FALLBACK_LEAF_SLUG).length, 1);
  assert.ok(slugs.includes(`${FALLBACK_LEAF_SLUG}-2`), slugs.join(', '));
  const fallback = built.tree!.categories.find((c) => c.slug === FALLBACK_LEAF_SLUG)!;
  assert.deepEqual(fallback.members, [...fallbackIds].sort());
  for (const c of client.calls.filter((call) => call.prompt.startsWith('TASK: MERGE_GROUPS') || call.prompt.startsWith('TASK: SPLIT_LEAF'))) {
    for (const id of fallbackIds) assert.ok(!c.prompt.includes(id));
    assert.ok(!c.prompt.includes('Items the model did not place'));
  }
  assert.equal(placedIds(built.tree!).size, 400);
});

test('STR-20: a batch still omitting more than 20% after the retry fails with its omitted count', async () => {
  const all = items(100, 2, longSummary);
  const client = scriptedTree({ omit: (_batch, ids) => ids.slice(0, 30) });
  const built = await buildTree(all, client);
  assert.equal(built.ok, false);
  assert.equal(built.failedStep, 'group-batch-1');
  assert.ok(built.errors[0].includes('30 of 100 items in this batch are unplaced'), built.errors[0]);
});

test('STR-20: more than 10% still omitted after repair fails cleanly and saves no proposal', async () => {
  const all = items(100, 2, longSummary);
  const client = scriptedTree({ omit: (_batch, ids) => ids.slice(0, 15) });
  const built = await buildTree(all, client);
  assert.equal(built.ok, false);
  assert.ok(built.errors.some((e) => e.includes('15 of 100')), built.errors.join('; '));

  const tmp = makeTempDir('faber-str-fail-');
  const homeDir = path.join(tmp, 'home');
  const personal = setupSpace(tmp, 'personal', true);
  for (let i = 0; i < 20; i++) writeEntry(personal.path, `s0-r${i}`, `Rule ${i} ${longSummary}`);
  const config = makeConfig(homeDir, [personal]);
  const run = await runTreeBuild(config, 'personal', {
    homeDir,
    force: true,
    client: scriptedTree({ omit: (_batch, ids) => ids.slice(0, 3) }),
  });
  assert.equal(run.ok, false);
  assert.ok(run.errors.join(' ').includes('3 of 20'), run.errors.join('; '));
  assert.equal(findTreeProposalForSpace(personal.uuid, homeDir), null);
  assert.equal(fs.existsSync(path.join(personal.path, TREE_FILENAME)), false);
});

test('STR-19: the full-build gate reports every listed entry a candidate tree misses', () => {
  const tree: SummaryTree = {
    formatVersion: SUMMARY_TREE_FORMAT_VERSION,
    categories: [{ slug: 'a', title: 'A', description: 'A.', members: ['one', 'two'], fingerprint: '', origin: 'build' }],
  };
  assert.deepEqual(findMissingBuildItems(tree, ['one', 'two', 'three']), ['three']);
  assert.deepEqual(findMissingBuildItems(tree, ['one', 'two']), []);
});

test('STR-18: a committed tree stays valid after a new listed entry; the entry is reported unplaced', () => {
  const tmp = makeTempDir('faber-str-upd-');
  const homeDir = path.join(tmp, 'home');
  const personal = setupSpace(tmp, 'personal', true);
  writeEntry(personal.path, 'rule-a', 'Rule A');
  commitMarkdownFile(personal.path, TREE_FILENAME, serializeTreeFile({
    formatVersion: SUMMARY_TREE_FORMAT_VERSION,
    categories: [{ slug: 'core', title: 'Core', description: 'Core rules.', members: ['rule-a'], fingerprint: '', origin: 'build' }],
  }));
  writeEntry(personal.path, 'rule-new', 'Rule added later');
  const config = makeConfig(homeDir, [personal]);
  const status = getSpaceTreeStatus(config, config.spaces!.find((s) => s.name === 'personal')!, homeDir);
  assert.equal(status.treeValid, true, status.errors.join('; '));
  assert.deepEqual(status.unplacedIds, ['rule-new']);
});

test('STR-17: auto-placed warnings persist on the proposal and show in CLI review and the Web UI', async () => {
  const tmp = makeTempDir('faber-str-warn-');
  const homeDir = path.join(tmp, 'home');
  const personal = setupSpace(tmp, 'personal', true);
  writeEntry(personal.path, 'rule-a', 'Rule A');
  writeEntry(personal.path, 'rule-b', 'Rule B');
  const config = makeConfig(homeDir, [personal]);
  const warning = '2 item(s) were auto-placed in the "uncategorized" category because the model left them unplaced; move them to a fitting category: rule-a, rule-b.';
  saveTreeProposal(config, config.spaces![0], {
    formatVersion: SUMMARY_TREE_FORMAT_VERSION,
    categories: [{ slug: FALLBACK_LEAF_SLUG, title: 'Uncategorized', description: 'Unplaced.', members: ['rule-a', 'rule-b'], fingerprint: '', origin: 'build' }],
  }, 'build', { homeDir, warnings: [warning] });

  const review = runCli(['review'], { homeDir, cwd: tmp });
  assert.ok(review.stdout.includes(`Warning: ${warning}`), review.stdout + review.stderr);

  const server = await startWebServer({ homeDir, cwd: tmp, port: 0 });
  try {
    const base = `http://127.0.0.1:${server.port}`;
    const authRes = await fetch(`${base}/auth?token=${encodeURIComponent(server.token)}`, { redirect: 'manual' });
    const cookie = authRes.headers.get('set-cookie')?.split(';')[0] || '';
    const res = await fetch(`${base}/api/tree?space=personal`, { headers: { Cookie: cookie, Origin: base, 'X-Faber-Request': '1' } });
    const body = (await res.json()) as { pendingProposal: { warnings: string[] } | null };
    assert.deepEqual(body.pendingProposal?.warnings, [warning]);
    assert.ok(getWebIndexHtml().includes('id="tree-pending-proposal"'));
    assert.ok(getWebClientJs().includes('renderTreePendingProposal(data.pendingProposal)'));
    assert.ok(getWebClientJs().includes('alert alert-warn tree-proposal-warning'));
  } finally {
    await server.close();
  }
});

// ---------------------------------------------------------------------------------------------
// Group E: benchmark usage

test('STR-22: a product-path tree build refuses a published package that predates Feature 12', () => {
  const old = { metadata: { version: '0.8.0' }, treeValidation: {} } as unknown as PublishedMemory;
  assert.equal(supportsProductTreeBuild(old), false);
  const result = buildProductTree('/nonexistent', 'codex', old, [], {
    cell: 'tree-100', callsDir: '/nonexistent', ledgerDir: '/nonexistent', sessionLimit: 1, auth: '/nonexistent',
  });
  assert.equal(result.outcome.status, 'unavailable');
  assert.ok(String(result.outcome.reason).includes('0.8.0'));
  assert.equal(supportsProductTreeBuild({ treeValidation: { findMissingBuildItems } } as unknown as PublishedMemory), true);
});

test('STR-21: uncached input tokens follow each engine and show n/a when unreported', () => {
  const codex = { input_tokens: 52955, cached_input_tokens: 38400, output_tokens: 900 };
  const claude = { input_tokens: 1200, cache_creation_input_tokens: 3000, cache_read_input_tokens: 40000, output_tokens: 50 };
  assert.equal(uncachedInputTokens(codex), 14555);
  assert.equal(uncachedInputTokens(claude), 4200);
  assert.equal(uncachedInputTokens(null), null);
  assert.equal(uncachedInputTokens({ input_tokens: 10 }), null);
  const table = renderUsageTable([
    { id: 'codex-session', usage: codex },
    { id: 'claude-session', usage: claude },
    { id: 'no-usage', usage: null },
  ]);
  assert.ok(table.includes('| codex-session | 52,955 | 38,400 | 14,555 | 900 |'));
  assert.ok(table.includes('| claude-session | 1,200 | 40,000 | 4,200 | 50 |'));
  assert.ok(table.includes('| no-usage | n/a | n/a | n/a | n/a |'));
});

test('MERGE_SMALL_LEAF prompt states character limits, reports exact overflow on retry, and stops cleanly on persistent failure (FR-08)', async () => {
  const all = items(10, 2, 'Short standard rule.');
  const calls: string[] = [];
  let mergeAttempt = 0;
  const retryClient = {
    name: 'fake',
    model: 'fake',
    call: async (prompt: string) => {
      calls.push(prompt);
      if (prompt.startsWith('TASK: GROUP_BATCH')) {
        return JSON.stringify({
          groups: [
            { title: 'Group A', description: 'First small group.', members: all.slice(0, 5).map((i) => i.id) },
            { title: 'Group B', description: 'Second small group.', members: all.slice(5).map((i) => i.id) },
          ],
        });
      }
      if (prompt.startsWith('TASK: MERGE_SMALL_LEAF')) {
        mergeAttempt += 1;
        if (mergeAttempt === 1) {
          return JSON.stringify({
            target: 'g2',
            title: 'A'.repeat(75),
            description: 'Merged description.',
          });
        }
        return JSON.stringify({
          target: 'g2',
          title: 'Combined group',
          description: 'Merged description.',
        });
      }
      throw new Error(`Unexpected prompt: ${prompt.slice(0, 40)}`);
    },
  };
  const retried = await buildTree(all, retryClient);
  assert.equal(retried.ok, true, retried.errors.join('; '));
  const mergePrompts = calls.filter((p) => p.startsWith('TASK: MERGE_SMALL_LEAF'));
  assert.equal(mergePrompts.length, 2);
  assert.ok(mergePrompts[0].includes('at most 60 characters'));
  assert.ok(mergePrompts[0].includes('at most 300 characters'));
  assert.ok(mergePrompts[1].includes('Title exceeds 60 characters (75).'));
  assert.equal(placedIds(retried.tree!).size, 10);

  // Per FR-08, a second MERGE_SMALL_LEAF failure stops the build cleanly without producing a tree.
  const failingClient = {
    name: 'fake',
    model: 'fake',
    call: async (prompt: string) => {
      if (prompt.startsWith('TASK: GROUP_BATCH')) {
        return JSON.stringify({
          groups: [
            { title: 'Group A', description: 'First small group.', members: all.slice(0, 5).map((i) => i.id) },
            { title: 'Group B', description: 'Second small group.', members: all.slice(5).map((i) => i.id) },
          ],
        });
      }
      return JSON.stringify({
        target: 'g2',
        title: 'B'.repeat(80),
        description: 'Still too long.',
      });
    },
  };
  const stopped = await buildTree(all, failingClient);
  assert.equal(stopped.ok, false);
  assert.equal(stopped.tree, undefined);
  assert.equal(stopped.failedStep, 'merge-small-leaf-Group A');
  assert.ok(stopped.errors.some((e) => e.includes('Title exceeds 60 characters (80).')));
});

test('SPLIT_LEAF repairs minor omitted items and ignores stray unknown IDs via PLACE_MISSING', async () => {
  const all = items(20, 2, longSummary);
  const calls: string[] = [];
  const client = {
    name: 'fake',
    model: 'fake',
    call: async (prompt: string) => {
      calls.push(prompt);
      if (prompt.startsWith('TASK: GROUP_BATCH')) {
        return JSON.stringify({
          groups: [
            { title: 'All rules', description: 'Oversized single leaf.', members: all.map((i) => i.id) },
          ],
        });
      }
      if (prompt.startsWith('TASK: SPLIT_LEAF')) {
        // Drop 1 item (last) and include 1 stray unknown ID — mirrors the 0.10.0 300-rule failure.
        return JSON.stringify({
          groups: [
            { title: 'Part one', description: 'First half of rules.', members: [...all.slice(0, 10).map((i) => i.id), 'orders-monitoring'] },
            { title: 'Part two', description: 'Second half of rules.', members: all.slice(10, 19).map((i) => i.id) },
          ],
        });
      }
      if (prompt.startsWith('TASK: PLACE_MISSING')) {
        return JSON.stringify({
          placements: [{ id: all[19].id, group: 'G2' }],
        });
      }
      throw new Error(`Unexpected prompt: ${prompt.slice(0, 50)}`);
    },
  };
  const built = await buildTree(all, client, { limits: { leafBudget: 250 } });
  assert.equal(built.ok, true, built.errors.join('; '));
  assert.equal(placedIds(built.tree!).size, 20);
  assert.equal(calls.filter((p) => p.startsWith('TASK: SPLIT_LEAF')).length, 1);
  assert.equal(calls.filter((p) => p.startsWith('TASK: PLACE_MISSING')).length, 1);
  assert.ok(!placedIds(built.tree!).has('orders-monitoring'));
});

test('GROUP_BATCH gives target group-count guidance and MERGE_SMALL_LEAVES consolidates many small leaves in one call', async () => {
  const all = items(18, 6, 'Short standard rule for service.');
  const calls: string[] = [];
  const client = {
    name: 'fake',
    model: 'fake',
    call: async (prompt: string) => {
      calls.push(prompt);
      if (prompt.startsWith('TASK: GROUP_BATCH')) {
        // Simulate model producing 6 small leaves (~3 items each, under leafBudget / 4).
        const groups = Array.from({ length: 6 }, (_, gi) => ({
          title: `Service ${gi + 1}`,
          description: `Rules for service ${gi + 1}.`,
          members: all.slice(gi * 3, (gi + 1) * 3).map((i) => i.id),
        }));
        return JSON.stringify({ groups });
      }
      if (prompt.startsWith('TASK: MERGE_SMALL_LEAVES')) {
        const gids = [...prompt.matchAll(/^- (g\d+) /gm)].map((m) => m[1]);
        return JSON.stringify({
          groups: [
            { title: 'Services 1 to 3', description: 'Combined rules for services 1-3.', groups: gids.slice(0, 3) },
            { title: 'Services 4 to 6', description: 'Combined rules for services 4-6.', groups: gids.slice(3) },
          ],
        });
      }
      throw new Error(`Unexpected prompt: ${prompt.slice(0, 50)}`);
    },
  };
  const built = await buildTree(all, client, { limits: { leafBudget: 400 } });
  assert.equal(built.ok, true, built.errors.join('; '));
  assert.equal(placedIds(built.tree!).size, 18);
  assert.equal(calls.filter((p) => p.startsWith('TASK: MERGE_SMALL_LEAVES')).length, 1);
  assert.equal(calls.filter((p) => p.startsWith('TASK: MERGE_SMALL_LEAF (')).length, 0);
  // Also verify GROUP_BATCH includes size guidance when batch > minLeafBudget.
  const largeBatch = items(30, 3, longSummary);
  const guidanceCalls: string[] = [];
  await buildTree(largeBatch, {
    name: 'fake',
    model: 'fake',
    call: async (prompt: string) => {
      guidanceCalls.push(prompt);
      const ids = [...prompt.matchAll(/`(s\d+-e\d+)`/g)].map((m) => m[1]);
      const mid = Math.ceil(ids.length / 2);
      return JSON.stringify({
        groups: [
          { title: 'Half A', description: 'First half.', members: ids.slice(0, mid) },
          { title: 'Half B', description: 'Second half.', members: ids.slice(mid) },
        ],
      });
    },
  });
  assert.ok(guidanceCalls[0].includes('Aim for '), guidanceCalls[0]);
});

test('SPLIT_LEAF stops cleanly on >10% post-repair omission and MERGE_SMALL_LEAVES falls back on over-budget merge', async () => {
  const all = items(20, 2, longSummary);
  // 1) SPLIT_LEAF leaves 3/20 (15%) unplaced even after PLACE_MISSING -> fails cleanly without a tree.
  const failingSplit = await buildTree(all, {
    name: 'fake',
    model: 'fake',
    call: async (prompt: string) => {
      if (prompt.startsWith('TASK: GROUP_BATCH')) {
        return JSON.stringify({
          groups: [{ title: 'Oversized', description: 'Too large.', members: all.map((i) => i.id) }],
        });
      }
      if (prompt.startsWith('TASK: SPLIT_LEAF')) {
        return JSON.stringify({
          groups: [
            { title: 'Part A', description: 'First part.', members: all.slice(0, 9).map((i) => i.id) },
            { title: 'Part B', description: 'Second part.', members: all.slice(9, 17).map((i) => i.id) },
          ],
        });
      }
      if (prompt.startsWith('TASK: PLACE_MISSING')) {
        return JSON.stringify({ placements: [] });
      }
      throw new Error(`Unexpected prompt: ${prompt.slice(0, 50)}`);
    },
  }, { limits: { leafBudget: 250 } });
  assert.equal(failingSplit.ok, false);
  assert.equal(failingSplit.tree, undefined);
  assert.equal(failingSplit.failedStep, 'split-leaf-Oversized');

  // 2) MERGE_SMALL_LEAVES returns an over-budget combined group -> ignored and falls back to MERGE_SMALL_LEAF.
  const smallItems = items(18, 6, 'Short standard rule for service.');
  const fallbackCalls: string[] = [];
  const fallbackBuilt = await buildTree(smallItems, {
    name: 'fake',
    model: 'fake',
    call: async (prompt: string) => {
      fallbackCalls.push(prompt);
      if (prompt.startsWith('TASK: GROUP_BATCH')) {
        return JSON.stringify({
          groups: Array.from({ length: 6 }, (_, gi) => ({
            title: `Svc ${gi + 1}`,
            description: `Rules for svc ${gi + 1}.`,
            members: smallItems.slice(gi * 3, (gi + 1) * 3).map((i) => i.id),
          })),
        });
      }
      if (prompt.startsWith('TASK: MERGE_SMALL_LEAVES')) {
        const gids = [...prompt.matchAll(/^- (g\d+) /gm)].map((m) => m[1]);
        // Merging all 6 into 1 exceeds leafBudget=220 -> must be rejected and fall back.
        return JSON.stringify({
          groups: [{ title: 'Everything', description: 'Too big.', groups: gids }],
        });
      }
      if (prompt.startsWith('TASK: MERGE_SMALL_LEAF')) {
        const firstSibling = prompt.match(/^- (g\d+) /m)?.[1] ?? 'g2';
        return JSON.stringify({
          target: firstSibling,
          title: 'Combined services',
          description: 'Merged service rules.',
        });
      }
      throw new Error(`Unexpected prompt: ${prompt.slice(0, 50)}`);
    },
  }, { limits: { leafBudget: 220 } });
  assert.equal(fallbackBuilt.ok, true, fallbackBuilt.errors.join('; '));
  assert.equal(placedIds(fallbackBuilt.tree!).size, 18);
  assert.ok(fallbackCalls.some((p) => p.startsWith('TASK: MERGE_SMALL_LEAVES')));
  assert.ok(fallbackCalls.some((p) => p.startsWith('TASK: MERGE_SMALL_LEAF (')));
});
