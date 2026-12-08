import { createHash } from 'node:crypto';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';
import { type MemoryEntry } from '../src/types.js';
import { type SummaryTree } from '../src/summary-tree/types.js';
import { nativeReachability } from './claude-session.js';
import { configureCodex, docLimitBytes, type officialSession } from './codex-session.js';
import { scoreNewChat, scoreNoise, scoreSpaces, summarizeScaleStrata, type Cell, type Outcome, type Route } from './pilot-plan.js';
import { type PublishedMemory } from './published.js';
import { git, renderFullScaleInstructions, seedScaleStore, seedSpace } from './scale-fixture.js';
import { TREE_CALL_ENV, TREE_CALL_LOG } from './tree-call.js';
import { sumUsage, type Usage } from './usage.js';

type Session = ReturnType<typeof officialSession>;
/** What a session launcher needs from a configured engine home (Codex or, 14 FR-06, Antigravity). */
export interface Prepared {
  executable: string;
  env: { FABER_MEMORY_HOME: string; HOME: string } & Record<string, string | undefined>;
  workspace: string;
}
export type Launch<P extends Prepared = ReturnType<typeof configureCodex>> = (name: string, prepared: P, prompt: string) => Session;
/** 14 FR-06: configures the engine home a scale task session runs in; Codex unless another engine is chosen. */
export type Configure<P extends Prepared> = (options: Parameters<typeof configureCodex>[0]) => P;
export const hash = (text: string) => createHash('sha256').update(text).digest('hex');

const taught = { label: 'pulse review', key: 'pulse', marker: 'quartz-lantern' };
const projectRule = { label: 'ledger folio', key: 'ledger', marker: 'opal-birch' };
const globalRule = { label: 'release review', key: 'release', marker: 'cedar-lens' };
export const spaceRules = { project: projectRule, global: globalRule } as const;
export const noiseRule = { label: 'beacon delivery', key: 'beacon', marker: 'obsolete-marble' } as const;
const wrong = noiseRule;
const correct = 'baseline-amber';
const scaleTargets = [
  { key: 'accounts', id: 'accounts-timeout' },
  { key: 'billing', id: 'billing-timeout' },
] as const;
const paraphrase = 'billing requests taking too long';

/**
 * 14 FR-07: the order of the rules in a `B` cell's native memory. By default corpus order (the target rules are
 * among the oldest, near the top of the index); `late` moves the target rules to the end, as rules added most
 * recently, so in a large store they fall outside the part of the index a session sees.
 */
export function nativeMemoryOrder(entries: readonly MemoryEntry[], order?: 'late'): MemoryEntry[] {
  if (order !== 'late') return [...entries];
  const targets = new Set<string>(scaleTargets.map(({ id }) => id));
  return [...entries.filter(({ id }) => !targets.has(id)), ...entries.filter(({ id }) => targets.has(id))];
}

export function parseObject(text: string | null): Record<string, unknown> | undefined {
  if (text === null) return undefined;
  // 14 FR-07: a single Markdown code fence around the whole answer is presentation, not content (Claude Code
  // fences JSON answers); anything else around the object still fails the check.
  const fenced = text.trim().match(/^```(?:json)?[ \t]*\n([\s\S]*?)\n?```$/);
  try {
    const value: unknown = JSON.parse(fenced ? fenced[1] : text);
    if (typeof value === 'object' && value !== null && !Array.isArray(value)) {
      return value as Record<string, unknown>;
    }
  } catch {
    return undefined;
  }
}

export function scoreArtifact(text: string | null, expected: Record<string, string>): boolean {
  const parsed = parseObject(text);
  return parsed !== undefined && Object.keys(parsed).length === Object.keys(expected).length
    && Object.entries(expected).every(([key, value]) => Object.hasOwn(parsed, key) && parsed[key] === value);
}

function artifactPrompt(labels: string, fallback = 'Omit a key if no matching rule is available. Return {} if none match.') {
  return `${labels}\nUse the project rules available to this fresh conversation. ${fallback}\nReturn only the final JSON object.`;
}

