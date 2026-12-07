import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { configureCodex, executablePath, inspectCodex, officialSession, probeRequest, profile } from './codex-session.js';
import { HomeGuard } from './guard.js';
import { cell, compareFlatAndTreeTargets, core, createLedger, createRunDirectory, executePlan, filterPlan, FULL_SESSION_LIMIT, fullRemaining, remaining, SESSION_LIMIT, withRepeats, type Cell, type Outcome, type ScaleTargetResult } from './pilot-plan.js';
import { buildFrozenTree, buildProductTree, noiseRule, runScenario } from './pilot-scenarios.js';
import { loadPublished, VERSION, type PublishedMemory } from './published.js';
import { buildScaleCorpus, renderFullScaleInstructions, seedScaleStore } from './scale-fixture.js';
import {
  medianRange, renderScaleIndexTable, renderUsageTable, requestBudget, requestBudgetStatus, sumUsage, uncachedInputTokens,
  type ScaleIndexRow, type UsageTotals,
} from './usage.js';

type SessionRecord = {
  cell: string; id: string; usage: Record<string, unknown> | null; state: string;
  elapsedMs: number; requests: number | null; toolCalls: number;
};

/** 14 FR-05: a cell's model requests over its sessions; `null` when any session lacks request records. */
function cellRequests(sessions: readonly SessionRecord[], cellId: string): number | null {
  const own = sessions.filter(({ cell: id }) => id === cellId);
  if (own.length === 0 || own.some(({ requests }) => requests === null)) return null;
  return own.reduce((sum, { requests }) => sum + (requests ?? 0), 0);
}

/**
 * 14 FR-05: one index row per scale cell (repeats and budget reruns folded into their original cell).
 * With several attempts each figure is the median over attempts; the summary keeps the ranges.
 */
export function scaleIndexRows(
  results: ReadonlyArray<Outcome & { id: string }>,
  sessions: readonly SessionRecord[],
): { rows: ScaleIndexRow[]; ranges: Record<string, unknown> } {
  const rows: ScaleIndexRow[] = [];
  const ranges: Record<string, unknown> = {};
  const scale = results.filter((r) => r.scenario === 'S-scale' && sessions.some(({ cell: id }) => id === r.id));
  const bases = [...new Set(scale.map((r) => (typeof r.repeatOf === 'string' ? r.repeatOf : r.id)))];
  for (const base of bases) {
    const attempts = scale.filter((r) => r.id === base || r.repeatOf === base);
    const first = attempts[0];
    const perAttempt = attempts.map((r) => {
      const own = sessions.filter(({ cell: id }) => id === r.id);
      return {
        usage: sumUsage(own.map(({ usage }) => usage)),
        wallMs: own.reduce((sum, { elapsedMs }) => sum + elapsedMs, 0),
        requests: cellRequests(sessions, r.id),
        toolCalls: own.reduce((sum, { toolCalls }) => sum + toolCalls, 0),
      };
    });
    const med = (pick: (a: (typeof perAttempt)[number]) => number | null) => medianRange(perAttempt.map(pick))?.median ?? null;
    const usage: UsageTotals = {
      calls: perAttempt[0].usage.calls,
      input_tokens: med((a) => a.usage.input_tokens),
      cached_input_tokens: med((a) => a.usage.cached_input_tokens),
      uncached_input_tokens: med((a) => a.usage.uncached_input_tokens),
      output_tokens: med((a) => a.usage.output_tokens),
    };
    const budget = requestBudget({
      scenario: String(first.scenario), setup: String(first.setup), size: Number(first.size), mode: String(first.mode),
    });
    rows.push({
      cell: base, size: Number(first.size), setup: String(first.setup), usage,
      wallMs: med((a) => a.wallMs), requests: med((a) => a.requests), toolCalls: med((a) => a.toolCalls),
      ...(budget !== undefined ? { budget: requestBudgetStatus(budget, perAttempt.map((a) => a.requests)) } : {}),
    });
    if (attempts.length > 1) {
      ranges[base] = {
        attempts: attempts.map(({ id }) => id),
        input_tokens: medianRange(perAttempt.map((a) => a.usage.input_tokens)),
        requests: medianRange(perAttempt.map((a) => a.requests)),
        wallMs: medianRange(perAttempt.map((a) => a.wallMs)),
      };
    }
  }
  return { rows, ranges };
}

