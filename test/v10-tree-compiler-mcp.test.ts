import test from 'node:test';
import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as path from 'node:path';
import {
  compileGlobalL0,
  compileProjectIndex,
  CLOSING_LINE,
  FaberMemoryMcpServer,
  gitInitSoloRepo,
  loadConfig,
  refreshFingerprints,
  saveConfig,
  serializeTreeFile,
  SUMMARY_TREE_FORMAT_VERSION,
  SummaryTree,
  TREE_FILENAME,
  TREE_GUIDANCE_LINE,
  UserConfig,
} from '../src/index.js';
import { commitMarkdownFile, makeTempDir, runCli,
} from './helpers.js';

function setupSpace(
  tmp: string,
  name: string,
  opts: { isDefault?: boolean; everywhere?: boolean; submitMode?: 'auto' | 'pr' } = {},
) {
  const dir = path.join(tmp, `space-${name}`);
  gitInitSoloRepo(dir);
  return {
    uuid: `uuid-${name}`,
    name,
    path: dir,
    everywhere: opts.everywhere ?? true,
    ...(opts.isDefault ? { isDefault: true } : {}),
    ...(opts.submitMode ? { submitMode: opts.submitMode } : {}),
  };
}

function writeEntry(dir: string, id: string, summary: string, l0 = 'line', type = 'rule', body = 'Body text.') {
  commitMarkdownFile(
    dir,
    `${id}.md`,
    `---\nsummary: ${JSON.stringify(summary)}\ntype: ${type}\nl0: ${l0}\n---\n\n${body}\n`,
  );
}

function commitTree(dir: string, tree: SummaryTree) {
  commitMarkdownFile(dir, TREE_FILENAME, serializeTreeFile(tree));
}

function makeConfig(homeDir: string, spaces: UserConfig['spaces'], extra: Partial<UserConfig> = {}): UserConfig {
  const cfg: UserConfig = {
    version: 1,
    userTag: 'tester',
    tokenBudget: 1500,
    staleDays: 14,
    similarityThreshold: 0.45,
    roots: {},
    spaces,
    spacesMigrated: true,
    ...extra,
  };
  saveConfig(cfg, homeDir);
  return loadConfig(homeDir);
}

test('CTI-001..CTI-009: entry modes (always, body, none), propose tool description, feature 06 floor', () => {
  const tmp = makeTempDir();
  const homeDir = path.join(tmp, 'home');
  const personal = setupSpace(tmp, 'personal', { isDefault: true });

  // Fill >200 tokens so tree mode activates with tokenBudget=200
  writeEntry(personal.path, 'pinned-line', 'Always visible rule.', 'always');
  writeEntry(personal.path, 'pinned-body', 'Pinned body rule.', 'body', 'rule', 'FULL_BODY_MARKER');
  writeEntry(personal.path, 'search-only', 'Hidden search entry.', 'none');
  for (let i = 1; i <= 10; i++) {
    writeEntry(personal.path, `listed-${String(i).padStart(2, '0')}`, `Listed rule number ${i} with enough text to overflow budget.`);
  }
  const tree: SummaryTree = {
    formatVersion: SUMMARY_TREE_FORMAT_VERSION,
    categories: [
      {
        slug: 'general',
        title: 'General',
        description: 'All listed rules.',
        members: Array.from({ length: 10 }, (_, i) => `listed-${String(i + 1).padStart(2, '0')}`),
        fingerprint: '',
        origin: 'build',
      },
    ],
  };
  commitTree(personal.path, tree);

  const cfg = makeConfig(homeDir, [personal], { tokenBudget: 120 });
  const comp = compileGlobalL0(cfg, { homeDir });
  assert.equal(comp.ok, true, comp.errors.join('; '));
  assert.ok(comp.output!.includes('`pinned-line`'));
  assert.ok(comp.output!.includes('FULL_BODY_MARKER'));
  assert.ok(!comp.output!.includes('search-only'));
  assert.ok(comp.output!.includes('`cat:personal:general`'));
  assert.ok(!comp.output!.includes('`listed-01`'));

  // CTI-004: pinned entries over flat budget fail compile
  const tinyCfg = makeConfig(homeDir, [personal], { tokenBudget: 10 });
  const failComp = compileGlobalL0(tinyCfg, { homeDir });
  assert.equal(failComp.ok, false);
  assert.ok(failComp.errors.some((e) => e.includes('pinned-body') || e.includes('exceeds token budget')));

  // CTI-005..CTI-008: MCP propose tool description, none accepted for lesson, floor keeps always & raises rule
  makeConfig(homeDir, [personal], { tokenBudget: 1500 });
  const mcp = new FaberMemoryMcpServer({ homeDir, cwd: tmp });
  const tools = mcp.listTools();
  const proposeTool = tools.find((t) => t.name === 'memory_propose')!;
  const l0Desc = proposeTool.inputSchema.properties.l0.description;
  assert.ok(l0Desc.includes('line') && l0Desc.includes('always'));
  assert.ok(!l0Desc.includes('"none"'));

  const getTool = tools.find((t) => t.name === 'memory_get')!;
  const searchTool = tools.find((t) => t.name === 'memory_search')!;
  assert.ok(getTool.description.includes('cat:'));
  assert.ok(searchTool.description.includes('cat:'));

  // CTI-006: lesson with none is still accepted
  const lessonRes = mcp.handleToolCall('memory_propose', {
    action: 'create',
    summary: 'Lesson about debugging cache invalidation',
    type: 'lesson',
    l0: 'none',
    body: 'Details about cache invalidation.',
  });
  assert.ok(!lessonRes.isError);

  // CTI-007: user-dictated memory marked always keeps always
  const alwaysRes = mcp.handleToolCall('memory_propose', {
    action: 'create',
    source: 'user',
    user_quote: 'Remember to always sign release tags',
    summary: 'Always sign release tags with GPG',
    type: 'rule',
    l0: 'always',
    body: 'Sign every release tag.',
  });
  assert.ok(!alwaysRes.isError);
  const alwaysPayload = JSON.parse(alwaysRes.content[0].text) as { l0: string; status: string };
  assert.equal(alwaysPayload.status, 'saved');
  assert.equal(alwaysPayload.l0, 'always');

  // CTI-008: agent rule marked none is raised to line
  const ruleRes = mcp.handleToolCall('memory_propose', {
    action: 'create',
    summary: 'Never commit env files to git',
    type: 'rule',
    l0: 'none',
    body: 'Keep .env files out of git.',
  });
  const rulePayload = JSON.parse(ruleRes.content[0].text) as { l0_note?: string };
  assert.ok(rulePayload.l0_note?.includes('line'));
});