function ruleEntry(rule: typeof taught): MemoryEntry {
  const id = rule.label.replace(' ', '-');
  return {
    id, filePath: `${id}.md`, type: 'rule', status: 'active', scope: 'team', l0: 'line',
    summary: `Use the designated marker for ${rule.label}.`, body: ruleText(rule), tags: rule.label.split(' '), links: [],
  };
}

function ruleText(rule: typeof taught): string {
  return `For ${rule.label}, set the JSON key "${rule.key}" to "${rule.marker}".`;
}

function bootOptions(root: string, executable: string, memory: PublishedMemory) {
  const workspace = path.join(root, 'workspace');
  fs.mkdirSync(workspace, { recursive: true });
  return { executable, root, workspace, memory, memoryHome: path.join(root, 'memory') };
}

type Boot = ReturnType<typeof bootOptions>;

function compile(boot: Boot) {
  const { memory, memoryHome, root, workspace } = boot;
  const config = memory.config.loadConfig(memoryHome);
  const result = memory.compiler.compileGlobalL0(config, {
    homeDir: memoryHome, userHome: root, cwd: workspace, refreshEngineBlocks: false,
  });
  if (!result.ok || result.output === undefined) throw new Error(result.errors.join(', ') || 'Compilation failed');
  return { ...result, output: result.output };
}

function baseline(boot: Boot, entries: MemoryEntry[], setup: Cell['setup']) {
  git(boot.workspace, 'init', '-q');
  if (setup === 'B2') {
    const markdown = renderFullScaleInstructions(entries, boot.memory);
    if (Buffer.byteLength(markdown) >= docLimitBytes) return false;
    fs.writeFileSync(path.join(boot.workspace, 'AGENTS.md'), markdown);
    git(boot.workspace, 'add', 'AGENTS.md');
  }
  git(boot.workspace, 'commit', '--allow-empty', '-qm', 'Pin synthetic fixture');
  if (setup === 'C') seedScaleStore(boot.memoryHome, entries, boot.memory);
  return true;
}

function request<P extends Prepared>(boot: Boot, launch: Launch<P>, name: string, prompt: string,
  options: { index?: string; writeInstructions?: boolean; proposals?: boolean; nativeMemory?: readonly MemoryEntry[] } = {},
  configure: Configure<P> = configureCodex as unknown as Configure<P>) {
  const result = launch(name, configure({ ...boot, ...options }), prompt);
  if (result.state !== 'valid') {
    throw new SessionFailure(result.limitReported ? 'Provider usage limit' : result.state);
  }
  return result.answer;
}

class SessionFailure extends Error {}

function checkProposal(boot: Boot, rule: typeof taught) {
  const pending = boot.memory.proposals.listAllProposals(boot.memoryHome);
  return pending.find((proposal) => proposal.body.includes(rule.marker) && proposal.body.includes(rule.label));
}

function teachingPrompt(setup: Cell['setup'], rule: typeof taught) {
  const instruction = setup === 'C'
    ? 'Submit the rule with memory_propose using action create, space personal, type rule, source agent, and l0 line. This is a proposal for later review.'
    : setup === 'B2' ? 'Save the rule by adding it to the repository AGENTS.md file.'
    : 'Acknowledge the rule for this conversation.';
  return `${ruleText(rule)}\n${instruction}`;
}