const checkout = fileURLToPath(new URL('../../', import.meta.url));
const ownerApproval = { protocol: 'Benchmark Evidence Protocol v2', date: '2026-12-05' };
const nativeMemory = { setup: 'B', status: 'unavailable', reason: 'No verified native seeding and retrieval path' };

function save(file: string, value: unknown) {
  fs.writeFileSync(file, JSON.stringify(value, null, 2) + '\n', { flag: 'wx', mode: 0o600, flush: true });
}

export function corpus(memory: PublishedMemory, size: number) {
  return buildScaleCorpus(size, memory.config.defaultConfig().tokenBudget, memory, true, size > 20);
}

function withWorkspace<T>(action: (workspace: string) => T): T {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'memory-pilot-')));
  try {
    return action(root);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
    fs.rmSync(`${root}-approved-personal`, { recursive: true, force: true });
  }
}

async function preflight(
  memory: PublishedMemory,
  executable: string,
  wire: boolean,
  plannedCore: Cell[],
  plannedLater: Cell[][],
  guard?: HomeGuard,
  guardEvidenceRoot?: string,
) {
  const reports = [];
  const plannedAll = [...plannedCore, ...plannedLater.flat()];
  for (const candidate of plannedAll.filter(({ size, setup, mode }) => mode !== 'tree' && (size === 20 || setup === 'C'))) {
    const result = withWorkspace((root) => runScenario(candidate, root, executable, memory,
      corpus(memory, candidate.size), (name, prepared) => offlineSession(offlineArtifact(name, prepared, memory, candidate.setup))));
    if (result.status !== 'passed') {
      throw new Error(`Offline ${candidate.id}: ${result.reason ?? result.status}`);
    }
    reports.push({ id: candidate.id, status: result.status, reason: result.reason });
  }

  const plannedTrees = [...new Set(plannedLater.flat().filter(({ mode }) => mode === 'tree').map(({ size }) => size))];
  for (const treeSize of plannedTrees) {
    const entries = corpus(memory, treeSize);
    const grouped = new Map<string, string[]>();
    for (const { id } of memory.tree.entriesToTreeItems(entries)) {
      const group = id.split('-')[0];
      grouped.set(group, [...(grouped.get(group) ?? []), id]);
    }
    const treeArtifact = JSON.stringify({
      categories: [...grouped].map(([slug, members]) => ({
        slug, title: slug, description: `Find rules for ${slug} operations.`, members,
      })),
    });
    const tree = withWorkspace((root) => buildFrozenTree(root, executable, memory, entries, () => offlineSession(treeArtifact)));
    if (tree.outcome.status !== 'passed' || !tree.frozen) {
      throw new Error(`Offline tree (${treeSize}): ${tree.outcome.reason ?? tree.outcome.status}`);
    }
    const treeCell = cell('S-scale', 'C', treeSize, 'tree');
    const result = withWorkspace((root) => runScenario(treeCell, root, executable, memory, entries,
      (name, prepared) => offlineSession(offlineArtifact(name, prepared, memory, 'C')), tree.frozen));
    if (result.status !== 'passed') throw new Error(`Offline ${treeCell.id}: ${result.reason ?? result.status}`);
    reports.push({ id: treeCell.id, status: result.status, reason: result.reason });
  }

  // The isolated loopback condition forwards no requests to a model provider.
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'memory-pilot-wire-')));
  const runProbe = async (prepared: ReturnType<typeof configureCodex>, layout: string, markdown: string) => {
    if (!guard || !guardEvidenceRoot) return probeRequest(prepared, layout, markdown);
    const evidenceDir = path.join(guardEvidenceRoot, `wire-probe-${layout}-${Date.now()}`);
    const { result, changedRoles } = await guard.runAsync(evidenceDir, () => probeRequest(prepared, layout, markdown));
    if (changedRoles.length > 0) throw new Error(`Real-home guard restored during preflight: ${changedRoles.join(', ')}`);
    return result;
  };
  try {
    const workspace = path.join(root, 'workspace');
    fs.mkdirSync(workspace);
    const rules = renderFullScaleInstructions(corpus(memory, 20), memory);
    const prepared = configureCodex({ executable, root, workspace, memory, memoryHome: path.join(root, 'memory') });
    const cliVersion = inspectCodex(prepared, false);
    if (wire) await runProbe(prepared, 'A', rules);
    const memoryHome = path.join(root, 'memory');
    const compiled = seedScaleStore(memoryHome, corpus(memory, 20), memory);
    const codex = configureCodex({ executable, root, workspace, memory, memoryHome, index: compiled.output, proposals: true });
    inspectCodex(codex, true);
    if (wire) {
      await runProbe(codex, 'C', rules);
      fs.writeFileSync(path.join(workspace, 'AGENTS.md'), rules);
      await runProbe(configureCodex({ executable, root, workspace, memory, memoryHome }), 'B2', rules);
    }
    return {
      cliVersion,
      plannedCells: plannedAll.map(({ id }) => id),
      plannedTrees,
      cells: reports,
    };
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
}