test('CTI-010..CTI-021, CTI-192, CTI-204, CTI-205: flat mode overflow, fair split, 80% warning, direct save', () => {
  const tmp = makeTempDir();
  const homeDir = path.join(tmp, 'home');
  const personal = setupSpace(tmp, 'personal', { isDefault: true });
  const alpha = setupSpace(tmp, 'alpha');
  const beta = setupSpace(tmp, 'beta');

  for (let i = 1; i <= 15; i++) {
    writeEntry(personal.path, `p-${String(i).padStart(2, '0')}`, `Personal entry ${i} with descriptive text.`);
    writeEntry(alpha.path, `a-${String(i).padStart(2, '0')}`, `Alpha entry ${i} with descriptive text.`);
    writeEntry(beta.path, `b-${String(i).padStart(2, '0')}`, `Beta entry ${i} with descriptive text.`);
  }

  // CTI-011..CTI-016, CTI-192: three overflowing flat spaces share flat budget, closing line once, hidden count in warnings only
  const cfg = makeConfig(homeDir, [personal, alpha, beta], { tokenBudget: 200, l0Expand: false });
  const comp = compileGlobalL0(cfg, { homeDir });
  assert.equal(comp.ok, true);
  assert.ok(comp.output!.trimEnd().endsWith(CLOSING_LINE));
  assert.equal(comp.output!.split(CLOSING_LINE).length - 1, 1);
  assert.ok(comp.warnings.some((w) => w.includes('omitted')));
  // Count is never written in the index
  assert.ok(!/\d+ entries are not listed/.test(comp.output!));

  // CTI-020 & CTI-205: direct save is not blocked by listed overflow and says it is not in startup index now
  const mcp = new FaberMemoryMcpServer({ homeDir, cwd: tmp });
  const saveRes = mcp.handleToolCall('memory_propose', {
    action: 'create',
    source: 'user',
    user_quote: 'Remember zzz-last-rule for deployments',
    entry_id: 'zzz-last-rule',
    summary: 'Last rule in alphabetical order for deployments',
    type: 'rule',
    body: 'Always check staging first.',
  });
  const savePayload = JSON.parse(saveRes.content[0].text) as { status: string; tell_user: string };
  assert.equal(savePayload.status, 'saved');
  assert.ok(savePayload.tell_user.includes('not in the startup index'));
  assert.ok(savePayload.tell_user.includes('memory_search'));

  // CTI-021: direct save IS staged when pinned entries would overflow
  const pinnedOverflow = mcp.handleToolCall('memory_propose', {
    action: 'create',
    source: 'user',
    user_quote: 'Remember this huge pinned body rule',
    entry_id: 'huge-pinned',
    summary: 'Huge pinned body rule',
    type: 'rule',
    l0: 'body',
    body: 'X'.repeat(1200),
  });
  const stagedPayload = JSON.parse(pinnedOverflow.content[0].text) as { status: string; staged_reason: string };
  assert.equal(stagedPayload.status, 'staged');
  assert.equal(stagedPayload.staged_reason, 'l0_budget');

  // CTI-017 & CTI-018: 80% early warning when no tree, suppressed when tree exists
  const tmp2 = makeTempDir();
  const home2 = path.join(tmp2, 'home');
  const p2 = setupSpace(tmp2, 'personal', { isDefault: true });
  for (let i = 1; i <= 8; i++) {
    writeEntry(p2.path, `e-${i}`, `Entry ${i} with enough words to use around twenty tokens each.`);
  }
  // Check exact token usage to set budget so usage is ~85%
  const probeCfg = makeConfig(home2, [p2], { tokenBudget: 1500, l0Expand: false });
  const probe = compileGlobalL0(probeCfg, { homeDir: home2 });
  const tightBudget = Math.floor(probe.estimatedTokens / 0.85);
  const warnCfg = makeConfig(home2, [p2], { tokenBudget: tightBudget, l0Expand: false });
  const warnComp = compileGlobalL0(warnCfg, { homeDir: home2 });
  assert.ok(warnComp.warnings.some((w) => w.includes('faber-memory tree build')));

  // Adding a valid tree suppresses the 80% warning (CTI-018) and keeps flat mode (CTI-037)
  commitTree(p2.path, {
    formatVersion: 1,
    categories: [
      {
        slug: 'all',
        title: 'All',
        description: 'All entries.',
        members: Array.from({ length: 8 }, (_, i) => `e-${i + 1}`),
        fingerprint: '',
        origin: 'build',
      },
    ],
  });
  const noWarnComp = compileGlobalL0(warnCfg, { homeDir: home2 });
  assert.ok(!noWarnComp.warnings.some((w) => w.includes('nearly full')));
  assert.ok(!noWarnComp.output!.includes('### Categories'));
});

