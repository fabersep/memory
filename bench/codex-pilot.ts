import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';
import { configureCodex, executablePath, inspectCodex, officialSession, probeRequest, profile } from './codex-session.js';
import { HomeGuard } from './guard.js';
import { cell, compareFlatAndTreeTargets, core, createLedger, createRunDirectory, executePlan, remaining, SESSION_LIMIT, type Outcome, type ScaleTargetResult } from './pilot-plan.js';
import { buildFrozenTree, noiseRule, runScenario } from './pilot-scenarios.js';
import { loadPublished, VERSION, type PublishedMemory } from './published.js';
import { buildScaleCorpus, renderFullScaleInstructions, seedScaleStore } from './scale-fixture.js';

const checkout = fileURLToPath(new URL('../../', import.meta.url));
const ownerApproval = { protocol: 'Benchmark Evidence Protocol v2', date: '2026-12-05' };
const nativeMemory = { setup: 'B', status: 'unavailable', reason: 'No verified native seeding and retrieval path' };

function save(file: string, value: unknown) {
  fs.writeFileSync(file, JSON.stringify(value, null, 2) + '\n', { flag: 'wx', mode: 0o600, flush: true });
}

function corpus(memory: PublishedMemory, size: number) {
  return buildScaleCorpus(size, memory.config.defaultConfig().tokenBudget, memory, true);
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

async function preflight(memory: PublishedMemory, executable: string, wire: boolean, guard?: HomeGuard, guardEvidenceRoot?: string) {
  const reports = [];
  for (const candidate of [...core, ...remaining.flat()].filter(({ size, setup }) => size === 20 || setup === 'C')) {
    if (candidate.mode === 'tree') continue;
    const result = withWorkspace((root) => runScenario(candidate, root, executable, memory,
      corpus(memory, candidate.size), (name, prepared) => offlineSession(offlineArtifact(name, prepared, memory, candidate.setup))));
    if (result.status !== 'passed') {
      throw new Error(`Offline ${candidate.id}: ${result.reason ?? result.status}`);
    }
    reports.push({ id: candidate.id, status: result.status, reason: result.reason });
  }

  const entries = corpus(memory, 300);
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
    throw new Error(`Offline tree: ${tree.outcome.reason ?? tree.outcome.status}`);
  }
  const treeCell = cell('S-scale', 'C', 300, 'tree');
  const result = withWorkspace((root) => runScenario(treeCell, root, executable, memory, entries,
    (name, prepared) => offlineSession(offlineArtifact(name, prepared, memory, 'C')), tree.frozen));
  if (result.status !== 'passed') throw new Error(`Offline ${treeCell.id}: ${result.reason ?? result.status}`);
  reports.push({ id: treeCell.id, status: result.status, reason: result.reason });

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
    return { cliVersion, cells: reports };
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
}

