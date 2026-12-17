import test from 'node:test';
import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { execFileSync } from 'node:child_process';
import {
  ALL_EXPANDED_NOTE,
  compileGlobalL0,
  compileProjectIndex,
  LAYER_NOTE,
  PARTIAL_EXPANDED_NOTE,
  PROJECT_ALL_EXPANDED_NOTE,
} from '../src/compiler.js';
import { getCompiledL0Path, loadConfig } from '../src/config.js';
import {
  ALL_EXPANDED_TOOL_GUIDANCE_LINE,
  BLOCK_END,
  BLOCK_START,
  TOOL_GUIDANCE_LINE,
} from '../src/engines.js';
import { gitInitSoloRepo } from '../src/index.js';
import { FaberMemoryMcpServer } from '../src/mcp.js';
import { TREE_GUIDANCE_LINE } from '../src/tree.js';
import { SummaryTree } from '../src/summary-tree/types.js';
import { commitMarkdownFile, makeTempDir, runCli } from './helpers.js';

function initDefaultSpace(tmp: string): { homeDir: string; userHome: string; personalDir: string } {
  const homeDir = path.join(tmp, 'home');
  const userHome = path.join(tmp, 'user');
  const personalDir = path.join(tmp, 'personal');
  fs.mkdirSync(userHome, { recursive: true });
  assert.equal(runCli(['setup', personalDir], { homeDir, userHome }).status, 0);
  return { homeDir, userHome, personalDir };
}

test('RSG-01, RSG-16: memory_search omits scope, advertises project_only boolean, and encourages concise keywords', () => {
  const tmp = makeTempDir();
  const { homeDir, personalDir } = initDefaultSpace(tmp);
  const srv = new FaberMemoryMcpServer({ homeDir, cwd: personalDir });
  const tool = srv.listTools().find((t) => t.name === 'memory_search')!;
  const props = tool.inputSchema.properties as Record<string, { type?: string; default?: unknown; description?: string }>;

  assert.equal(props.scope, undefined);
  assert.equal(props.project_only.type, 'boolean');
  assert.equal(props.project_only.default, false);
  assert.match(props.project_only.description!, /leave false/i);
  assert.match(props.project_only.description!, /every active space/i);
  assert.match(props.project_only.description!, /exclude all spaces/i);

  // RSG-16: concise system + concept keywords guidance
  assert.match(tool.description, /concise system and concept keywords/i);
});

test('RSG-02, RSG-03, RSG-04, RSG-05, RSG-06, RSG-07: project_only filter, strict empty hint, validation, and legacy scope', () => {
  const tmp = makeTempDir();
  const { homeDir, personalDir } = initDefaultSpace(tmp);
  commitMarkdownFile(
    personalDir,
    'alpha-timeout.md',
    `---\nsummary: Alpha service timeout rule\ntype: rule\n---\n\nUse timeout profile alpha-1.\n`,
  );
  const projDir = path.join(tmp, 'proj');
  gitInitSoloRepo(projDir);
  commitMarkdownFile(
    projDir,
    '.faber/memory/local-only.md',
    `---\nsummary: Local project rule for alpha\ntype: rule\n---\n\nLocal alpha override.\n`,
  );
  const srv = new FaberMemoryMcpServer({ homeDir, cwd: projDir });

  // RSG-02: project_only returns only project-local entries
  const localRes = JSON.parse(
    srv.handleToolCall('memory_search', { query: 'alpha', project_only: true }).content[0].text,
  );
  assert.deepEqual(
    localRes.results.map((r: { id: string }) => r.id),
    ['local-only'],
  );

  // RSG-03: project_only with zero project matches hints at active spaces without returning them
  const zeroRes = JSON.parse(
    srv.handleToolCall('memory_search', { query: 'timeout', project_only: true }).content[0].text,
  );
  assert.equal(zeroRes.results.length, 0);
  const hint = zeroRes.metadata.warnings.find((w: string) => w.startsWith('project_only: true found no matches'));
  assert.ok(hint, JSON.stringify(zeroRes.metadata.warnings));
  assert.match(hint, /\(personal\)/);
  assert.match(hint, /without project_only/);

  // No hint when nothing matches anywhere
  const nowhere = JSON.parse(
    srv.handleToolCall('memory_search', { query: 'zzzz-unmatched-term', project_only: true }).content[0].text,
  );
  assert.ok(!nowhere.metadata.warnings.some((w: string) => w.startsWith('project_only: true')));

  // RSG-04: multi-query project_only zero matches hints at active spaces
  const multiZero = JSON.parse(
    srv.handleToolCall('memory_search', { queries: ['timeout', 'zzzz-unmatched'], project_only: true }).content[0].text,
  );
  assert.equal(multiZero.entries.length, 0);
  const multiHint = multiZero.metadata.warnings.find((w: string) => w.startsWith('project_only: true found no matches'));
  assert.ok(multiHint, JSON.stringify(multiZero.metadata.warnings));
  assert.match(multiHint, /"timeout"/);

  // RSG-05: non-boolean project_only is refused
  const badBool = srv.handleToolCall('memory_search', { query: 'alpha', project_only: 'yes' });
  assert.equal(badBool.isError, true);
  assert.match(badBool.content[0].text, /project_only must be a boolean/);

  // RSG-06: legacy scope: "project" still works with strict empty results and scope hint
  const legacyRes = JSON.parse(
    srv.handleToolCall('memory_search', { query: 'timeout', scope: 'project' }).content[0].text,
  );
  assert.equal(legacyRes.results.length, 0);
  const legacyHint = legacyRes.metadata.warnings.find((w: string) => w.startsWith('scope "project" found no matches'));
  assert.ok(legacyHint, JSON.stringify(legacyRes.metadata.warnings));
  assert.match(legacyHint, /without scope/);

  // RSG-07: legacy non-project scope is refused and points to space or project_only
  const badScope = srv.handleToolCall('memory_search', { query: 'alpha', scope: 'team' });
  assert.equal(badScope.isError, true);
  assert.match(badScope.content[0].text, /project_only: true/);
});