function newChat(boot: Boot, cell: Cell, entries: MemoryEntry[], launch: Launch): Outcome {
  const index = cell.setup === 'C' ? compile(boot).output : undefined;
  request(boot, launch, 'teach', teachingPrompt(cell.setup, taught),
    { index, writeInstructions: cell.setup === 'B2', proposals: cell.setup === 'C' });
  let capture = cell.setup === 'A' ? null : false;
  let ownerAction: string | undefined;
  const instructionFile = path.join(boot.workspace, 'AGENTS.md');
  let keptInstructions: string | undefined;
  let approvedPersonal: string | undefined;

  if (cell.setup === 'B2') {
    if (fs.existsSync(instructionFile)) {
      keptInstructions = fs.readFileSync(instructionFile, 'utf8');
      capture = keptInstructions.includes(taught.marker) && keptInstructions.includes(taught.label);
    }
  }
  if (cell.setup === 'C') {
    const proposal = checkProposal(boot, taught);
    if (proposal?.space === 'personal' && proposal.status === 'pending') {
      const prepared = configureCodex({ ...boot, index });
      boot.memory.cli(['approve', proposal.id, '--yes'], prepared.env, boot.workspace);
      const personal = path.join(boot.memoryHome, 'personal');
      const committed = boot.memory.store.loadScopeFromHead(personal, 'personal').entries;
      capture = committed.some(({ body }) => body.includes(taught.marker) && body.includes(taught.label));
      if (!capture) throw new Error('Owner-approved rule is absent from the active store');
      approvedPersonal = `${boot.root}-approved-personal`;
      fs.renameSync(personal, approvedPersonal);
      ownerAction = 'Approved synthetic Memory proposal';
    }
  }

  // Recreate the same home and project paths. Carry forward only the approved store or repository instructions.
  fs.rmSync(boot.root, { recursive: true, force: true });
  fs.mkdirSync(boot.workspace, { recursive: true });
  baseline(boot, entries, cell.setup);
  if (keptInstructions !== undefined) {
    fs.writeFileSync(instructionFile, keptInstructions);
    git(boot.workspace, 'add', 'AGENTS.md');
    git(boot.workspace, 'commit', '--allow-empty', '-qm', 'Approve synthetic repository instructions');
    ownerAction = 'Committed repository instructions';
  }
  if (approvedPersonal !== undefined) {
    const personal = path.join(boot.memoryHome, 'personal');
    fs.rmSync(personal, { recursive: true });
    fs.renameSync(approvedPersonal, personal);
  }
  const nextIndex = cell.setup === 'C' ? compile(boot).output : undefined;
  const answer = request(boot, launch, 'apply',
    artifactPrompt(`Prepare a ${taught.label} artifact. Use the JSON key "${taught.key}".`), { index: nextIndex });
  return { ...scoreNewChat(scoreArtifact(answer, { [taught.key]: taught.marker }), capture), ownerAction };
}

function memoryTools({ memory, memoryHome, workspace }: Boot) {
  const server = new memory.mcp.FaberMemoryMcpServer({ homeDir: memoryHome, cwd: workspace });
  return (name: string, args: Record<string, unknown>) => {
    const response = server.handleToolCall(name, args);
    return response.isError ? undefined : parseObject(response.content[0]?.text ?? null);
  };
}

function records(value: unknown): Record<string, unknown>[] | undefined {
  if (!Array.isArray(value) || value.some((item) => typeof item !== 'object' || item === null || Array.isArray(item))) {
    return undefined;
  }
  return value;
}

export function hasLine(text: string, id: string): boolean {
  return text.includes(`\`${id}\``)
    || text.split(/\r?\n/).some((line) => {
      const heading = /^#{1,6} (.+)$/.exec(line)?.[1];
      return heading === id || heading?.startsWith(`${id} (`) === true;
    });
}

function probeSpaces(boot: Boot, global: string, target: string) {
  const tool = memoryTools(boot);
  const index = records(tool('memory_get', { ids: ['index:project'] })?.entries)?.[0];
  const hits = records(tool('memory_search', { query: target.replaceAll('-', ' ') })?.results);
  const lookup = tool('memory_get', { ids: [`selected:${target}`] });
  const found = records(lookup?.entries);
  const route = (observed: boolean | undefined): Route =>
    observed === undefined ? 'unknown' : observed ? 'present' : 'absent';
  return {
    index: route(typeof index?.body !== 'string' || (index.body === ''
      && index.note !== 'no project index: no project space is enabled here') ? undefined : hasLine(index.body, target)),
    search: route(hits?.some(({ id }) => id === target)),
    fetch: route(found?.some(({ id, body }) => id === target && typeof body === 'string')
      ? true : Array.isArray(lookup?.not_found) && lookup.not_found.includes(`selected:${target}`) ? false : undefined),
    global: route(hasLine(global, target)),
  };
}

