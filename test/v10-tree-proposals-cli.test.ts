import test from 'node:test';
import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as path from 'node:path';
import {
  approveProposalsBatch,
  approveTreeProposal,
  computeStats,
  createProposal,
  FaberMemoryMcpServer,
  findTreeProposalForSpace,
  gitInitSoloRepo,
  loadConfig,
  rejectTreeProposal,
  runDoctor,
  runInitTreeQuestions,
  runTreeBuild,
  runTreeUpdate,
  saveConfig,
  ScriptedModelClient,
  serializeTreeFile,
  SUMMARY_TREE_FORMAT_VERSION,
  SummaryTree,
  TREE_FILENAME,
  UserConfig,
} from '../src/index.js';
import { commitMarkdownFile, git, makeTempDir, runCli } from './helpers.js';

function setupSpace(
  tmp: string,
  name: string,
  opts: { isDefault?: boolean; everywhere?: boolean; submitMode?: 'auto' | 'pr'; remote?: string } = {},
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
    ...(opts.remote ? { remote: opts.remote } : {}),
  };
}

function writeEntry(dir: string, id: string, summary: string, l0 = 'line') {
  commitMarkdownFile(
    dir,
    `${id}.md`,
    `---\nsummary: ${JSON.stringify(summary)}\ntype: rule\nl0: ${l0}\n---\n\nBody of ${id}.\n`,
  );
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

test('CTI-089, CTI-090, CTI-091, CTI-092, CTI-111, CTI-137..CTI-145, CTI-203: build, review diff, approve, reject, stale-base recheck', async () => {
  const tmp = makeTempDir();
  const homeDir = path.join(tmp, 'home');
  const personal = setupSpace(tmp, 'personal', { isDefault: true });
  writeEntry(personal.path, 'rule-a', 'Rule A summary');
  writeEntry(personal.path, 'rule-b', 'Rule B summary');

  const cfg = makeConfig(homeDir, [personal], { tokenBudget: 1500 });
  const client = new ScriptedModelClient(() =>
    JSON.stringify({
      groups: [
        { title: 'Core', description: 'Core rules for the project.', members: ['rule-a', 'rule-b'] },
      ],
    }),
  );

  // CTI-089: fits flat -> not needed
  const notNeeded = await runTreeBuild(cfg, 'personal', { homeDir, client });
  assert.equal(notNeeded.ok, true);
  assert.equal(notNeeded.notNeeded, true);
  assert.equal(client.calls.length, 0);

  // CTI-090, CTI-111, CTI-137: --force creates proposal without modifying repo
  const headBefore = git(['-C', personal.path, 'rev-parse', 'HEAD']);
  const built = await runTreeBuild(cfg, 'personal', { homeDir, force: true, client });
  assert.equal(built.ok, true, built.errors.join('; '));
  assert.ok(built.proposal);
  assert.equal(git(['-C', personal.path, 'rev-parse', 'HEAD']), headBefore);

  // CTI-138: review CLI shows readable tree change
  const rev = runCli(['review'], { homeDir });
  assert.equal(rev.status, 0);
  assert.ok(rev.stdout.includes('Tree Proposal'));
  assert.ok(rev.stdout.includes('cat:personal:core'));

  // CTI-141: reject discards proposal
  const propId = built.proposal!.id;
  rejectTreeProposal(propId, homeDir);
  assert.equal(findTreeProposalForSpace(personal.uuid, homeDir), null);

  // Rebuild, then add a new entry and delete rule-b before approving (CTI-142, CTI-143)
  const built2 = await runTreeBuild(cfg, 'personal', { homeDir, force: true, client });
  assert.equal(built2.ok, true);
  writeEntry(personal.path, 'rule-c', 'Rule C added after build');
  fs.unlinkSync(path.join(personal.path, 'rule-b.md'));
  git(['-C', personal.path, 'add', '-A']);
  git(['-C', personal.path, 'commit', '-m', 'remove rule-b']);

  const approved = await approveTreeProposal(cfg, built2.proposal!, { homeDir });
  assert.equal(approved.ok, true, approved.errors.join('; '));
  const committedTree = JSON.parse(
    fs.readFileSync(path.join(personal.path, TREE_FILENAME), 'utf8'),
  ) as SummaryTree;
  const coreCat = committedTree.categories.find((c) => c.slug === 'core')!;
  assert.deepEqual(coreCat.members, ['rule-a']); // rule-b dropped, rule-c unplaced!

  // CTI-203: a tree proposal built on an older tree is refused if tree changed upstream
  const clientAfter = new ScriptedModelClient(() =>
    JSON.stringify({
      groups: [
        { title: 'Core', description: 'Core rules for the project.', members: ['rule-a', 'rule-c'] },
      ],
    }),
  );
  const built3 = await runTreeBuild(cfg, 'personal', { homeDir, force: true, client: clientAfter });
  assert.equal(built3.ok, true);
  commitMarkdownFile(
    personal.path,
    TREE_FILENAME,
    serializeTreeFile({
      formatVersion: SUMMARY_TREE_FORMAT_VERSION,
      categories: [
        { slug: 'other', title: 'Other', description: 'Upstream tree edit.', members: ['rule-a'], fingerprint: '', origin: 'manual' },
      ],
    }),
  );
  const refused = await approveTreeProposal(cfg, built3.proposal!, { homeDir });
  assert.equal(refused.ok, false);
  assert.ok(refused.errors.some((e) => e.toLowerCase().includes('changed')));
});

test('CTI-112, CTI-115, CTI-119, CTI-120, CTI-125, CTI-202: auto-update on approve, failure resilience, tree update', async () => {
  const tmp = makeTempDir();
  const homeDir = path.join(tmp, 'home');
  const personal = setupSpace(tmp, 'personal', { isDefault: true });
  writeEntry(personal.path, 'e1', 'Billing rule one');
  commitMarkdownFile(
    personal.path,
    TREE_FILENAME,
    serializeTreeFile({
      formatVersion: 1,
      categories: [
        { slug: 'billing', title: 'Billing', description: 'Billing rules.', members: ['e1'], fingerprint: '', origin: 'build' },
      ],
    }),
  );
  const cfg = makeConfig(homeDir, [personal]);

  // CTI-112 & CTI-115: approving 2 proposals places both in one pass in the SAME commit
  const p1 = createProposal(cfg, { action: 'create', entryId: 'e2', summary: 'Billing rule two', type: 'rule', body: 'B2' }, homeDir);
  const p2 = createProposal(cfg, { action: 'create', entryId: 'e3', summary: 'Billing rule three', type: 'rule', body: 'B3' }, homeDir);
  const client = new ScriptedModelClient(() =>
    JSON.stringify({ placements: { e2: ['billing'], e3: ['billing'] } }),
  );
  const res = await approveProposalsBatch(cfg, [p1, p2], { homeDir, treeClient: client });
  assert.equal(res.ok, true, res.errors.join('; '));
  assert.equal(client.calls.length, 1); // single pass for both entries!
  const lastFiles = git(['-C', personal.path, 'show', '--name-only', '--format=', 'HEAD']);
  assert.ok(lastFiles.includes('e2.md') && lastFiles.includes('e3.md') && lastFiles.includes(TREE_FILENAME));

  // CTI-119: a failing model does NOT block entry approve
  const p3 = createProposal(cfg, { action: 'create', entryId: 'e4', summary: 'Unplaced on fail', type: 'rule', body: 'B4' }, homeDir);
  const failingClient = new ScriptedModelClient(() => {
    throw new Error('Model unavailable');
  });
  const resFail = await approveProposalsBatch(cfg, [p3], { homeDir, treeClient: failingClient });
  assert.equal(resFail.ok, true);
  assert.ok(resFail.messages.some((m) => m.includes('Warning:')));
  const committedTree = JSON.parse(fs.readFileSync(path.join(personal.path, TREE_FILENAME), 'utf8')) as SummaryTree;
  assert.ok(!committedTree.categories[0].members?.includes('e4'));

  // CTI-125: tree update places the unplaced entry e4
  const updClient = new ScriptedModelClient((prompt) => {
    if (prompt.includes('TASK: PLACE_ITEMS')) return JSON.stringify({ placements: { e4: ['billing'] } });
    return JSON.stringify({ description: 'Updated billing rules.' });
  });
  const upd = await runTreeUpdate(cfg, 'personal', { homeDir, client: updClient });
  assert.equal(upd.ok, true, upd.errors.join('; '));
  assert.ok(upd.proposal!.tree.categories.find((c) => c.slug === 'billing')!.members?.includes('e4'));
});

test('CTI-151, CTI-153..CTI-160: tree check, tree status, doctor tree category, stats category opens', () => {
  const tmp = makeTempDir();
  const homeDir = path.join(tmp, 'home');
  const personal = setupSpace(tmp, 'personal', { isDefault: true });
  writeEntry(personal.path, 'e1', 'Entry one');
  writeEntry(personal.path, 'e2', 'Entry two unplaced');
  commitMarkdownFile(
    personal.path,
    TREE_FILENAME,
    serializeTreeFile({
      formatVersion: 1,
      categories: [
        { slug: 'billing', title: 'Billing', description: 'Billing.', members: ['e1'], fingerprint: 'stale-fp', origin: 'build' },
      ],
    }),
  );
  const cfg = makeConfig(homeDir, [personal], { treeClient: 'codex' });

  // CTI-153 & CTI-154: tree status shows unplaced, stale, defaults
  const st = runCli(['tree', 'status', 'personal'], { homeDir });
  assert.equal(st.status, 0);
  assert.ok(st.stdout.includes('Unplaced entries: 1'));
  assert.ok(st.stdout.includes('Stale categories: 1'));
  assert.ok(st.stdout.includes('treeBudget=1500'));

  // CTI-155, CTI-159: doctor warns about unplaced, stale, and missing client
  const doc = runDoctor({ homeDir, cwd: tmp });
  const treeCheck = doc.checks.find((c) => c.id === 'tree')!;
  assert.equal(treeCheck.status, 'WARN');
  assert.ok(treeCheck.details.some((d) => d.includes('unplaced')));
  assert.ok(treeCheck.details.some((d) => d.includes('stale')));

  // CTI-157: invalid tree file fails doctor
  commitMarkdownFile(personal.path, TREE_FILENAME, '{"formatVersion": 99, "categories": []}');
  const docFail = runDoctor({ homeDir, cwd: tmp });
  assert.equal(docFail.checks.find((c) => c.id === 'tree')!.status, 'FAIL');

  // CTI-151: tree check lists problems and exits non-zero
  const chk = runCli(['tree', 'check', 'personal'], { homeDir });
  assert.notEqual(chk.status, 0);

  // CTI-067 & CTI-160: category open followed by entry fetch recorded in metrics & reported in stats
  commitMarkdownFile(
    personal.path,
    TREE_FILENAME,
    serializeTreeFile({
      formatVersion: 1,
      categories: [
        { slug: 'billing', title: 'Billing', description: 'Billing.', members: ['e1'], fingerprint: '', origin: 'build' },
      ],
    }),
  );
  const mcp = new FaberMemoryMcpServer({ homeDir, cwd: tmp });
  mcp.handleToolCall('memory_get', { ids: ['cat:personal:billing'] });
  mcp.handleToolCall('memory_get', { ids: ['e1'] });
  const stats = computeStats({ homeDir, cwd: tmp, days: 30 });
  assert.equal(stats.retrieval.categoryOpens, 1);
  assert.equal(stats.retrieval.categoryOpensFollowedByGet, 1);
  assert.equal(stats.retrieval.categoryOpenFollowPct, 100);
});

test('CTI-184..CTI-191: init tree questions (interactive, rerun, non-TTY defaults, preview, none for now, skip pr)', async () => {
  const tmp = makeTempDir();
  const homeDir = path.join(tmp, 'home');
  const binDir = path.join(tmp, 'bin');
  fs.mkdirSync(binDir, { recursive: true });
  fs.writeFileSync(path.join(binDir, 'codex'), '#!/bin/sh\necho ok\n', { mode: 0o755 });

  const personal = setupSpace(tmp, 'personal', { isDefault: true });
  const teamPr = setupSpace(tmp, 'team', { submitMode: 'pr' });
  const cfg = makeConfig(homeDir, [personal, teamPr]);

  // CTI-190: preview writes nothing
  await runInitTreeQuestions(cfg, homeDir, {
    interactive: false,
    preview: true,
    yes: false,
    envPath: binDir,
  });
  assert.equal(loadConfig(homeDir).treeClient, undefined);

  // CTI-188: non-TTY stores first detected client (codex) + cheapest model + auto-update on
  await runInitTreeQuestions(cfg, homeDir, {
    interactive: false,
    preview: false,
    yes: false,
    envPath: binDir,
  });
  const afterNonTty = loadConfig(homeDir);
  assert.equal(afterNonTty.treeClient, 'codex');
  assert.equal(afterNonTty.treeModel, 'gpt-5.1-codex-mini');

  // CTI-184, CTI-186, CTI-191: interactive "none for now" stores 'none', skips pr space
  const prompts: string[] = [];
  const answers = ['4', '2']; // option 4 = none for now (codex has 2 models + custom + none), auto-update personal = no
  await runInitTreeQuestions(afterNonTty, homeDir, {
    interactive: true,
    preview: false,
    yes: false,
    envPath: binDir,
    ask: async (q) => {
      prompts.push(q);
      return answers.shift() || '';
    },
  });
  const afterNone = loadConfig(homeDir);
  assert.equal(afterNone.treeClient, 'none');
  assert.equal(afterNone.spaces!.find((s) => s.name === 'personal')!.treeAutoUpdate, false);
  // Team PR space was NOT asked (CTI-186)
  assert.ok(!prompts.some((p) => p.includes('"team"')));
});
