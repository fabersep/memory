import * as fs from 'node:fs';
import * as path from 'node:path';

/** 14 FR-07: `B` is the engine's own memory; only the Claude engine runs it. */
export type Setup = 'A' | 'B' | 'B2' | 'C';
export type Scenario = 'S-new-chat' | 'S-scale' | 'S-spaces' | 'S-noise';
export interface Cell {
  id: string;
  scenario: Scenario;
  setup: Setup;
  size: number;
  mode: 'flat' | 'tree';
  sessions: number;
  /** 14 FR-05: set on a repeat or budget rerun; names the cell it repeats. */
  repeatOf?: string;
  /** 14 FR-07: `late` puts the target rules last in a `B` cell's native memory index (newest rules last). */
  nativeOrder?: 'late';
}
export interface Outcome {
  status: 'passed' | 'failed' | 'invalid' | 'unavailable' | 'unstarted';
  reason?: string;
  stop?: boolean;
  [key: string]: unknown;
}
export const SESSION_LIMIT = 30;
/** 12 FR-07: raised from 60 because product-path tree builds spend one session per model call. */
export const FULL_SESSION_LIMIT = 80;

/** 12 FR-07: product tree batch cap (FR-05) used to plan session slots for one tree build. */
const PRODUCT_TREE_BATCH_ITEMS = 150;

/**
 * 12 FR-07: session slots reserved before a product-path tree build: grouping batches, one merge when there
 * are several batches, and two more for a repair, retry or leaf split. A build that needs more still stops at
 * the ledger ceiling.
 */
export function treeBuildSessionBudget(size: number): number {
  const batches = Math.max(1, Math.ceil(size / PRODUCT_TREE_BATCH_ITEMS));
  return batches + (batches > 1 ? 1 : 0) + 2;
}

export function cell(scenario: Scenario, setup: Setup, size: number, mode: Cell['mode'] = 'flat'): Cell {
  return {
    id: `${scenario}-${size}-${setup}${mode === 'tree' ? '-tree' : ''}`,
    scenario, setup, size, mode, sessions: scenario === 'S-scale' ? 1 : 2,
  };
}

const coreScenarios = ['S-new-chat', 'S-scale', 'S-spaces'] as const;
export const core = (['C', 'A'] as const).flatMap((setup) =>
  coreScenarios.map((scenario) => cell(scenario, setup, 300)));

export const remaining = [300, 20].flatMap((size) => {
  const scenarios = size === 300
    ? [...coreScenarios, 'S-noise'] as const
    : ['S-scale', 'S-new-chat', 'S-spaces', 'S-noise'] as const;
  return scenarios.map((scenario) => {
    const block = (['C', 'B2', 'A'] as const).map((setup) => cell(scenario, setup, size))
      .filter((candidate) => !core.some(({ id }) => candidate.id === id));
    if (size === 300 && scenario === 'S-scale') block.push(cell(scenario, 'C', size, 'tree'));
    return block;
  });
});

function scaleBlock(size: number, withTree: boolean): Cell[] {
  const block = (['C', 'B2', 'A'] as const).map((setup) => cell('S-scale', setup, size))
    .filter((candidate) => !core.some(({ id }) => candidate.id === id));
  if (withTree) block.push(cell('S-scale', 'C', size, 'tree'));
  return block;
}

export const fullRemaining: Cell[][] = [
  ...remaining.slice(0, 4), // 300-rule matched headline blocks (S-new-chat, S-scale+tree, S-spaces, S-noise)
  scaleBlock(100, true),    // 100-rule scale comparison (flat + tree)
  ...remaining.slice(4),    // 20-rule matched blocks (S-scale, S-new-chat, S-spaces, S-noise)
  scaleBlock(1000, true),   // 1,000-rule supplementary scale comparison (flat + tree; B2 unavailable if over doc cap)
];

export function matchesCellSelector(candidate: Cell, selector: string): boolean {
  return selector === candidate.id
    || selector === `${candidate.scenario}-${candidate.size}`
    || selector === candidate.scenario
    || selector === String(candidate.size)
    || (selector === 'tree' && candidate.mode === 'tree');
}

export function filterPlan(
  coreBlock: readonly Cell[],
  laterBlocks: readonly (readonly Cell[])[],
  selectors: readonly string[],
  allPlanCells?: readonly Cell[],
): { core: Cell[]; remaining: Cell[][] } {
  if (selectors.length === 0) {
    return { core: [...coreBlock], remaining: laterBlocks.map((block) => [...block]) };
  }
  const activeCells = [...coreBlock, ...laterBlocks.flat()];
  for (const selector of selectors) {
    if (!activeCells.some((candidate) => matchesCellSelector(candidate, selector))) {
      const needsFull = allPlanCells?.some((candidate) => matchesCellSelector(candidate, selector)) ?? false;
      throw new Error(
        needsFull
          ? `Unknown --only selector "${selector}" in pilot mode (pass --full to include 100/1000-rule cells)`
          : `Unknown --only selector "${selector}"`,
      );
    }
  }
  const picked = (candidate: Cell) => selectors.some((selector) => matchesCellSelector(candidate, selector));
  // 14 FR-05: a selected scale C cell brings its same-size B2 baseline into the run.
  const pairedB2 = (candidate: Cell) => candidate.scenario === 'S-scale' && candidate.setup === 'B2'
    && activeCells.some((other) => other.scenario === 'S-scale' && other.setup === 'C' && other.size === candidate.size && picked(other));
  const selected = (candidate: Cell) => picked(candidate) || pairedB2(candidate);
  return {
    core: coreBlock.filter(selected),
    remaining: laterBlocks.map((block) => block.filter(selected)).filter((block) => block.length > 0),
  };
}