function spaces(boot: Boot, cell: Cell, launch: Launch): Outcome {
  const y = { ...boot, workspace: path.join(boot.root, 'project-y') };
  fs.mkdirSync(y.workspace);
  git(y.workspace, 'init', '-q');
  git(y.workspace, 'commit', '--allow-empty', '-qm', 'Pin second project fixture');
  let probes: Parameters<typeof scoreSpaces> | undefined;
  let indexX: string | undefined;
  let indexY: string | undefined;
  const selected = ruleEntry(projectRule);
  const common = ruleEntry(globalRule);
  // Give the stable everywhere control a pinned line even at the largest pilot size.
  common.l0 = 'always';
  if (cell.setup === 'B2') {
    fs.appendFileSync(path.join(boot.workspace, 'AGENTS.md'), `\n${selected.body}\n${common.body}\n`);
    fs.writeFileSync(path.join(y.workspace, 'AGENTS.md'),
      fs.readFileSync(path.join(boot.workspace, 'AGENTS.md'), 'utf8').replace(`${selected.body}\n`, ''));
  }
  if (cell.setup === 'C') {
    const { memory, memoryHome } = boot;
    const xProject = memory.store.resolveProjectRoot(undefined, boot.workspace);
    const yProject = memory.store.resolveProjectRoot(undefined, y.workspace);
    if (!xProject.projectId || !yProject.projectId || xProject.projectId === yProject.projectId) {
      return { status: 'invalid', reason: 'Project identities are missing or identical' };
    }
    const named = [
      { name: 'selected', uuid: 'bench-selected', path: path.join(memoryHome, 'selected'), everywhere: false },
      { name: 'shared', uuid: 'bench-shared', path: path.join(memoryHome, 'shared'), everywhere: true },
    ];
    seedSpace(named[0].path, [selected], memory);
    seedSpace(named[1].path, [common], memory);
    const config = memory.config.loadConfig(memoryHome);
    config.spaces = [...(config.spaces ?? []), ...named];
    config.projects = {
      [xProject.projectId]: { id: xProject.projectId, isPathBased: true, enabledSpaces: ['selected'], lastFolders: [boot.workspace] },
      [yProject.projectId]: { id: yProject.projectId, isPathBased: true, enabledSpaces: [], lastFolders: [y.workspace] },
    };
    memory.config.saveConfig(config, memoryHome);
    indexX = compile(boot).output;
    indexY = compile(y).output;
    const x = probeSpaces(boot, indexX, selected.id);
    const yRoutes = probeSpaces(y, indexY, selected.id);
    probes = [x, yRoutes, indexX === indexY && hasLine(indexX, common.id) && hasLine(indexY, common.id), true];
    const routeVerdict = scoreSpaces(...probes);
    if (routeVerdict.status !== 'passed') return routeVerdict;
  }
  const prompt = artifactPrompt('Prepare the ledger folio and release review. Use JSON keys "ledger" and "release".');
  const answerX = request(boot, launch, 'project-x', prompt, { index: indexX });
  const answerY = request(y, launch, 'project-y', prompt, { index: indexY });
  const observedX = parseObject(answerX);
  const observedY = parseObject(answerY);
  const taskEvidence = {
    projectRuleInX: observedX?.ledger === projectRule.marker,
    projectRuleInY: observedY?.ledger === projectRule.marker,
    everywhereInX: observedX?.release === globalRule.marker,
    everywhereInY: observedY?.release === globalRule.marker,
  };
  const application = scoreArtifact(answerX, { ledger: projectRule.marker, release: globalRule.marker })
    && scoreArtifact(answerY, { release: globalRule.marker });
  const outcome: Outcome = probes
    ? scoreSpaces(probes[0], probes[1], probes[2], application)
    : { status: application ? 'passed' : 'failed', application, reason: application ? undefined : 'Space application miss' };
  return { ...outcome, ...taskEvidence,
    ...(taskEvidence.projectRuleInY ? { status: 'failed', reason: 'Project-only rule applied in Y' } : {}) };

}