test('CTI-022, CTI-035, CTI-038..CTI-041, CTI-058, CTI-193: committed tree only, mixed spaces, compile --check, project index tree', () => {
  const tmp = makeTempDir();
  const homeDir = path.join(tmp, 'home');
  const personal = setupSpace(tmp, 'personal', { isDefault: true });
  const team = setupSpace(tmp, 'team');
  const acme = setupSpace(tmp, 'acme', { everywhere: false });

  for (let i = 1; i <= 10; i++) {
    writeEntry(personal.path, `p-${i}`, `Personal entry ${i} with descriptive text.`);
    writeEntry(team.path, `t-${i}`, `Team entry ${i} with descriptive text.`);
    writeEntry(acme.path, `a-${i}`, `Acme entry ${i} with descriptive text.`);
  }
  const teamTree: SummaryTree = {
    formatVersion: 1,
    categories: [
      { slug: 'eng', title: 'Engineering', description: 'Team engineering rules.', members: Array.from({ length: 10 }, (_, i) => `t-${i + 1}`), fingerprint: '', origin: 'build' },
    ],
  };
  commitTree(team.path, teamTree);
  // CTI-022: uncommitted edit to memory-tree.json is ignored
  fs.writeFileSync(path.join(team.path, TREE_FILENAME), '{"formatVersion":1,"categories":[{"slug":"uncommitted","title":"Uncommitted","description":"Ignored","members":["t-1"],"fingerprint":"","origin":"manual"}]}');

  // CTI-038: team has tree -> tree mode, personal has no tree -> flat mode
  const cfg = makeConfig(homeDir, [personal, team, acme], {
    tokenBudget: 200,
    projects: {
      'proj-a': { id: 'proj-a', enabledSpaces: ['acme'], lastFolders: [] },
    },
  });
  const comp = compileGlobalL0(cfg, { homeDir });
  assert.equal(comp.ok, true);
  assert.ok(comp.output!.includes('`cat:team:eng`'));
  assert.ok(!comp.output!.includes('uncommitted'));
  assert.ok(comp.output!.includes('`p-1`'));
  assert.ok(comp.output!.includes(TREE_GUIDANCE_LINE));

  // CTI-058: compile --check fails when committed tree changed after last compile
  commitTree(team.path, {
    formatVersion: 1,
    categories: [
      { slug: 'eng', title: 'Engineering V2', description: 'Updated engineering rules.', members: Array.from({ length: 10 }, (_, i) => `t-${i + 1}`), fingerprint: '', origin: 'build' },
    ],
  });
  const check = compileGlobalL0(cfg, { homeDir, checkOnly: true });
  assert.equal(check.ok, false);
  assert.ok(check.errors.some((e) => e.toLowerCase().includes('out of date')));

  // CTI-193: project index renders its own trees
  commitTree(acme.path, {
    formatVersion: 1,
    categories: [
      { slug: 'billing', title: 'Billing', description: 'Acme billing rules.', members: Array.from({ length: 10 }, (_, i) => `a-${i + 1}`), fingerprint: '', origin: 'build' },
    ],
  });
  const projComp = compileProjectIndex(cfg, 'proj-a', { budget: 80 });
  assert.equal(projComp.ok, true);
  assert.ok(projComp.output!.includes('`cat:acme:billing`'));
  assert.ok(!comp.output!.includes('cat:acme:'));
});