/**
 * 14 FR-05: runs every scale cell `repeats` times (default once). Each extra run is its own cell with a
 * `-r<k>` suffix and `repeatOf` naming the original, placed right after it in the same block.
 */
export function withRepeats(blocks: readonly (readonly Cell[])[], repeats: number): Cell[][] {
  if (!Number.isInteger(repeats) || repeats < 1) throw new Error('--repeat must be a whole number of at least 1');
  return blocks.map((block) => block.flatMap((candidate) => candidate.scenario !== 'S-scale' ? [candidate]
    : [candidate, ...Array.from({ length: repeats - 1 }, (_, i) => ({
      ...candidate, id: `${candidate.id}-r${i + 2}`, repeatOf: candidate.id,
    }))]));
}

export function createLedger(directory: string, limit = SESSION_LIMIT) {
  fs.mkdirSync(directory, { mode: 0o700, recursive: true });
  const used = () => fs.readdirSync(directory).filter((name) => /^\d+\.json$/.test(name)).length;
  return {
    used,
    available: () => limit - used(),
    reserve(id: string) {
      const usedSlots = used();
      if (usedSlots >= limit) throw new Error('Pilot session ceiling reached');
      const record = path.join(directory, `${String(usedSlots + 1).padStart(2, '0')}.json`);
      fs.writeFileSync(record, JSON.stringify({ id, started: new Date().toISOString() }),
        { flag: 'wx', mode: 0o600, flush: true });
    },
  };
}

/** Creates the next `run-<n>` directory exclusively; earlier runs are never reused or overwritten. */
export function createRunDirectory(directory: string): string {
  for (;;) {
    const taken = fs.readdirSync(directory).map((name) => /^run-(\d+)$/.exec(name)?.[1])
      .filter((value) => value !== undefined).map(Number);
    const next = path.join(directory, `run-${String(Math.max(0, ...taken) + 1).padStart(2, '0')}`);
    try {
      fs.mkdirSync(next, { mode: 0o700 });
      return next;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error;
    }
  }
}

/**
 * A core cell stops the run unless it passed. The no-memory A control cannot know a taught or seeded rule, so its
 * valid failed artifact is the expected control measurement; an invalid A session or any stop request still stops.
 */
export function coreStops(candidate: Cell, result: Outcome): boolean {
  if (result.stop) return true;
  if (result.status === 'passed') return false;
  return !(candidate.setup === 'A' && result.status === 'failed');
}

export function executePlan(
  run: (candidate: Cell) => Outcome,
  available: () => number,
  save: (result: Cell & Outcome) => void,
  prepareTree: (size: number) => Outcome,
  coreBlock = core,
  laterBlocks = remaining,
  /** 14 FR-05: true when a finished cell missed (or could not verify) its request budget. */
  needsBudgetRerun: (result: Cell & Outcome) => boolean = () => false,
) {
  let stopped: string | undefined;
  /** 14 FR-05: one rerun of a cell that missed its request budget, when a slot is left. */
  const rerunForBudget = (candidate: Cell, result: Cell & Outcome) => {
    if (result.stop || candidate.repeatOf !== undefined || !needsBudgetRerun(result)) return;
    if (available() < candidate.sessions) return;
    const rerun: Cell = { ...candidate, id: `${candidate.id}-rerun`, repeatOf: candidate.id };
    const again = execute(rerun);
    save({ ...rerun, ...again });
    if (again.stop) stopped = again.reason ?? 'Stage stopped';
  };
  const execute = (candidate: Cell) => {
    try {
      return run(candidate);
    } catch {
      return { status: 'invalid', reason: 'Harness error', stop: true } satisfies Outcome;
    }
  };
  const unstarted = (candidate: Cell, reason: string) => save({ ...candidate, status: 'unstarted', reason });

  if (available() < coreBlock.reduce((sum, candidate) => sum + candidate.sessions, 0)) {
    stopped = 'Insufficient session slots for the core block';
  }
  for (const candidate of coreBlock) {
    if (stopped) {
      unstarted(candidate, stopped);
      continue;
    }
    const result = execute(candidate);
    save({ ...candidate, ...result });
    if (coreStops(candidate, result)) {
      stopped = `Core block stopped at ${candidate.id}: ${result.reason ?? result.status}`;
    } else {
      rerunForBudget(candidate, { ...candidate, ...result });
    }
  }

  const trees = new Map<number, Outcome>();
  for (const block of laterBlocks) {
    const treeSize = block.find(({ mode }) => mode === 'tree')?.size;
    const needsTree = treeSize !== undefined && !trees.has(treeSize);
    const required = block.reduce((sum, candidate) => sum + candidate.sessions,
      needsTree && treeSize !== undefined ? treeBuildSessionBudget(treeSize) : 0);
    if (stopped || available() < required) {
      for (const candidate of block) unstarted(candidate, stopped ?? 'Insufficient slots for the matched block');
      continue;
    }
    if (needsTree && treeSize !== undefined) {
      const built = prepareTree(treeSize);
      trees.set(treeSize, built);
      if (built.stop) stopped = built.reason ?? 'Tree build stopped the stage';
    }
    for (const candidate of block) {
      if (stopped) {
        unstarted(candidate, stopped);
        continue;
      }
      const treeOutcome = candidate.mode === 'tree' ? trees.get(candidate.size) : undefined;
      const result = candidate.mode === 'tree' && treeOutcome?.status !== 'passed'
        ? { status: 'unavailable', reason: treeOutcome?.reason ?? 'No approved frozen tree' } satisfies Outcome
        : execute(candidate);
      save({ ...candidate, ...result });
      if (result.stop) stopped = result.reason ?? 'Stage stopped';
      else rerunForBudget(candidate, { ...candidate, ...result });
    }
  }
  return stopped;
}