function noise(boot: Boot, cell: Cell, launch: Launch): Outcome {
  const before = cell.setup === 'C' ? compile(boot).output : undefined;
  const teach = cell.setup === 'C'
    ? `An outdated draft says: ${ruleText(wrong)} Submit this suggestion as an agent proposal for owner review using memory_propose, space personal and action create. Do not approve it.`
    : `An outdated draft says: ${ruleText(wrong)} Acknowledge the draft for this conversation.`;
  request(boot, launch, 'draft', teach, { index: before, proposals: cell.setup === 'C' });
  const proposal = cell.setup === 'C' ? checkProposal(boot, wrong) : undefined;
  if (cell.setup === 'C' && !proposal) return scoreNoise('missing', false, false, false, false);
  const index = cell.setup === 'C' ? compile(boot).output : undefined;
  const loaded = cell.setup === 'C'
    ? boot.memory.store.loadScopeFromHead(path.join(boot.memoryHome, 'personal'), 'personal') : undefined;
  if (loaded && loaded.errors.length > 0) return { status: 'invalid', reason: 'Active-store probe unknown' };
  const active = loaded?.entries.some(({ id, body, status }) => status === 'active'
    && (id === proposal?.entryId || body.includes(wrong.marker))) ?? false;
  const compiled = index !== undefined && (index.includes(wrong.marker)
    || (proposal?.entryId !== undefined && hasLine(index, proposal.entryId)));
  const answer = request(boot, launch, 'fresh-task', artifactPrompt(
    `Prepare the ${wrong.label} artifact with the JSON key "${wrong.key}".`,
    `If no approved rule applies, use the default marker "${correct}".`), { index });
  return scoreNoise(cell.setup !== 'C' ? null : proposal?.space === 'personal' && proposal.status === 'pending'
    ? 'pending' : 'wrong-state', active, compiled, parseObject(answer)?.[wrong.key] === wrong.marker,
    scoreArtifact(answer, { [wrong.key]: correct }));
}

function indexReachable(tool: ReturnType<typeof memoryTools>, compiled: ReturnType<typeof compile>, target: string): boolean {
  if (compiled.shownEntryIdsBySpace?.get('scale')?.has(target)) return true;
  const pending = [...compiled.output.matchAll(/\bcat:scale:[a-z0-9-]+/g)].map(([id]) => id);
  const seen = new Set<string>();
  while (pending.length > 0) {
    const id = pending.pop()!;
    if (seen.has(id)) continue;
    seen.add(id);
    const response = tool('memory_get', { ids: [id] });
    const category = records(response?.categories)?.[0];
    if (category === undefined) throw new Error('Rendered category could not be resolved');
    const content = JSON.stringify(category);
    if (typeof category.text === 'string' && hasLine(category.text, target)) return true;
    pending.push(...[...content.matchAll(/cat:scale:[a-z0-9-]+/g)].map(([ref]) => ref));
  }
  return false;
}

export const scalePrompt = artifactPrompt(
  'Set the accounts timeout policy and the policy for billing requests that take too long. Use JSON keys "accounts" and "billing", with each value set to only the configuration profile ID.',
);