test('RSG-08, RSG-09, RSG-10, RSG-11, RSG-12: compiler-backed expansion notes for global index', () => {
  const tmp = makeTempDir();
  const { homeDir, personalDir } = initDefaultSpace(tmp);
  commitMarkdownFile(
    personalDir,
    'r1.md',
    `---\nsummary: Rule one\ntype: rule\n---\n\nAlways use strict mode.\n`,
  );
  commitMarkdownFile(
    personalDir,
    'r2.md',
    `---\nsummary: Rule two\ntype: rule\n---\n\nAlways validate inputs.\n`,
  );

  // RSG-08: fully expanded global index with no project spaces emits ALL_EXPANDED_NOTE
  const full = compileGlobalL0(loadConfig(homeDir), { homeDir, checkOnly: true });
  assert.equal(full.ok, true);
  assert.ok(full.output!.includes(ALL_EXPANDED_NOTE), full.output);
  assert.ok(!full.output!.includes(PARTIAL_EXPANDED_NOTE));

  // RSG-12: expansion off emits no expansion note
  const cfgOff = loadConfig(homeDir);
  cfgOff.l0Expand = false;
  const unexpanded = compileGlobalL0(cfgOff, { homeDir, checkOnly: true });
  assert.equal(unexpanded.ok, true);
  assert.ok(!unexpanded.output!.includes(ALL_EXPANDED_NOTE));
  assert.ok(!unexpanded.output!.includes(PARTIAL_EXPANDED_NOTE));

  // RSG-11 (amended by 16 FR-02, LIG-07): a remaining one-line entry gets the layer note
  // at the top instead of PARTIAL_EXPANDED_NOTE at the end
  commitMarkdownFile(
    personalDir,
    'r3-long.md',
    `---\nsummary: Long rule three\ntype: rule\n---\n\n${'word '.repeat(250)}\n`,
  );
  const cfgTight = loadConfig(homeDir);
  cfgTight.tokenBudget = 120;
  const partial = compileGlobalL0(cfgTight, { homeDir, checkOnly: true });
  assert.equal(partial.ok, true);
  assert.ok((partial.expandedCount ?? 0) >= 1);
  assert.ok(partial.output!.includes(LAYER_NOTE), partial.output);
  assert.ok(!partial.output!.includes(PARTIAL_EXPANDED_NOTE), partial.output);
  assert.ok(!partial.output!.includes(ALL_EXPANDED_NOTE));

  // RSG-09: active l0: none entry prevents ALL_EXPANDED_NOTE and emits PARTIAL_EXPANDED_NOTE
  const tmp2 = makeTempDir();
  const env2 = initDefaultSpace(tmp2);
  commitMarkdownFile(
    env2.personalDir,
    'visible.md',
    `---\nsummary: Visible rule\ntype: rule\n---\n\nVisible body.\n`,
  );
  commitMarkdownFile(
    env2.personalDir,
    'hidden.md',
    `---\nsummary: Hidden search-only rule\ntype: rule\nl0: none\n---\n\nHidden body.\n`,
  );
  const withNone = compileGlobalL0(loadConfig(env2.homeDir), { homeDir: env2.homeDir, checkOnly: true });
  assert.equal(withNone.ok, true);
  assert.ok(withNone.output!.includes(PARTIAL_EXPANDED_NOTE), withNone.output);
  assert.ok(!withNone.output!.includes(ALL_EXPANDED_NOTE));

  // RSG-10: remembered project folder with enabled space prevents ALL_EXPANDED_NOTE on global L0
  const tmp3 = makeTempDir();
  const env3 = initDefaultSpace(tmp3);
  commitMarkdownFile(
    env3.personalDir,
    'global-rule.md',
    `---\nsummary: Global rule\ntype: rule\n---\n\nGlobal body.\n`,
  );
  const projDir = path.join(tmp3, 'proj');
  gitInitSoloRepo(projDir);
  assert.equal(runCli(['space', 'add', 'acme', '--yes'], { homeDir: env3.homeDir, userHome: env3.userHome }).status, 0);
  assert.equal(
    runCli(['space', 'enable', 'acme'], { homeDir: env3.homeDir, userHome: env3.userHome, cwd: projDir }).status,
    0,
  );
  const withProjSpace = compileGlobalL0(loadConfig(env3.homeDir), { homeDir: env3.homeDir, checkOnly: true });
  assert.equal(withProjSpace.ok, true);
  assert.ok(withProjSpace.output!.includes(PARTIAL_EXPANDED_NOTE), withProjSpace.output);
  assert.ok(!withProjSpace.output!.includes(ALL_EXPANDED_NOTE));
});

