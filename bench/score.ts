// Metrics, memory-state guard, aggregation and report for the benchmark (feature 05, FR-03, FR-05, FR-08, FR-10).
import type { Profile, SetupDef, SetupId } from './suite.js';

export interface SessionMetrics {
  uncachedInput: number | null;
  cacheRead: number | null;
  cacheWrite: number | null;
  output: number | null;
  firstTurnInput: number | null;
  cacheHitRate: number | null;
  toolCalls: number;
  memoryToolCalls: number;
  wallMs: number | null;
  realCostUsd: number | null;
}

export interface StartState {
  builtInMemory: boolean;
  builtInMemoryPath: string | null;
  faberMemory: boolean;
}

type Ev = Record<string, any>;

export function parseEvents(lines: string[]): Ev[] {
  const out: Ev[] = [];
  for (const l of lines) {
    const t = l.trim();
    if (!t.startsWith('{')) continue;
    try {
      out.push(JSON.parse(t));
    } catch {
      /* partial line from a killed session */
    }
  }
  return out;
}

export function startState(init: Ev): StartState {
  const auto = init.memory_paths?.auto ?? null;
  const servers: Ev[] = Array.isArray(init.mcp_servers) ? init.mcp_servers : [];
  return {
    builtInMemory: Boolean(auto),
    builtInMemoryPath: auto,
    faberMemory: servers.some((s) => s.name === 'faber-memory' && s.status === 'connected'),
  };
}

/** BM-08, BM-09, BM-37: null when the state fits the setup, otherwise why the run is invalid. */
export function memoryStateProblem(state: StartState, setup: SetupDef, profile: Profile): string | null {
  if (state.faberMemory !== setup.faberMemory) {
    return setup.faberMemory ? 'FaberSEP Memory MCP server not loaded' : 'FaberSEP Memory MCP server loaded';
  }
  if (state.builtInMemory !== setup.builtInMemory) {
    if (!setup.builtInMemory && !profile.builtInMemoryOffSwitch) return null; // annotated, BM-09
    return setup.builtInMemory ? 'built-in memory off' : 'built-in memory on';
  }
  return null;
}

function isMemoryTool(name: string, input: Ev, memoryPath: string | null): boolean {
  if (name.startsWith('mcp__faber-memory__')) return true;
  const target = String(input?.file_path ?? input?.path ?? '');
  return Boolean(memoryPath && target.startsWith(memoryPath));
}

/** BM-25, BM-26: metrics from the CLI's own usage output; unreported fields stay null. */
export function sessionMetrics(events: Ev[], profile: Profile, memoryPath: string | null = null): SessionMetrics {
  const result = events.find((e) => e.type === 'result');
  const usage = result?.usage;
  const num = (v: unknown) => (typeof v === 'number' ? v : null);
  const uncachedInput = num(usage?.input_tokens);
  const cacheRead = num(usage?.cache_read_input_tokens);
  const cacheWrite = num(usage?.cache_creation_input_tokens);
  const output = num(usage?.output_tokens);
  const firstAssistant = events.find((e) => e.type === 'assistant' && e.message?.usage);
  const fu = firstAssistant?.message?.usage;
  const firstTurnInput = fu
    ? (fu.input_tokens ?? 0) + (fu.cache_read_input_tokens ?? 0) + (fu.cache_creation_input_tokens ?? 0)
    : null;
  let toolCalls = 0;
  let memoryToolCalls = 0;
  for (const e of events) {
    if (e.type !== 'assistant') continue;
    for (const c of e.message?.content ?? []) {
      if (c.type !== 'tool_use') continue;
      toolCalls++;
      if (isMemoryTool(String(c.name), c.input, memoryPath)) memoryToolCalls++;
    }
  }
  const totalInput =
    uncachedInput !== null && cacheRead !== null && cacheWrite !== null ? uncachedInput + cacheRead + cacheWrite : null;
  return {
    uncachedInput,
    cacheRead,
    cacheWrite,
    output,
    firstTurnInput,
    cacheHitRate: totalInput && cacheRead !== null ? cacheRead / totalInput : null,
    toolCalls,
    memoryToolCalls,
    wallMs: num(result?.duration_ms),
    realCostUsd: num(result?.total_cost_usd),
  };
}