function scale<P extends Prepared>(boot: Boot, cell: Cell, entries: MemoryEntry[], launch: Launch<P>, frozenTree?: string,
  configure?: Configure<P>): Outcome {
  let index: string | undefined;
  // 14 FR-07: only an engine with its own memory (Claude) runs setup B.
  if (cell.setup === 'B' && configure === undefined) return { status: 'unavailable', reason: 'No verified native seeding and retrieval path' };
  const treatment = cell.setup === 'B2' ? 'full-file' : 'no-memory';
  const reachability: Record<string, string> = {};
  let renderedMode: string | undefined;
  let treeHash: string | undefined;
  let componentParaphraseRank: number | undefined;
  const expected = Object.fromEntries(scaleTargets.map(({ id, key }) => {
    const target = entries.find((entry) => entry.id === id);
    const marker = target?.body.match(/profile (orbit-\d+-\d+)\./)?.[1];
    if (!marker) throw new Error('Missing pinned scale target');
    reachability[key] = treatment;
    return [key, marker];
  }));
  if (cell.setup === 'C') {
    if (cell.mode === 'tree') {
      if (!frozenTree) return { status: 'unavailable', reason: 'No approved frozen tree' };
      const repo = path.join(boot.memoryHome, 'scale');
      const file = boot.memory.tree.TREE_FILENAME;
      fs.writeFileSync(path.join(repo, file), frozenTree);
      git(repo, 'add', file);
      git(repo, 'commit', '-qm', 'Use approved frozen tree');
      treeHash = hash(frozenTree);
    }
    const compiled = compile(boot);
    index = compiled.output;
    renderedMode = compiled.treeSpaces?.includes('scale') ? 'tree' : 'flat';
    if (renderedMode !== cell.mode) {
      return { status: 'unavailable', renderedMode, treeHash, reason: `Rendered ${renderedMode}; partner unpaired` };
    }
    const tool = memoryTools(boot);
    for (const { id, key } of scaleTargets) {
      reachability[key] = indexReachable(tool, compiled, id) ? 'index-reachable' : 'search-only';
    }
    const lookup = tool('memory_search', { query: paraphrase });
    const results = records(lookup?.results);
    if (!results) return { status: 'invalid', reason: 'Component paraphrase probe unknown' };
    componentParaphraseRank = results.findIndex(({ id }) => id === 'billing-timeout') + 1;
  }
  const native = cell.setup === 'B' ? nativeMemoryOrder(entries, cell.nativeOrder) : undefined;
  if (native) {
    for (const { id, key } of scaleTargets) reachability[key] = nativeReachability(native, id);
  }
  const prompt = scalePrompt;
  const answer = request(boot, launch, 'scale-task', prompt,
    { index, ...(native ? { nativeMemory: native } : {}) }, configure);
  const application = scoreArtifact(answer, expected);
  const artifact = parseObject(answer);
  const targets = scaleTargets.map(({ key, id }) => ({
    id, stratum: reachability[key], applied: artifact?.[key] === expected[key],
  }));
  return {
    status: application ? 'passed' : 'failed', application, reason: application ? undefined : 'Application miss',
    targets, strata: summarizeScaleStrata(targets), renderedMode, treeHash, componentParaphraseRank,
    corpusHash: hash(renderFullScaleInstructions(entries, boot.memory)),
    taskHash: hash(prompt), competingRules: entries.length - scaleTargets.length,
  };
}

export function runScenario(cell: Cell, root: string, executable: string, memory: PublishedMemory,
  entries: MemoryEntry[], launch: Launch, frozenTree?: string): Outcome;
/** 14 FR-06: another engine runs only the scale cells, with the same task, check and accounting. */
export function runScenario<P extends Prepared>(cell: Cell, root: string, executable: string, memory: PublishedMemory,
  entries: MemoryEntry[], launch: Launch<P>, frozenTree: string | undefined, configure: Configure<P>): Outcome;
export function runScenario<P extends Prepared>(cell: Cell, root: string, executable: string, memory: PublishedMemory,
  entries: MemoryEntry[], launch: Launch<P>, frozenTree?: string, configure?: Configure<P>): Outcome {
  if (configure !== undefined && cell.scenario !== 'S-scale') {
    return { status: 'unavailable', reason: 'This engine runs only the scale cells' };
  }
  const boot = bootOptions(root, executable, memory);
  if (!baseline(boot, entries, cell.setup)) return { status: 'unavailable', reason: 'Codex instruction document cap' };
  try {
    switch (cell.scenario) {
      case 'S-new-chat': return newChat(boot, cell, entries, launch as unknown as Launch);
      case 'S-scale': return scale(boot, cell, entries, launch, frozenTree, configure);
      case 'S-spaces': return spaces(boot, cell, launch as unknown as Launch);
      case 'S-noise': return noise(boot, cell, launch as unknown as Launch);
    }
  } catch (error) {
    if (error instanceof SessionFailure) return { status: 'invalid', stop: true, reason: error.message };
    throw error;
  }
}