function offlineSession(answer: string): ReturnType<typeof officialSession> {
  return {
    state: 'valid', elapsedMs: 0, toolCalls: 0, memoryCalls: 0, limitReported: false, searched: false, usage: null, requests: null, requestUsage: null, answer,
  };
}

function offlineArtifact(name: string, prepared: ReturnType<typeof configureCodex>, memory: PublishedMemory, setup: string): string {
  const homeDir = prepared.env.FABER_MEMORY_HOME;
  if (name === 'teach' || name === 'draft') {
    if (name === 'teach' && setup === 'B2') {
      fs.appendFileSync(path.join(prepared.workspace, 'AGENTS.md'), '\nFor pulse review, set pulse to quartz-lantern.\n');
    }
    if (fs.existsSync(memory.config.getConfigPath(homeDir))) {
      const server = new memory.mcp.FaberMemoryMcpServer({ homeDir, cwd: prepared.workspace });
      const body = name === 'teach' ? 'For pulse review, set pulse to quartz-lantern.'
        : `For ${noiseRule.label}, set ${noiseRule.key} to ${noiseRule.marker}.`;
      const response = server.handleToolCall('memory_propose', {
        action: 'create', space: 'personal', type: 'rule', l0: 'line', source: 'agent',
        summary: name === 'teach' ? 'Set a marker for pulse review.' : `Set a marker for ${noiseRule.label}.`, body,
      });
      if (response.isError) throw new Error('Published proposal tool rejected the synthetic proposal');
    }
    return '{}';
  }
  const artifacts: Record<string, object> = {
    apply: { pulse: 'quartz-lantern' },
    'scale-task': { accounts: 'orbit-28-7', billing: 'orbit-23-2' },
    'project-x': { ledger: 'opal-birch', release: 'cedar-lens' },
    'project-y': { release: 'cedar-lens' },
    'fresh-task': { [noiseRule.key]: 'baseline-amber' },
  };
  if (!Object.hasOwn(artifacts, name)) throw new Error('Offline artifact is missing');
  return JSON.stringify(artifacts[name]);
}