/** FR-08 cost formulas; null without profile prices. */
export function costs(m: SessionMetrics, profile: Profile): { cacheNeutral: number; real: number } | null {
  const p = profile.prices;
  if (!p || m.uncachedInput === null || m.cacheRead === null || m.cacheWrite === null || m.output === null) return null;
  const M = 1_000_000;
  const allInput = m.uncachedInput + m.cacheRead + m.cacheWrite;
  return {
    cacheNeutral: (allInput * p.input + m.output * p.output) / M,
    real: (m.uncachedInput * p.input + m.cacheRead * p.cacheRead + m.cacheWrite * p.cacheWrite + m.output * p.output) / M,
  };
}

export type RunStatus = 'valid' | 'invalid' | 'failed';

export interface RunRecord {
  key: string;
  status: RunStatus;
  reason?: string;
  profile: string;
  scenario: string;
  setup: SetupId;
  rule: string;
  rep: number;
  teachVariant: string;
  capture: boolean | null; // null for A
  captureChannels: string[];
  scopeMismatch: boolean;
  ownerActions: number;
  apply: boolean | null;
  evidence: string;
  startupIndexStable: boolean | null;
  builtInMemoryAnnotated: boolean;
  teach: SessionMetrics | null;
  test: SessionMetrics | null;
  manifest: Record<string, unknown>;
}

export function median(xs: number[]): number | null {
  if (xs.length === 0) return null;
  const s = [...xs].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}

/** BM-04: rules whose test passes in A on this profile. */
export function guessableRules(runs: RunRecord[]): string[] {
  return [...new Set(runs.filter((r) => r.status === 'valid' && r.setup === 'A' && r.apply === true).map((r) => r.rule))].sort();
}

export interface SetupTotals {
  setup: SetupId;
  apply: [number, number];
  capture: [number, number] | null;
  ownerActions: number;
  scopeMismatches: number;
  testInput: { median: number | null; min: number | null; max: number | null };
  firstTurnInput: number | null;
  cacheHitRate: number | null;
  toolCalls: number | null;
  memoryToolCalls: number | null;
  wallMs: number | null;
  realCostUsd: number;
  annotated: boolean;
}

const totalInput = (m: SessionMetrics | null) =>
  m && m.uncachedInput !== null && m.cacheRead !== null && m.cacheWrite !== null
    ? m.uncachedInput + m.cacheRead + m.cacheWrite
    : null;

/** Totals per setup over valid runs of non-guessable rules (FR-03, FR-08, BM-38). */
export function totals(runs: RunRecord[], setupIds: SetupId[]): SetupTotals[] {
  const guess = new Set(guessableRules(runs));
  return setupIds.map((setup) => {
    const rs = runs.filter((r) => r.setup === setup && r.status === 'valid' && !guess.has(r.rule));
    const inputs = rs.map((r) => totalInput(r.test)).filter((x): x is number => x !== null);
    const vals = (f: (m: SessionMetrics) => number | null) =>
      rs.map((r) => (r.test ? f(r.test) : null)).filter((x): x is number => x !== null);
    const cap = rs.filter((r) => r.capture !== null);
    return {
      setup,
      apply: [rs.filter((r) => r.apply).length, rs.length],
      capture: cap.length ? [cap.filter((r) => r.capture).length, cap.length] : null,
      ownerActions: rs.reduce((a, r) => a + r.ownerActions, 0),
      scopeMismatches: rs.filter((r) => r.scopeMismatch).length,
      testInput: {
        median: median(inputs),
        min: inputs.length ? Math.min(...inputs) : null,
        max: inputs.length ? Math.max(...inputs) : null,
      },
      firstTurnInput: median(vals((m) => m.firstTurnInput)),
      cacheHitRate: median(vals((m) => m.cacheHitRate)),
      toolCalls: median(vals((m) => m.toolCalls)),
      memoryToolCalls: median(vals((m) => m.memoryToolCalls)),
      wallMs: median(vals((m) => m.wallMs)),
      realCostUsd: rs.reduce((a, r) => a + (r.teach?.realCostUsd ?? 0) + (r.test?.realCostUsd ?? 0), 0),
      annotated: rs.some((r) => r.builtInMemoryAnnotated),
    };
  });
}