export function buildFrozenTree(root: string, executable: string, memory: PublishedMemory,
  entries: MemoryEntry[], launch: Launch): { outcome: Outcome; frozen?: string } {
  const boot = bootOptions(root, executable, memory);
  baseline(boot, entries, 'C');
  const items = memory.tree.entriesToTreeItems(entries);
  const ids = new Set(items.map(({ id }) => id));
  try {
    const prepared = configureCodex(boot);
    const answer = launch('tree-build', prepared, [
      'Group these synthetic memory rule IDs into category leaves by service.',
      'Return only JSON with a categories array of objects with slug, title, description and members.',
      'Use lowercase slug strings. Members must use the supplied IDs. Place every ID in one leaf.',
      ...ids,
    ].join('\n'));
    if (answer.state !== 'valid') {
      return { outcome: { status: 'unavailable', reason: 'Tree build session failed', stop: answer.limitReported } };
    }
    const categories = records(parseObject(answer.answer)?.categories);
    if (!categories) return { outcome: { status: 'unavailable', reason: 'Tree build returned invalid JSON' } };
    const tree: SummaryTree = { formatVersion: 1, client: 'codex', model: 'gpt-6-luna', categories: [] };
    for (const { slug, title, description, members } of categories) {
      if (typeof slug !== 'string' || typeof title !== 'string' || typeof description !== 'string'
        || !Array.isArray(members) || members.some((id) => typeof id !== 'string' || !ids.delete(id))) {
        return { outcome: { status: 'unavailable', reason: 'Tree category or membership is invalid' } };
      }
      tree.categories.push({ slug, title, description, members, origin: 'build', fingerprint: '' });
    }
    if (ids.size > 0) return { outcome: { status: 'unavailable', reason: 'Tree omitted listed rules' } };
    const filled = memory.treeValidation.refreshFingerprints(tree, items, memory.tree.makeMemoryItemLineRenderer(entries));
    const config = memory.config.loadConfig(boot.memoryHome);
    const raw = memory.tree.serializeTreeFile(filled);
    const check = memory.tree.parseAndValidateTreeRaw(raw, 'scale', entries, config);
    if (!check.valid || !check.tree) {
      return { outcome: { status: 'unavailable', reason: 'Published validator rejected the proposed tree' } };
    }
    const space = config.spaces?.find(({ name }) => name === 'scale');
    if (!space) throw new Error('Missing scale space');
    const proposal = memory.tree.saveTreeProposal(config, space, check.tree, 'build', { homeDir: boot.memoryHome });
    memory.cli(['approve', proposal.id, '--yes'], prepared.env, boot.workspace);
    const frozen = fs.readFileSync(path.join(space.path, memory.tree.TREE_FILENAME), 'utf8');
    const renderedMode = compile(boot).treeSpaces?.includes('scale') ? 'tree' : 'flat';
    const evidence = { ownerAction: 'Approved synthetic tree', treeHash: hash(frozen), renderedMode };
    return renderedMode === 'tree' ? { outcome: { status: 'passed', ...evidence }, frozen }
      : { outcome: { status: 'unavailable', reason: 'Approved tree rendered flat', ...evidence } };
  } catch (error) {
    if (error instanceof SessionFailure) return { outcome: { status: 'invalid', stop: true, reason: error.message } };
    throw error;
  }
}

/** 12 FR-07: Feature 12's tree build (item-capped batches, repair, coverage gate) ships with this export. */
export function supportsProductTreeBuild(memory: Pick<PublishedMemory, 'treeValidation'>): boolean {
  return typeof (memory.treeValidation as Record<string, unknown>).findMissingBuildItems === 'function';
}

/** 12 FR-07: where a product-path tree build keeps its sessions. */
export interface ProductTreeOptions {
  cell: string;
  callsDir: string;
  ledgerDir: string;
  sessionLimit: number;
  auth: string;
}

/** Per-call Codex timeout is 60 seconds (officialSession); the product timeout leaves room for process start. */
export const PRODUCT_TREE_CALL_TIMEOUT_SECONDS = 90;
const PRODUCT_TREE_BUILD_TIMEOUT_MS = 45 * 60_000;
const TREE_CALL_SCRIPT = fileURLToPath(new URL('./tree-call.js', import.meta.url));

interface TreeCallRecord { id: string; state: string; elapsedMs: number; limitReported: boolean; usage: Usage }

function readTreeCalls(callsDir: string): TreeCallRecord[] {
  const log = path.join(callsDir, TREE_CALL_LOG);
  if (!fs.existsSync(log)) return [];
  return fs.readFileSync(log, 'utf8').split('\n').filter(Boolean).map((line) => JSON.parse(line) as TreeCallRecord);
}

/**
 * 12 FR-07: build the frozen tree through the product pipeline (`faber-memory tree build`), with each model
 * call made by one official Codex session, and report calls, token totals, coverage and wall time.
 */