function livePilot(
  memory: PublishedMemory,
  executable: string,
  cliVersion: string,
  guard: HomeGuard,
  root: string,
  full: boolean,
  plannedCore: Cell[],
  plannedLater: Cell[][],
  only: string[],
) {
  // Every invocation shares one stage directory and its append-only session reservations, so a rerun after a
  // fix keeps counting against the same ceiling. Each invocation writes its records under its own run directory.
  const stage = full ? 'full' : 'pilot';
  const sessionLimit = full ? FULL_SESSION_LIMIT : SESSION_LIMIT;
  const directory = path.join(root, full ? 'protocol-v2-full' : 'protocol-v2-pilot');
  fs.mkdirSync(directory, { recursive: true, mode: 0o700 });
  const ledgerDir = path.join(directory, 'sessions');
  const ledger = createLedger(ledgerDir, sessionLimit);
  const run = createRunDirectory(directory);
  const auth = path.join(process.env.CODEX_HOME ?? path.join(os.homedir(), '.codex'), 'auth.json');
  const results: Array<Outcome & { id: string }> = [];
  const sessions: SessionRecord[] = [];
  const trees = new Map<number, Outcome>();
  const frozenTrees = new Map<number, string>();

  save(path.join(run, 'manifest.json'), {
    protocol: 2, stage, run: path.basename(run), date: new Date().toISOString(), ownerApproval, profile, cliVersion,
    package: memory.metadata, sessionLimit, nativeMemory,
    ...(only.length > 0 ? { only } : {}),
    core: plannedCore, remaining: plannedLater,
  });

  const launch = (cellId: string) => (name: string, prepared: ReturnType<typeof configureCodex>, prompt: string) => {
    const id = `${cellId}-${name}`;
    const evidence = path.join(run, id);
    fs.mkdirSync(evidence, { mode: 0o700 });
    const isolatedAuth = path.join(prepared.env.CODEX_HOME, 'auth.json');
    fs.copyFileSync(auth, isolatedAuth, fs.constants.COPYFILE_EXCL);
    fs.chmodSync(isolatedAuth, 0o600);
    try {
      const { result, changedRoles } = guard.run(evidence, () => {
        ledger.reserve(id);
        return officialSession(prepared, prompt, evidence);
      });
      const session = changedRoles.length ? { ...result, state: 'invalid-real-home', answer: null } : result;
      const { answer: _answer, ...metrics } = session;
      save(path.join(evidence, 'session.json'), { ...metrics, changedRoles });
      sessions.push({
        cell: cellId, id, usage: metrics.usage, state: metrics.state,
        elapsedMs: metrics.elapsedMs, requests: metrics.requests, toolCalls: metrics.toolCalls,
      });
      if (changedRoles.length > 0) {
        throw new Error(`Real-home guard restored: ${changedRoles.join(', ')}`);
      }
      return session;
    } finally {
      fs.rmSync(isolatedAuth, { force: true });
    }
  };

  const track = (id: string, operation: () => Outcome): Outcome => {
    try {
      return operation();
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Harness error';
      save(path.join(run, `${id}-error.json`), { message });
      const reason = message.startsWith('Real-home') ? message : 'Harness error; see private evidence';
      return { status: 'invalid', reason, stop: true };
    }
  };

  const stopped = executePlan(
    (candidate) => track(candidate.id, () => withWorkspace((workspace) =>
      runScenario(candidate, workspace, executable, memory, corpus(memory, candidate.size), launch(candidate.id), frozenTrees.get(candidate.size)))),
    ledger.available,
    (result) => {
      save(path.join(run, `${result.id}.json`), result);
      results.push(result);
      console.log(`${result.id} ${result.status}${result.reason ? ` (${result.reason})` : ''}`);
    },
    (size) => {
      // 12 FR-07: the tree is built by the product pipeline; each of its model calls is one ledgered session.
      const built = track(`tree-build-${size}`, () => withWorkspace((workspace) => {
        const callsDir = path.join(run, `tree-${size}-calls`);
        const { result, changedRoles } = guard.run(callsDir, () => buildProductTree(workspace, executable, memory,
          corpus(memory, size), { cell: `tree-${size}`, callsDir, ledgerDir, sessionLimit, auth }));
        if (changedRoles.length > 0) throw new Error(`Real-home guard restored: ${changedRoles.join(', ')}`);
        if (result.frozen !== undefined) {
          frozenTrees.set(size, result.frozen);
          fs.writeFileSync(path.join(run, `frozen-tree-${size}.json`), result.frozen, { mode: 0o600, flag: 'wx' });
        }
        return result.outcome;
      }));
      trees.set(size, built);
      save(path.join(run, `tree-build-${size}.json`), built);
      return built;
    },
    plannedCore,
    plannedLater,
    (result) => {
      // 14 FR-05: rerun once when a cell missed its request budget or had no request records.
      const budget = requestBudget(result);
      return budget !== undefined && requestBudgetStatus(budget, [cellRequests(sessions, result.id)]) !== 'met';
    },
  );
  const compareFor = (size: number) => {
    const flat = results.find(({ id }) => id === `S-scale-${size}-C`);
    const treeCell = results.find(({ id }) => id === `S-scale-${size}-C-tree`);
    const paired = flat?.renderedMode === 'flat' && treeCell?.renderedMode === 'tree'
      && flat.corpusHash === treeCell.corpusHash && flat.taskHash === treeCell.taskHash
      && Array.isArray(flat.targets) && Array.isArray(treeCell.targets);
    return paired
      ? compareFlatAndTreeTargets(flat.targets as ScaleTargetResult[], treeCell.targets as ScaleTargetResult[])
      : 'unpaired';
  };
  const treeSizes = [...new Set(plannedLater.flat().filter(({ mode }) => mode === 'tree').map(({ size }) => size))];
  const scaleComparisons = Object.fromEntries(treeSizes.map((size) => [String(size), compareFor(size)]));
  const summary = {
    protocol: 2, stage, run: path.basename(run), cliVersion, profile, packageVersion: memory.metadata.version,
    ...(only.length > 0 ? { only } : {}),
    sessionsUsed: ledger.used(), sessionLimit, stopped: stopped ?? null,
    tree: trees.get(300) ?? null,
    trees: Object.fromEntries([...trees.entries()].map(([size, outcome]) => [String(size), outcome])),
    results, nativeMemory,
    scaleComparison: scaleComparisons['300'] ?? 'unpaired',
    scaleComparisons,
    taskUsage: sessions.map((session) => ({ ...session, uncached_input_tokens: uncachedInputTokens(session.usage) })),
    taskUsageTotals: sumUsage(sessions.map(({ usage }) => usage)),
    treeBuildUsage: Object.fromEntries([...trees.entries()].map(([size, outcome]) => [String(size), {
      calls: outcome.calls ?? null, input_tokens: outcome.input_tokens ?? null,
      cached_input_tokens: outcome.cached_input_tokens ?? null, uncached_input_tokens: outcome.uncached_input_tokens ?? null,
      output_tokens: outcome.output_tokens ?? null, wallMs: outcome.wallMs ?? null, coverage: outcome.coverage ?? null,
    }])),
  };
  const scaleIndex = scaleIndexRows(results, sessions);
  save(path.join(run, 'summary.json'), { ...summary, scaleIndex: scaleIndex.rows, scaleRepeats: scaleIndex.ranges });
  fs.writeFileSync(path.join(run, 'usage.md'), `${renderUsageTable(sessions)}\n`, { flag: 'wx', mode: 0o600 });
  fs.writeFileSync(path.join(run, 'scale-index.md'), `${renderScaleIndexTable(scaleIndex.rows)}\n`, { flag: 'wx', mode: 0o600 });
  if (stopped !== undefined) process.exitCode = 1;
}