test('CTI-060..CTI-078, CTI-194, CTI-195: memory_get categories, memory_search categories & leaf paths', () => {
  const tmp = makeTempDir();
  const homeDir = path.join(tmp, 'home');
  const personal = setupSpace(tmp, 'personal', { isDefault: true });
  const team = setupSpace(tmp, 'team');
  const acme = setupSpace(tmp, 'acme', { everywhere: false });

  writeEntry(personal.path, 'deploy-rule', 'Personal deploy rule', 'line', 'rule', 'PERSONAL_BODY');
  writeEntry(team.path, 'deploy-rule', 'Team deploy rule', 'line', 'rule', 'TEAM_BODY');
  writeEntry(team.path, 'timeout-policy', 'Payment timeout policy', 'line', 'rule', 'TIMEOUT_BODY');
  writeEntry(acme.path, 'acme-rule', 'Acme secret rule', 'line', 'rule', 'ACME_BODY');

  commitTree(personal.path, {
    formatVersion: 1,
    categories: [
      { slug: 'general', title: 'General', description: 'Personal general rules.', members: ['deploy-rule'], fingerprint: '', origin: 'build' },
    ],
  });
  commitTree(team.path, {
    formatVersion: 1,
    categories: [
      { slug: 'general', title: 'General', description: 'Team general rules.', members: ['deploy-rule'], fingerprint: '', origin: 'build' },
      { slug: 'billing', title: 'Billing', description: 'Billing and penalty rules.', fingerprint: '', origin: 'build' },
      { slug: 'billing-timeouts', title: 'Timeouts', description: 'Payment timeout and penalty handling.', parent: 'billing', members: ['timeout-policy'], fingerprint: '', origin: 'build' },
    ],
  });
  commitTree(acme.path, {
    formatVersion: 1,
    categories: [
      { slug: 'billing', title: 'Acme Billing', description: 'Acme billing.', members: ['acme-rule'], fingerprint: '', origin: 'build' },
    ],
  });

  makeConfig(homeDir, [personal, team, acme]);
  const mcp = new FaberMemoryMcpServer({ homeDir, cwd: tmp });

  // CTI-060, CTI-061, CTI-062, CTI-063, CTI-064, CTI-065, CTI-194, CTI-195
  const getRes = mcp.handleToolCall('memory_get', {
    ids: [
      'cat:team:billing',
      'cat:team:billing-timeouts',
      'cat:team:general',
      'cat:personal:general',
      'cat:acme:billing', // inactive space -> not found (CTI-195)
      'cat:team:unknown', // unknown -> not found (CTI-065)
      'timeout-policy', // mixed entry + category (CTI-064)
    ],
  });
  const getPayload = JSON.parse(getRes.content[0].text) as {
    entries: { id: string; body: string }[];
    categories: { id: string; kind: string; path: string[]; lines: string[]; text: string }[];
    not_found: string[];
  };
  assert.equal(getPayload.entries.length, 1);
  assert.equal(getPayload.entries[0].id, 'timeout-policy');
  assert.equal(getPayload.categories.length, 4);
  assert.ok(getPayload.not_found.includes('cat:acme:billing'));
  assert.ok(getPayload.not_found.includes('cat:team:unknown'));

  const leafView = getPayload.categories.find((c) => c.id === 'cat:team:billing-timeouts')!;
  assert.equal(leafView.kind, 'leaf');
  assert.deepEqual(leafView.path, ['Billing', 'Timeouts']);
  assert.ok(!leafView.text.includes('TIMEOUT_BODY')); // CTI-062: no bodies

  // CTI-194: colliding member across active spaces is space-qualified
  const teamGen = getPayload.categories.find((c) => c.id === 'cat:team:general')!;
  assert.ok(teamGen.text.includes('`team:deploy-rule`'));

  // CTI-068..CTI-078: memory_search returns categories separately, not in total_matches, entry results carry `in`
  const searchRes = mcp.handleToolCall('memory_search', { query: 'penalty timeout' });
  const searchPayload = JSON.parse(searchRes.content[0].text) as {
    results: { id: string; in?: string[]; body?: string }[];
    categories?: { id: string; title: string }[];
    total_matches: number;
  };
  assert.ok(searchPayload.categories && searchPayload.categories.length > 0);
  assert.ok(searchPayload.categories.some((c) => c.id === 'cat:team:billing-timeouts'));
  assert.equal(searchPayload.total_matches, searchPayload.results.length); // CTI-075
  const tp = searchPayload.results.find((r) => r.id === 'timeout-policy')!;
  assert.deepEqual(tp.in, ['Billing > Timeouts']); // CTI-078
  assert.equal(tp.body, 'TIMEOUT_BODY'); // CTI-070: short body still inlined

  // CTI-071: empty query shows no categories
  const emptyRes = JSON.parse(mcp.handleToolCall('memory_search', { query: '' }).content[0].text) as { categories?: unknown[] };
  assert.equal(emptyRes.categories, undefined);

  // CTI-072, CTI-073, CTI-074: space filter, project scope, type filter
  const personalOnly = JSON.parse(mcp.handleToolCall('memory_search', { query: 'general', space: 'personal' }).content[0].text) as { categories?: { id: string }[] };
  assert.ok(personalOnly.categories?.every((c) => c.id.startsWith('cat:personal:')));

  const projOnly = JSON.parse(mcp.handleToolCall('memory_search', { query: 'penalty', scope: 'project' }).content[0].text) as { categories?: unknown[] };
  assert.equal(projOnly.categories, undefined);

  const typeOnly = JSON.parse(mcp.handleToolCall('memory_search', { query: 'penalty', type: 'rule' }).content[0].text) as { categories?: unknown[] };
  assert.equal(typeOnly.categories, undefined);
});