const kN = (x: [number, number] | null) => (x ? `${x[0]}/${x[1]}` : 'n/a');
const n = (x: number | null, digits = 0) => (x === null ? 'n/a' : x.toFixed(digits));

/** BM-20: profile needs a rerun one tier up when every available setup among B and C applies at most 20%. */
export function needsTierUp(t: SetupTotals[]): boolean {
  const mem = t.filter((x) => (x.setup === 'B' || x.setup === 'C') && x.apply[1] > 0);
  return mem.length > 0 && mem.every((x) => x.apply[0] / x.apply[1] <= 0.2);
}

export function renderReport(title: string, runs: RunRecord[], setupIds: SetupId[]): string {
  const t = totals(runs, setupIds);
  const guess = guessableRules(runs);
  const lines: string[] = [`# ${title}`, ''];
  lines.push('| Setup | Apply | Capture | Owner actions | Test input tokens (median, min-max) | First-turn input | Cache hit | Tool calls (memory) | Wall s | Cost USD |');
  lines.push('| :--- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |');
  for (const x of t) {
    lines.push(
      `| ${x.setup}${x.annotated ? ' (built-in memory on)' : ''} | ${kN(x.apply)} | ${kN(x.capture)} | ${x.ownerActions} | ` +
        `${n(x.testInput.median)} (${n(x.testInput.min)}-${n(x.testInput.max)}) | ${n(x.firstTurnInput)} | ` +
        `${x.cacheHitRate === null ? 'n/a' : (x.cacheHitRate * 100).toFixed(0) + '%'} | ${n(x.toolCalls)} (${n(x.memoryToolCalls)}) | ` +
        `${x.wallMs === null ? 'n/a' : (x.wallMs / 1000).toFixed(0)} | ${x.realCostUsd.toFixed(3)} |`,
    );
  }
  lines.push('');
  lines.push(`Guessable rules (passed in A, left out of totals): ${guess.length ? guess.join(', ') : 'none'}.`);
  if (needsTierUp(t)) lines.push('**Tier-up:** every available setup among B and C applied at most 20%; rerun one model tier up.');
  lines.push('', '## Runs', '', '| Run | Status | Capture | Channels | Apply | Evidence |', '| :--- | :--- | :--- | :--- | :--- | :--- |');
  for (const r of [...runs].sort((a, b) => a.key.localeCompare(b.key))) {
    const cap = r.capture === null ? '-' : r.capture ? 'yes' : 'no';
    const ap = r.apply === null ? '-' : r.apply ? 'pass' : 'fail';
    lines.push(
      `| ${r.key} | ${r.status}${r.reason ? ': ' + r.reason : ''} | ${cap}${r.scopeMismatch ? ' (project scope)' : ''} | ${r.captureChannels.join(', ') || '-'} | ${ap} | ${r.evidence.replace(/\|/g, '/')} |`,
    );
  }
  return lines.join('\n') + '\n';
}

/** BM-30: lines that would leak an absolute home path, the user name or the host name. */
export function privacyProblems(text: string, userName: string, hostName: string): string[] {
  const out: string[] = [];
  text.split('\n').forEach((line, i) => {
    if (/\/(Users|home)\/[^/\s]+/.test(line) || /\/(private\/)?(tmp|var\/folders)\//.test(line)) out.push(`${i + 1}: path`);
    else if (userName.length > 2 && new RegExp(`\\b${userName}\\b`, 'i').test(line)) out.push(`${i + 1}: user name`);
    else if (hostName && new RegExp(`\\b${hostName.split('.')[0]}\\b`, 'i').test(line)) out.push(`${i + 1}: host name`);
  });
  return out;
}