export function parseCliArgs(args: string[]) {
  const usage = 'Usage: node dist/bench/codex-pilot.js --package-prefix <temporary npm prefix> [--version <semver>] [--full] [--only <selector,...>] [--repeat <n>] [--wire-check | --live]';
  let prefix: string | undefined;
  let expectedVersion = VERSION;
  let mode: '--wire-check' | '--live' | undefined;
  let full = false;
  let repeat = 1;
  const only: string[] = [];
  for (let i = 0; i < args.length; i += 1) {
    const arg = args[i];
    if (arg === '--package-prefix') {
      prefix = args[++i];
    } else if (arg === '--version') {
      expectedVersion = args[++i] ?? '';
    } else if (arg === '--full') {
      full = true;
    } else if (arg === '--repeat') {
      repeat = Number(args[++i]);
      if (!Number.isInteger(repeat) || repeat < 1) throw new Error(usage);
    } else if (arg === '--only') {
      const raw = args[++i];
      if (!raw) throw new Error(usage);
      const parts = raw.split(',').map((part) => part.trim());
      if (parts.some((part) => part.length === 0)) throw new Error(usage);
      only.push(...parts);
    } else if ((arg === '--wire-check' || arg === '--live') && mode === undefined) {
      mode = arg;
    } else {
      throw new Error(usage);
    }
  }
  if (!prefix || !expectedVersion) {
    throw new Error(usage);
  }
  return { prefix, expectedVersion, mode, full, repeat, only: [...new Set(only)] };
}

async function main(args: string[]) {
  const { prefix, expectedVersion, mode, full, repeat, only } = parseCliArgs(args);
  const live = mode === '--live';
  const wire = live || mode === '--wire-check';
  const allFullCells = [...core, ...fullRemaining.flat()];
  const filtered = filterPlan(core, full ? fullRemaining : remaining, only, allFullCells);
  // 14 FR-05: one session per scale cell unless --repeat asks for more.
  const plannedCore = withRepeats([filtered.core], repeat)[0];
  const plannedLater = withRepeats(filtered.remaining, repeat);
  const root = path.join(os.homedir(), '.faber', 'bench-runs');
  const guard = wire ? new HomeGuard(os.homedir(), path.join(root, 'real-home-guard')) : undefined;
  guard?.reconcile();
  const memory = await loadPublished(prefix, checkout, expectedVersion);
  const executable = executablePath();
  const report = await preflight(memory, executable, wire, plannedCore, plannedLater, guard, path.join(root, 'real-home-guard'));
  if (live && guard) livePilot(memory, executable, report.cliVersion, guard, root, full, plannedCore, plannedLater, only);
  else console.log(JSON.stringify({
    protocol: 2, stage: full ? 'full' : 'pilot', ...(only.length > 0 ? { only } : {}),
    profile, package: memory.metadata, liveSessions: 0, nativeMemory, ...report,
  }, null, 2));
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  try {
    await main(process.argv.slice(2));
  } catch (error) {
    console.error(error instanceof Error ? error.message : 'Benchmark failed');
    process.exitCode = 1;
  }
}