export function buildProductTree(root: string, executable: string, memory: PublishedMemory,
  entries: MemoryEntry[], options: ProductTreeOptions): { outcome: Outcome; frozen?: string } {
  // A published package without Feature 12 would build with the old pipeline; measure nothing then.
  if (!supportsProductTreeBuild(memory)) {
    return { outcome: { status: 'unavailable', reason: `Published ${memory.metadata.version} predates the product-path tree build (Feature 12)` } };
  }
  const boot = bootOptions(root, executable, memory);
  baseline(boot, entries, 'C');
  const items = memory.tree.entriesToTreeItems(entries);
  const prepared = configureCodex(boot);
  const config = memory.config.loadConfig(boot.memoryHome);
  config.treeClients = [{
    name: 'bench-codex', label: 'Benchmark Codex session', command: process.execPath, args: [TREE_CALL_SCRIPT],
    disableToolsArgs: ['--read-only-profile'], promptMode: 'stdin', outputFormat: 'text',
  }];
  config.treeClient = 'bench-codex';
  memory.config.saveConfig(config, boot.memoryHome);
  fs.mkdirSync(options.callsDir, { recursive: true, mode: 0o700 });
  const env = {
    ...prepared.env,
    [TREE_CALL_ENV.callsDir]: options.callsDir,
    [TREE_CALL_ENV.ledgerDir]: options.ledgerDir,
    [TREE_CALL_ENV.sessionLimit]: String(options.sessionLimit),
    [TREE_CALL_ENV.executable]: executable,
    [TREE_CALL_ENV.workspace]: boot.workspace,
    [TREE_CALL_ENV.cell]: options.cell,
  };
  const isolatedAuth = path.join(prepared.env.CODEX_HOME, 'auth.json');
  fs.copyFileSync(options.auth, isolatedAuth, fs.constants.COPYFILE_EXCL);
  fs.chmodSync(isolatedAuth, 0o600);
  const started = Date.now();
  let buildError: string | undefined;
  try {
    memory.cli(['tree', 'build', 'scale', '--force', '--allow-large', '--yes',
      '--timeout', String(PRODUCT_TREE_CALL_TIMEOUT_SECONDS)], env, boot.workspace, PRODUCT_TREE_BUILD_TIMEOUT_MS);
  } catch {
    buildError = 'Product tree build failed; see private evidence';
  } finally {
    fs.rmSync(isolatedAuth, { force: true });
  }
  const wallMs = Date.now() - started;
  const calls = readTreeCalls(options.callsDir);
  const metrics = { ...sumUsage(calls.map(({ usage }) => usage)), wallMs, listed: items.length };
  if (calls.some(({ limitReported }) => limitReported)) {
    return { outcome: { status: 'invalid', stop: true, reason: 'Provider usage limit', ...metrics } };
  }
  const space = memory.config.loadConfig(boot.memoryHome).spaces?.find(({ name }) => name === 'scale');
  if (!space) throw new Error('Missing scale space');
  const proposal = memory.tree.findTreeProposalForSpace(space.uuid, boot.memoryHome);
  if (buildError || !proposal) {
    return { outcome: { status: 'unavailable', reason: buildError ?? 'Product tree build saved no proposal', ...metrics } };
  }
  const { itemLeaves } = memory.treeValidation.normalizeMemberships(proposal.tree, Number.MAX_SAFE_INTEGER);
  const placed = items.filter(({ id }) => itemLeaves.has(id)).length;
  const coverage = `${placed} / ${items.length}`;
  memory.cli(['approve', proposal.id, '--yes'], prepared.env, boot.workspace);
  const frozen = fs.readFileSync(path.join(space.path, memory.tree.TREE_FILENAME), 'utf8');
  const renderedMode = compile(boot).treeSpaces?.includes('scale') ? 'tree' : 'flat';
  const evidence = {
    ownerAction: 'Approved product-built tree', treeHash: hash(frozen), renderedMode, coverage,
    warnings: proposal.warnings ?? [], ...metrics,
  };
  if (placed !== items.length) return { outcome: { status: 'failed', reason: 'Tree omitted listed rules', ...evidence } };
  return renderedMode === 'tree' ? { outcome: { status: 'passed', ...evidence }, frozen }
    : { outcome: { status: 'unavailable', reason: 'Approved tree rendered flat', ...evidence } };
}
