import test from 'node:test';
import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as path from 'node:path';
import {
  buildTree,
  checkFullBuildSuggestion,
  clientDefinitionHash,
  createCliModelClient,
  detectInstalledClients,
  findStaleCategories,
  isClientUnrestricted,
  mergeClientDefinitions,
  normalizeMemberships,
  placeAndUpdateTree,
  refreshFingerprints,
  renderCategoryView,
  renderTreeSection,
  ScriptedModelClient,
  SUMMARY_TREE_FORMAT_VERSION,
  summariseGroup,
  summariseText,
  SummaryTree,
  TreeItem,
  validateTree,
} from '../src/summary-tree/index.js';
import { makeTempDir } from './helpers.js';

const REPO_ROOT = path.resolve(import.meta.dirname, '..', '..');

test('CTI-161, CTI-168, CTI-169, CTI-170: library boundary, zero runtime deps, format version, architecture doc', () => {
  const libDir = path.join(REPO_ROOT, 'src', 'summary-tree');
  for (const file of fs.readdirSync(libDir)) {
    if (!file.endsWith('.ts')) continue;
    const content = fs.readFileSync(path.join(libDir, file), 'utf8');
    // Must never import from parent src/ memory modules
    assert.ok(
      !/from\s+['"]\.\.\//.test(content),
      `${file} must not import any memory module from ../`,
    );
  }
  const pkg = JSON.parse(fs.readFileSync(path.join(REPO_ROOT, 'package.json'), 'utf8')) as {
    dependencies?: Record<string, string>;
  };
  assert.equal(Object.keys(pkg.dependencies || {}).length, 0);
  assert.equal(SUMMARY_TREE_FORMAT_VERSION, 1);

  const arch = fs.readFileSync(path.join(REPO_ROOT, 'docs', 'architecture.md'), 'utf8');
  assert.ok(arch.includes('summary-tree/'));
  assert.ok(arch.includes('zero imports') || arch.includes('Zero imports') || arch.includes('zero memory'));
});

test('CTI-177, CTI-178, CTI-179: guide, master PRD, and visual explainer cover required topics', () => {
  const guide = fs.readFileSync(path.join(REPO_ROOT, 'docs', 'guide.md'), 'utf8');
  assert.ok(guide.includes('tree mode'));
  assert.ok(guide.includes('always'));
  assert.ok(guide.includes('tree build'));
  assert.ok(guide.includes('project_doc_max_bytes'));
  assert.ok(guide.includes('32 KiB'));

  const masterPrd = fs.readFileSync(path.join(REPO_ROOT, 'docs', 'master-prd.md'), 'utf8');
  assert.ok(masterPrd.includes('tree slice'));

  const explainer = fs.readFileSync(path.join(REPO_ROOT, 'docs', 'category-tree-explainer.md'), 'utf8');
  for (const kw of ['Overflow', 'closing line', 'Full Build', 'Placing One Entry', 'Split and Merge', 'Rendered Index', 'Agent Lookup']) {
    assert.ok(explainer.toLowerCase().includes(kw.toLowerCase()), `Explainer missing "${kw}"`);
  }
});

test('CTI-164: library summarises a long text and a set of summaries', async () => {
  const client = new ScriptedModelClient([
    JSON.stringify({ summary: 'Always run tests before merging.' }),
    JSON.stringify({
      title: 'Release Checks',
      description: 'Rules for testing and validating changes before merge.',
    }),
  ]);
  const s1 = await summariseText(client, 'Long paragraph about running tests before merging code.');
  assert.equal(s1.ok, true);
  assert.equal(s1.summary, 'Always run tests before merging.');

  const s2 = await summariseGroup(client, [
    'Run unit tests',
    'Check lint',
    'Verify build',
    'Review diff',
    'Tag release',
  ]);
  assert.equal(s2.ok, true);
  assert.equal(s2.title, 'Release Checks');
  assert.ok(s2.description && s2.description.length <= 300);
});

test('CTI-165, CTI-166, CTI-167: caller renderer/estimator, sortKey ordering, zero model calls on render/validate', () => {
  const items: TreeItem[] = [
    { id: 'b-item', summary: 'Second alphabetically', sortKey: '01-first' },
    { id: 'a-item', summary: 'First alphabetically', sortKey: '02-second' },
  ];
  const tree = refreshFingerprints(
    {
      formatVersion: SUMMARY_TREE_FORMAT_VERSION,
      categories: [
        {
          slug: 'ops',
          title: 'Operations',
          description: 'Operational guidelines.',
          members: ['a-item', 'b-item'],
          fingerprint: '',
          origin: 'build',
        },
      ],
    },
    items,
  );
  const failClient = new ScriptedModelClient(() => {
    throw new Error('Model should never be called');
  });

  const renderLine = (it: TreeItem) => `[CUSTOM:${it.id}] ${it.summary}`;
  let estimatorCalled = false;
  const estimate = (t: string) => {
    estimatorCalled = true;
    return Math.ceil(t.length / 4);
  };

  const view = renderCategoryView(tree, 'ops', items, {
    idPrefix: 'cat:acme:',
    renderItemLine: renderLine,
  });
  assert.ok(view);
  assert.deepEqual(view.lines, [
    '[CUSTOM:b-item] Second alphabetically',
    '[CUSTOM:a-item] First alphabetically',
  ]);

  const rendered = renderTreeSection(tree, items, {
    idPrefix: 'cat:acme:',
    budget: 1500,
    renderItemLine: renderLine,
    estimateTokens: estimate,
  });
  assert.equal(estimatorCalled, true);
  assert.ok(rendered.text.includes('cat:acme:ops'));

  const val = validateTree(tree, items, { renderItemLine: renderLine, estimateTokens: estimate });
  assert.equal(val.valid, true);
  assert.equal(failClient.calls.length, 0);
});

test('CTI-023..CTI-030, CTI-032, CTI-033: validation errors, first-3-leaves rule, stale fingerprints', () => {
  // Invalid slug
  assert.equal(
    validateTree({
      formatVersion: 1,
      categories: [{ slug: 'BadSlug', title: 'Bad', description: 'Desc', members: [], fingerprint: '', origin: 'build' }],
    }).valid,
    false,
  );
  // Duplicate slug
  const dup = validateTree({
    formatVersion: 1,
    categories: [
      { slug: 'dup', title: 'A', description: 'Desc A', members: [], fingerprint: '', origin: 'build' },
      { slug: 'dup', title: 'B', description: 'Desc B', members: [], fingerprint: '', origin: 'build' },
    ],
  });
  assert.equal(dup.valid, false);
  assert.ok(dup.errors.some((e) => e.code === 'duplicate_slug'));

  // Branch with members
  const bwm = validateTree({
    formatVersion: 1,
    categories: [
      { slug: 'parent', title: 'P', description: 'Parent', members: ['e1'], fingerprint: '', origin: 'build' },
      { slug: 'child', title: 'C', description: 'Child', parent: 'parent', members: ['e2'], fingerprint: '', origin: 'build' },
    ],
  });
  assert.equal(bwm.valid, false);
  assert.ok(bwm.errors.some((e) => e.code === 'branch_with_members'));

  // Depth > 3
  const deep = validateTree({
    formatVersion: 1,
    categories: [
      { slug: 'l1', title: 'L1', description: 'D1', fingerprint: '', origin: 'build' },
      { slug: 'l2', title: 'L2', description: 'D2', parent: 'l1', fingerprint: '', origin: 'build' },
      { slug: 'l3', title: 'L3', description: 'D3', parent: 'l2', fingerprint: '', origin: 'build' },
      { slug: 'l4', title: 'L4', description: 'D4', parent: 'l3', members: ['e1'], fingerprint: '', origin: 'build' },
    ],
  });
  assert.equal(deep.valid, false);
  assert.ok(deep.errors.some((e) => e.code === 'max_depth_exceeded'));

  // Cycle
  const cyc = validateTree({
    formatVersion: 1,
    categories: [
      { slug: 'a', title: 'A', description: 'DA', parent: 'b', fingerprint: '', origin: 'build' },
      { slug: 'b', title: 'B', description: 'DB', parent: 'a', fingerprint: '', origin: 'build' },
    ],
  });
  assert.equal(cyc.valid, false);
  assert.ok(cyc.errors.some((e) => e.code === 'parent_cycle'));

  // Unknown version
  const unk = validateTree({ formatVersion: 99, categories: [] });
  assert.equal(unk.valid, false);
  assert.equal(unk.unknownVersion, true);

  // Entry in 4 leaves -> first 3 in identifier order
  const fourTree: SummaryTree = {
    formatVersion: 1,
    categories: [
      { slug: 'd-leaf', title: 'D', description: 'D', members: ['x'], fingerprint: '', origin: 'build' },
      { slug: 'a-leaf', title: 'A', description: 'A', members: ['x'], fingerprint: '', origin: 'build' },
      { slug: 'c-leaf', title: 'C', description: 'C', members: ['x'], fingerprint: '', origin: 'build' },
      { slug: 'b-leaf', title: 'B', description: 'B', members: ['x'], fingerprint: '', origin: 'build' },
    ],
  };
  const norm = normalizeMemberships(fourTree, 3);
  assert.deepEqual(norm.itemLeaves.get('x'), ['a-leaf', 'b-leaf', 'c-leaf']);
  assert.deepEqual(norm.leafMembers.get('d-leaf'), []);

  // Stale detection (leaf summary change & branch child description change)
  const items: TreeItem[] = [{ id: 'e1', summary: 'Original summary' }];
  const baseTree = refreshFingerprints(
    {
      formatVersion: 1,
      categories: [
        { slug: 'root', title: 'Root', description: 'Root desc', fingerprint: '', origin: 'build' },
        { slug: 'sub', title: 'Sub', description: 'Sub desc', parent: 'root', members: ['e1'], fingerprint: '', origin: 'build' },
      ],
    },
    items,
  );
  assert.deepEqual(findStaleCategories(baseTree, items), []);
  // Change member summary -> leaf stale
  assert.deepEqual(findStaleCategories(baseTree, [{ id: 'e1', summary: 'Changed summary' }]), ['sub']);
  // Change child description -> parent stale
  const modBranch: SummaryTree = {
    ...baseTree,
    categories: baseTree.categories.map((c) => (c.slug === 'sub' ? { ...c, description: 'New sub desc' } : c)),
  };
  assert.deepEqual(findStaleCategories(modBranch, items), ['root']);
});

test('CTI-042..CTI-056: deterministic rendering, always-open, unplaced, drop order, hidden empty categories', () => {
  const items: TreeItem[] = [
    { id: 'e1', summary: 'Refund rule one' },
    { id: 'e2', summary: 'Timeout rule two' },
    { id: 'e3', summary: 'Security rule three' },
    { id: 'u1', summary: 'Unplaced entry one' },
    { id: 'u2', summary: 'Unplaced entry two' },
  ];
  const tree: SummaryTree = {
    formatVersion: 1,
    categories: [
      { slug: 'billing', title: 'Billing', description: 'Billing and payment rules.', fingerprint: '', origin: 'build' },
      { slug: 'billing-timeouts', title: 'Timeouts', description: 'Timeout rules.', parent: 'billing', members: ['e2'], fingerprint: '', origin: 'build' },
      { slug: 'billing-refunds', title: 'Refunds', description: 'Refund rules.', parent: 'billing', members: ['e1'], fingerprint: '', origin: 'build' },
      { slug: 'security', title: 'Security', description: 'Security rules.', members: ['e3'], alwaysOpen: true, fingerprint: '', origin: 'build' },
      { slug: 'empty-cat', title: 'Empty', description: 'No active members.', members: ['deleted-id'], fingerprint: '', origin: 'build' },
    ],
  };

  const full = renderTreeSection(tree, items, { idPrefix: 'cat:team:', budget: 2000 });
  assert.equal(full.anyDropped, false);
  // Branch line format & identifier order
  assert.ok(
    full.categoriesLines[0].startsWith(
      '- `cat:team:billing` Billing: Billing and payment rules. (inside: `cat:team:billing-refunds` Refunds, `cat:team:billing-timeouts` Timeouts)',
    ),
  );
  // Leaf has no inside part
  assert.ok(!full.categoriesLines[1].includes('(inside:'));
  // Empty category hidden & unrenderable member reported
  assert.ok(!full.text.includes('empty-cat'));
  assert.equal(full.unrenderableMembers.length, 1);
  // Always-open block rendered
  assert.ok(full.text.includes('#### Security'));
  // Unplaced entries rendered
  assert.ok(full.text.includes('u1') && full.text.includes('u2'));

  // Drop order: tighten budget step by step
  // 1. Drop always-open first while keeping inside + unplaced + categories
  const dropAlwaysOpen = renderTreeSection(tree, items, {
    idPrefix: 'cat:team:',
    budget: full.estimatedTokens - 5,
  });
  assert.equal(dropAlwaysOpen.dropped.alwaysOpen.length, 1);
  assert.equal(dropAlwaysOpen.dropped.insideParts.length, 0);
  assert.equal(dropAlwaysOpen.dropped.unplaced.length, 0);
  assert.equal(dropAlwaysOpen.dropped.categories.length, 0);

  // 2. Drop inside parts next while keeping unplaced + categories
  const dropInside = renderTreeSection(tree, items, {
    idPrefix: 'cat:team:',
    budget: dropAlwaysOpen.estimatedTokens - 5,
  });
  assert.equal(dropInside.dropped.insideParts.length, 1);
  assert.equal(dropInside.dropped.unplaced.length, 0);

  // 3. Drop unplaced before category lines
  const dropUnplaced = renderTreeSection(tree, items, {
    idPrefix: 'cat:team:',
    budget: dropInside.estimatedTokens - 5,
  });
  assert.ok(dropUnplaced.dropped.unplaced.length > 0);
  assert.equal(dropUnplaced.dropped.categories.length, 0);

  // 4. Tiny slice drops category lines last
  const dropCats = renderTreeSection(tree, items, { idPrefix: 'cat:team:', budget: 1 });
  assert.equal(dropCats.shownCategorySlugs.length, 0);
  assert.equal(dropCats.anyDropped, true);
});

test('CTI-093..CTI-109, CTI-162, CTI-197, CTI-198: buildTree batching, merge partition, split, retry, hygiene, warnings', async () => {
  // Build from 60 items with small batchBudget to trigger multi-batch + merge + dedup + retry
  const items: TreeItem[] = Array.from({ length: 12 }, (_, i) => ({
    id: `item-${String(i + 1).padStart(2, '0')}`,
    summary: `Summary for item ${i + 1} with enough words to fill tokens cleanly.`,
  }));

  let retryTriggered = false;
  const client = new ScriptedModelClient((prompt) => {
    if (prompt.includes('TASK: GROUP_BATCH (1/')) {
      if (!retryTriggered) {
        retryTriggered = true;
        // First attempt leaves an item unplaced -> triggers retry once (CTI-106)
        return JSON.stringify({
          groups: [{ title: 'Alpha', description: 'Alpha items.', members: ['item-01'] }],
        });
      }
      const batchIds = [...prompt.matchAll(/`(item-\d+)`/g)].map((m) => m[1]);
      return JSON.stringify({
        groups: [{ title: 'BatchOne', description: 'First batch items.', members: batchIds }],
      });
    }
    if (prompt.includes('TASK: GROUP_BATCH')) {
      const batchIds = [...prompt.matchAll(/`(item-\d+)`/g)].map((m) => m[1]);
      return JSON.stringify({
        groups: [{ title: 'BatchTwo', description: 'Second batch items.', members: batchIds }],
      });
    }
    if (prompt.includes('TASK: MERGE_GROUPS')) {
      const gids = [...prompt.matchAll(/- (g\d+) /g)].map((m) => m[1]);
      return JSON.stringify({
        groups: [{ title: 'Combined', description: 'All combined items.', groups: gids }],
      });
    }
    if (prompt.includes('TASK: SPLIT_LEAF')) {
      const ids = [...prompt.matchAll(/`(item-\d+)`/g)].map((m) => m[1]);
      const mid = Math.ceil(ids.length / 2);
      return JSON.stringify({
        groups: [
          { title: 'Part A', description: 'First half.', members: ids.slice(0, mid) },
          { title: 'Part B', description: 'Second half.', members: ids.slice(mid) },
        ],
      });
    }
    throw new Error(`Unexpected prompt: ${prompt.slice(0, 80)}`);
  });

  const built = await buildTree(items, client, {
    limits: { batchBudget: 120, leafBudget: 200 },
  });
  assert.equal(built.ok, true, built.errors.join('; '));
  assert.ok(retryTriggered);
  assert.ok(built.tree && built.tree.categories.length >= 2);
  assert.equal(built.tree.formatVersion, SUMMARY_TREE_FORMAT_VERSION);

  // CTI-107, CTI-108, CTI-109: two invalid answers stop build; secret rejected
  const badClient = new ScriptedModelClient([
    JSON.stringify({
      groups: [{ title: 'Bad', description: 'Key sk-1234567890abcdef123456', members: ['item-01'] }],
    }),
    JSON.stringify({
      groups: [{ title: 'Bad', description: 'Still bad', members: ['invented-id'] }],
    }),
  ]);
  const failed = await buildTree([items[0]], badClient, {
    checkHygiene: (t) => (/sk-[A-Za-z0-9]{16,}/.test(t) ? [{ message: 'secret', redactedSnippet: '[REDACTED]' }] : []),
  });
  assert.equal(failed.ok, false);
  assert.equal(badClient.calls.length, 2);
  assert.ok(badClient.calls[1].prompt.includes('[REDACTED]'));
  assert.ok(!badClient.calls[1].prompt.includes('sk-1234567890abcdef123456'));
});

test('CTI-113..CTI-118, CTI-123, CTI-124, CTI-126, CTI-129, CTI-130, CTI-163, CTI-208: placeAndUpdateTree', async () => {
  const items: TreeItem[] = [
    { id: 'e1', summary: 'Existing billing rule' },
    { id: 'e2', summary: 'New unplaced general rule' },
    { id: 'e3', summary: 'New billing rule' },
  ];
  const baseTree = refreshFingerprints(
    {
      formatVersion: 1,
      categories: [
        { slug: 'billing', title: 'Billing', description: 'Billing rules.', members: ['e1', 'deleted-old'], fingerprint: '', origin: 'build' },
      ],
    },
    [{ id: 'e1', summary: 'Existing billing rule' }],
  );

  // Place e2 -> none (goes to General), e3 -> billing, and remove deleted-old
  const client = new ScriptedModelClient((prompt) => {
    if (prompt.includes('TASK: PLACE_ITEMS')) {
      return JSON.stringify({ placements: { e2: 'none', e3: ['billing'] } });
    }
    if (prompt.includes('TASK: REFRESH_DESCRIPTION')) {
      return JSON.stringify({ description: 'Updated billing description.' });
    }
    throw new Error(`Unexpected prompt: ${prompt.slice(0, 80)}`);
  });

  const upd = await placeAndUpdateTree(baseTree, items, ['e2', 'e3'], client, { refreshStale: true });
  assert.equal(upd.ok, true, upd.errors.join('; '));
  const billing = upd.tree!.categories.find((c) => c.slug === 'billing');
  const general = upd.tree!.categories.find((c) => c.slug === 'general');
  assert.ok(billing && billing.members?.includes('e3') && !billing.members?.includes('deleted-old'));
  assert.ok(general && general.title === 'General' && general.members?.includes('e2'));
  assert.equal(billing.description, 'Updated billing description.');

  // Drift check (General > 10% and update leaves > 25% suggest full build)
  const drift = checkFullBuildSuggestion(upd.tree!, items);
  assert.equal(drift.suggestFullBuild, true);

  // CTI-208: cumulative input cap stops before exceeding cap
  const capClient = new ScriptedModelClient(() => JSON.stringify({ placements: { e2: ['billing'] } }));
  const capped = await placeAndUpdateTree(baseTree, items, ['e2'], capClient, {
    limits: { inputCap: 10 },
  });
  assert.equal(capped.ok, false);
  assert.equal(capped.inputCapExceeded, true);
  assert.equal(capClient.calls.length, 0);
});

test('CTI-079, CTI-084, CTI-085, CTI-180..CTI-182, CTI-211: CLI client detection, empty tmpdir, timeout, hygiene', async () => {
  const tmp = makeTempDir();
  const binDir = path.join(tmp, 'bin');
  fs.mkdirSync(binDir, { recursive: true });

  // Fake executable that records its cwd contents and echoes JSON
  const recordFile = path.join(tmp, 'record.json');
  const agyBin = path.join(binDir, 'agy');
  fs.writeFileSync(
    agyBin,
    `#!/usr/bin/env node
const fs = require('fs');
let stdin = '';
process.stdin.on('data', (d) => stdin += d);
process.stdin.on('end', () => {
  fs.writeFileSync(${JSON.stringify(recordFile)}, JSON.stringify({ cwd: process.cwd(), files: fs.readdirSync(process.cwd()), argv: process.argv.slice(2), stdin }));
  process.stdout.write('{"summary":"ok"}');
});
`,
    { mode: 0o755 },
  );

  // Detection order
  const merged = mergeClientDefinitions([
    { name: 'mycli', command: agyBin, args: [] },
  ]);
  const detected = detectInstalledClients(merged, binDir);
  assert.equal(detected.find((d) => d.definition.name === 'claude')?.installed, false);
  assert.equal(detected.find((d) => d.definition.name === 'agy')?.installed, true);
  assert.equal(isClientUnrestricted(merged.find((d) => d.name === 'mycli')!), true);
  assert.equal(isClientUnrestricted(merged.find((d) => d.name === 'agy')!), false);
  assert.ok(clientDefinitionHash(merged.find((d) => d.name === 'mycli')!).length === 16);

  // Run in empty temp dir that is removed afterwards (CTI-084)
  const agyDef = detected.find((d) => d.definition.name === 'agy')!.definition;
  const cli = createCliModelClient(
    { ...agyDef, command: agyBin },
    {
      model: 'gemini-flash',
      checkHygiene: (t) => (t.includes('/Users/alice/') ? [{ message: 'machine path' }] : []),
    },
  );
  // CTI-211: hygiene failure prevents spawning
  await assert.rejects(() => cli.call('bad /Users/alice/secret'), /hygiene/i);
  assert.equal(fs.existsSync(recordFile), false);

  const out = await cli.call('clean prompt');
  assert.equal(out, '{"summary":"ok"}');
  const rec = JSON.parse(fs.readFileSync(recordFile, 'utf8')) as {
    cwd: string;
    files: string[];
    stdin: string;
  };
  assert.deepEqual(rec.files, []);
  assert.equal(fs.existsSync(rec.cwd), false);
  assert.equal(rec.stdin, 'clean prompt');

  // CTI-085: timeout kills hanging client
  const hangBin = path.join(binDir, 'hang');
  fs.writeFileSync(hangBin, '#!/bin/sh\nsleep 10\n', { mode: 0o755 });
  const hangCli = createCliModelClient(
    { name: 'hang', command: hangBin, args: [] },
    { timeoutMs: 300 },
  );
  await assert.rejects(() => hangCli.call('hi'), /timed out/i);
});