function offlineSession(answer: string): ReturnType<typeof officialSession> {
  return {
    state: 'valid', elapsedMs: 0, toolCalls: 0, memoryCalls: 0, limitReported: false, searched: false, usage: null, answer,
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

function livePilot(memory: PublishedMemory, executable: string, cliVersion: string, guard: HomeGuard, root: string) {
  // Every invocation shares one pilot directory and its append-only session reservations, so a rerun after a
  // fix keeps counting against the same ceiling. Each invocation writes its records under its own run directory.
  const directory = path.join(root, 'protocol-v2-pilot');
  fs.mkdirSync(directory, { recursive: true, mode: 0o700 });
  const ledger = createLedger(path.join(directory, 'sessions'));
  const run = createRunDirectory(directory);
  const auth = path.join(process.env.CODEX_HOME ?? path.join(os.homedir(), '.codex'), 'auth.json');
  const results: Array<Outcome & { id: string }> = [];
  const sessions: Array<{ cell: string; id: string; usage: Record<string, unknown> | null; state: string }> = [];
  let tree: Outcome | undefined;
  let frozen: string | undefined;

  save(path.join(run, 'manifest.json'), {
    protocol: 2, run: path.basename(run), date: new Date().toISOString(), ownerApproval, profile, cliVersion,
    package: memory.metadata, sessionLimit: SESSION_LIMIT, nativeMemory,
    core, remaining,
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
      sessions.push({ cell: cellId, id, usage: metrics.usage, state: metrics.state });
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
      runScenario(candidate, workspace, executable, memory, corpus(memory, candidate.size), launch(candidate.id), frozen))),
    ledger.available,
    (result) => {
      save(path.join(run, `${result.id}.json`), result);
      results.push(result);
      console.log(`${result.id} ${result.status}${result.reason ? ` (${result.reason})` : ''}`);
    },
    () => {
      tree = track('tree-build', () => withWorkspace((workspace) => {
        const result = buildFrozenTree(workspace, executable, memory, corpus(memory, 300), launch('tree-300'));
        frozen = result.frozen;
        if (frozen !== undefined) fs.writeFileSync(path.join(run, 'frozen-tree-300.json'), frozen, { mode: 0o600, flag: 'wx' });
        return result.outcome;
      }));
      save(path.join(run, 'tree-build.json'), tree);
      return tree;
    },
  );
  const flat = results.find(({ id }) => id === 'S-scale-300-C');
  const treeCell = results.find(({ id }) => id === 'S-scale-300-C-tree');
  const treePaired = flat?.renderedMode === 'flat' && treeCell?.renderedMode === 'tree'
    && flat.corpusHash === treeCell.corpusHash && flat.taskHash === treeCell.taskHash
    && Array.isArray(flat.targets) && Array.isArray(treeCell.targets);
  const summary = {
    protocol: 2, run: path.basename(run), cliVersion, profile, packageVersion: memory.metadata.version,
    sessionsUsed: ledger.used(), stopped: stopped ?? null, tree: tree ?? null, results, nativeMemory,
    scaleComparison: treePaired
      ? compareFlatAndTreeTargets(flat.targets as ScaleTargetResult[], treeCell.targets as ScaleTargetResult[])
      : 'unpaired',
    taskUsage: sessions.filter(({ cell }) => cell !== 'tree-300'),
    treeBuildUsage: sessions.filter(({ cell }) => cell === 'tree-300'),
  };
  save(path.join(run, 'summary.json'), summary);
  if (stopped !== undefined) process.exitCode = 1;
}

function parseCliArgs(args: string[]) {
  let prefix: string | undefined;
  let expectedVersion = VERSION;
  let mode: '--wire-check' | '--live' | undefined;
  for (let i = 0; i < args.length; i += 1) {
    const arg = args[i];
    if (arg === '--package-prefix') {
      prefix = args[++i];
    } else if (arg === '--version') {
      expectedVersion = args[++i] ?? '';
    } else if ((arg === '--wire-check' || arg === '--live') && mode === undefined) {
      mode = arg;
    } else {
      throw new Error('Usage: node dist/bench/codex-pilot.js --package-prefix <temporary npm prefix> [--version <semver>] [--wire-check | --live]');
    }
  }
  if (!prefix || !expectedVersion) {
    throw new Error('Usage: node dist/bench/codex-pilot.js --package-prefix <temporary npm prefix> [--version <semver>] [--wire-check | --live]');
  }
  return { prefix, expectedVersion, mode };
}

async function main(args: string[]) {
  const { prefix, expectedVersion, mode } = parseCliArgs(args);
  const live = mode === '--live';
  const wire = live || mode === '--wire-check';
  const root = path.join(os.homedir(), '.faber', 'bench-runs');
  const guard = wire ? new HomeGuard(os.homedir(), path.join(root, 'real-home-guard')) : undefined;
  guard?.reconcile();
  const memory = await loadPublished(prefix, checkout, expectedVersion);
  const executable = executablePath();
  const report = await preflight(memory, executable, wire, guard, path.join(root, 'real-home-guard'));
  if (live && guard) livePilot(memory, executable, report.cliVersion, guard, root);
  else console.log(JSON.stringify({ protocol: 2, profile, package: memory.metadata, liveSessions: 0, nativeMemory, ...report }, null, 2));
}

try {
  await main(process.argv.slice(2));
} catch (error) {
  console.error(error instanceof Error ? error.message : 'Benchmark failed');
  process.exitCode = 1;
}