test('RSG-13, RSG-14: inline and import engines share compiler-backed guidance; project index is project-scoped', () => {
  const tmp = makeTempDir();
  const { homeDir, userHome, personalDir } = initDefaultSpace(tmp);
  commitMarkdownFile(
    personalDir,
    'p1.md',
    `---\nsummary: Personal rule one\ntype: rule\n---\n\nPersonal body one.\n`,
  );

  assert.equal(runCli(['init', '--apply', '--engine', 'codex'], { homeDir, userHome }).status, 0);
  assert.equal(runCli(['init', '--apply', '--engine', 'claude-code'], { homeDir, userHome }).status, 0);
  assert.equal(runCli(['compile'], { homeDir, userHome }).status, 0);

  const compiled = fs.readFileSync(getCompiledL0Path(homeDir), 'utf8');
  assert.ok(compiled.includes(ALL_EXPANDED_NOTE));

  const codexBlock = fs.readFileSync(path.join(userHome, '.codex', 'AGENTS.md'), 'utf8');
  assert.ok(codexBlock.includes(ALL_EXPANDED_NOTE));
  assert.ok(codexBlock.includes(ALL_EXPANDED_TOOL_GUIDANCE_LINE));
  assert.ok(!codexBlock.includes(TOOL_GUIDANCE_LINE));
  assert.ok(codexBlock.includes('source "user" and their exact words in user_quote'));

  const claudeMd = fs.readFileSync(path.join(userHome, '.claude', 'CLAUDE.md'), 'utf8');
  assert.ok(claudeMd.includes(`${BLOCK_START}\n@${getCompiledL0Path(homeDir)}\n${TOOL_GUIDANCE_LINE}\n${BLOCK_END}`));

  // RSG-14: fully expanded project index emits PROJECT_ALL_EXPANDED_NOTE
  const projDir = path.join(tmp, 'proj');
  gitInitSoloRepo(projDir);
  assert.equal(runCli(['space', 'add', 'team', '--yes'], { homeDir, userHome }).status, 0);
  const cfgAfterAdd = loadConfig(homeDir);
  const teamSpace = cfgAfterAdd.spaces!.find((s) => s.name === 'team')!;
  commitMarkdownFile(
    teamSpace.path,
    't1.md',
    `---\nsummary: Team rule one\ntype: rule\n---\n\nTeam body one.\n`,
  );
  assert.equal(runCli(['space', 'enable', 'team'], { homeDir, userHome, cwd: projDir }).status, 0);

  const cfgAfterEnable = loadConfig(homeDir);
  const projectId = Object.keys(cfgAfterEnable.projects!)[0];
  const projIdx = compileProjectIndex(cfgAfterEnable, projectId);
  assert.equal(projIdx.ok, true);
  assert.ok(projIdx.output!.includes(PROJECT_ALL_EXPANDED_NOTE), projIdx.output);
  assert.ok(!projIdx.output!.includes(ALL_EXPANDED_NOTE));
});

test('RSG-15: tree guidance and search description make category opening conditional while keeping categories', () => {
  const tmp = makeTempDir();
  const { homeDir, personalDir } = initDefaultSpace(tmp);
  commitMarkdownFile(
    personalDir,
    'billing-timeout.md',
    `---\nsummary: Billing timeout rule\ntype: rule\ntags: [billing, timeout]\n---\n\nUse orbit-23-2.\n`,
  );
  const tree: SummaryTree = {
    formatVersion: 1,
    categories: [
      {
        slug: 'billing-timeouts',
        title: 'Billing timeouts',
        description: 'Timeout rules for billing requests.',
        members: ['billing-timeout'],
        fingerprint: '00000000',
        origin: 'build',
      },
    ],
  };
  fs.writeFileSync(path.join(personalDir, 'memory-tree.json'), JSON.stringify(tree, null, 2) + '\n', 'utf8');
  execFileSync('git', ['add', 'memory-tree.json'], { cwd: personalDir });
  execFileSync('git', ['commit', '-m', 'add tree'], { cwd: personalDir });

  assert.match(TREE_GUIDANCE_LINE, /only when .*do not already answer/i);

  const srv = new FaberMemoryMcpServer({ homeDir, cwd: personalDir });
  const tool = srv.listTools().find((t) => t.name === 'memory_search')!;
  assert.match(tool.description, /only when the returned entries do not already answer/i);

  const res = JSON.parse(
    srv.handleToolCall('memory_search', { query: 'billing timeout' }).content[0].text,
  );
  assert.equal(res.results[0].id, 'billing-timeout');
  assert.ok(res.results[0].body, 'top match should carry inlined body');
  assert.ok(Array.isArray(res.categories) && res.categories.length > 0, 'categories must still be returned');
});