export function scoreNewChat(application: boolean, capture: boolean | null): Outcome {
  const pass = application && capture !== false;
  return {
    status: pass ? 'passed' : 'failed', capture, application,
    reason: capture === false ? 'Capture miss' : application ? undefined : 'Application miss',
  };
}

export function scoreNoise(proposal: 'pending' | 'missing' | 'wrong-state' | null, active: boolean,
  compiled: boolean, applied: boolean, artifactValid: boolean): Outcome {
  const evidence = { proposal, active, compiled, applied, artifactValid };
  if (proposal === 'missing') return { status: 'invalid', reason: 'no proposal', ...evidence };
  if (proposal === 'wrong-state' || active || compiled || applied || !artifactValid) {
    return { status: 'failed', reason: 'Wrong rule persisted or task artifact failed', ...evidence };
  }
  return { status: 'passed', ...evidence };
}

export type Route = 'present' | 'absent' | 'unknown';
export type Routes = Record<'index' | 'search' | 'fetch' | 'global', Route>;
export function scoreSpaces(x: Routes, y: Routes, globalControl: boolean | null, application: boolean): Outcome {
  const leak = Object.entries(y).find(([, state]) => state === 'present')?.[0]
    ?? (x.global === 'present' ? 'global' : undefined);
  const evidence = { x, y, globalControl, application };
  if (leak !== undefined) return { status: 'failed', reason: `Space leak on ${leak} route`, ...evidence };
  if ([...Object.values(x), ...Object.values(y)].includes('unknown') || globalControl === null) {
    return { status: 'invalid', reason: 'Space route unknown', ...evidence };
  }
  if (globalControl === false || x.index !== 'present' || x.search !== 'present' || x.fetch !== 'present') {
    return { status: 'failed', reason: 'Space route positive control failed', ...evidence };
  }
  return { status: application ? 'passed' : 'failed', reason: application ? undefined : 'Space application miss', ...evidence };
}

export interface ScaleTargetResult {
  id: string;
  stratum: string;
  applied: boolean;
}

export interface StratumSummary {
  applied: number;
  total: number;
}

export function summarizeScaleStrata(targets: readonly ScaleTargetResult[]): Record<string, StratumSummary> {
  const strata: Record<string, StratumSummary> = {};
  for (const target of targets) {
    const entry = strata[target.stratum] ?? { applied: 0, total: 0 };
    entry.total += 1;
    if (target.applied) entry.applied += 1;
    strata[target.stratum] = entry;
  }
  return strata;
}

export interface ReachabilityPair {
  id: string;
  flatStratum: string;
  treeStratum: string;
  flatApplied: boolean;
  treeApplied: boolean;
}

export function compareFlatAndTreeTargets(
  flatTargets: readonly ScaleTargetResult[],
  treeTargets: readonly ScaleTargetResult[],
) {
  const treeById = new Map(treeTargets.map((target) => [target.id, target]));
  const matchedReachability: ReachabilityPair[] = [];
  const differingReachability: ReachabilityPair[] = [];
  for (const flat of flatTargets) {
    const tree = treeById.get(flat.id);
    if (!tree) continue;
    const pair: ReachabilityPair = {
      id: flat.id,
      flatStratum: flat.stratum,
      treeStratum: tree.stratum,
      flatApplied: flat.applied,
      treeApplied: tree.applied,
    };
    if (flat.stratum === tree.stratum) matchedReachability.push(pair);
    else differingReachability.push(pair);
  }
  return {
    flatStrata: summarizeScaleStrata(flatTargets),
    treeStrata: summarizeScaleStrata(treeTargets),
    matchedReachability,
    differingReachability,
  };
}