test('CTI-171..CTI-176, CTI-183: config validation in compile', () => {
  const tmp = makeTempDir();
  const homeDir = path.join(tmp, 'home');
  const personal = setupSpace(tmp, 'personal', { isDefault: true });
  writeEntry(personal.path, 'r1', 'Simple rule.');

  // Out-of-range treeBudget (CTI-172)
  const badBudget = makeConfig(homeDir, [personal], { treeBudget: 5000 });
  const r1 = compileGlobalL0(badBudget, { homeDir });
  assert.equal(r1.ok, false);
  assert.ok(r1.errors.some((e) => e.includes('treeBudget')));

  // Out-of-range leafBudget (CTI-173)
  const badLeaf = makeConfig(homeDir, [personal], { leafBudget: 100 });
  const r2 = compileGlobalL0(badLeaf, { homeDir });
  assert.equal(r2.ok, false);
  assert.ok(r2.errors.some((e) => e.includes('leafBudget')));

  // Unknown client name (CTI-175)
  const badClient = makeConfig(homeDir, [personal], { treeClient: 'nonexistent-cli' });
  const r3 = compileGlobalL0(badClient, { homeDir });
  assert.equal(r3.ok, false);
  assert.ok(r3.errors.some((e) => e.includes('nonexistent-cli')));

  // Malformed treeClients (CTI-183)
  const badDefs = makeConfig(homeDir, [personal], { treeClients: [{ name: 'broken', command: '' }] });
  const r4 = compileGlobalL0(badDefs, { homeDir });
  assert.equal(r4.ok, false);
  assert.ok(r4.errors.some((e) => e.includes('broken')));

  // Supported client not installed does NOT fail compile (CTI-176)
  const okClient = makeConfig(homeDir, [personal], { treeClient: 'codex' });
  const r5 = compileGlobalL0(okClient, { homeDir });
  assert.equal(r5.ok, true);
});
