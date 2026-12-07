/**
 * 12 FR-07: token usage helpers for protocol v2 summaries. Engines count input differently:
 * Codex's `input_tokens` includes cache reads (`cached_input_tokens`), while Claude's `input_tokens`
 * excludes cache reads and cache writes (`cache_read_input_tokens`, `cache_creation_input_tokens`).
 */

export type Usage = Record<string, unknown> | null | undefined;

const num = (value: unknown) => (typeof value === 'number' && Number.isFinite(value) ? value : null);

/** Input tokens not served from a cache, or `null` (shown as `n/a`) when the engine did not report them. */
export function uncachedInputTokens(usage: Usage): number | null {
  if (!usage) return null;
  const input = num(usage.input_tokens);
  if (input === null) return null;
  if ('cached_input_tokens' in usage) {
    const cached = num(usage.cached_input_tokens);
    return cached === null || cached > input ? null : input - cached;
  }
  if ('cache_creation_input_tokens' in usage || 'cache_read_input_tokens' in usage) {
    const created = num(usage.cache_creation_input_tokens);
    return created === null ? null : input + created;
  }
  return null;
}

/** Cache-read input tokens in either engine's naming, or `null` when unreported. */
export function cachedInputTokens(usage: Usage): number | null {
  if (!usage) return null;
  return num(usage.cached_input_tokens) ?? num(usage.cache_read_input_tokens);
}

export interface UsageTotals {
  calls: number;
  input_tokens: number | null;
  cached_input_tokens: number | null;
  uncached_input_tokens: number | null;
  output_tokens: number | null;
}

/** Sums usage over calls; a total is `null` as soon as one call did not report that field. */
export function sumUsage(usages: Usage[]): UsageTotals {
  const add = (total: number | null, value: number | null) => (total === null || value === null ? null : total + value);
  let input: number | null = 0;
  let cached: number | null = 0;
  let uncached: number | null = 0;
  let output: number | null = 0;
  for (const usage of usages) {
    input = add(input, num(usage?.input_tokens));
    cached = add(cached, cachedInputTokens(usage));
    uncached = add(uncached, uncachedInputTokens(usage));
    output = add(output, num(usage?.output_tokens));
  }
  return {
    calls: usages.length,
    input_tokens: input,
    cached_input_tokens: cached,
    uncached_input_tokens: uncached,
    output_tokens: output,
  };
}

const show = (value: number | null) => (value === null ? 'n/a' : value.toLocaleString('en-US'));

/** One Markdown table row per session: total input, cache-read, uncached input and output tokens. */
export function renderUsageTable(sessions: Array<{ id: string; usage: Usage }>): string {
  const rows = sessions.map(({ id, usage }) =>
    `| ${id} | ${show(num(usage?.input_tokens))} | ${show(cachedInputTokens(usage))} | ${show(uncachedInputTokens(usage))} | ${show(num(usage?.output_tokens))} |`);
  return [
    '| Session | Input tokens | Cache-read tokens | Uncached input tokens | Output tokens |',
    '| :--- | ---: | ---: | ---: | ---: |',
    ...rows,
  ].join('\n');
}

/** 14 FR-05: one model request's usage as Codex logs it in its session file. */
export interface RequestRecords {
  requests: number;
  usage: Usage[];
}

/**
 * 14 FR-05: reads the per-request usage Codex writes to its session log (`token_count` events,
 * `last_token_usage`). Returns `null` when no log or no request record exists, so the request count is
 * reported as `n/a` and never inferred from tool calls. Repeated events with unchanged totals are one request.
 */
export function parseCodexRequestRecords(logText: string): RequestRecords | null {
  const usage: Usage[] = [];
  let lastTotal = '';
  for (const line of logText.split('\n')) {
    let event: unknown;
    try {
      event = JSON.parse(line);
    } catch {
      continue;
    }
    const payload = (event as { payload?: { type?: unknown; info?: unknown } } | null)?.payload;
    if (payload?.type !== 'token_count') continue;
    const info = payload.info as { total_token_usage?: unknown; last_token_usage?: unknown } | null | undefined;
    if (!info || typeof info.last_token_usage !== 'object' || info.last_token_usage === null) continue;
    const total = JSON.stringify(info.total_token_usage ?? null);
    if (total === lastTotal) continue;
    lastTotal = total;
    usage.push(info.last_token_usage as Record<string, unknown>);
  }
  return usage.length > 0 ? { requests: usage.length, usage } : null;
}

/** 14 FR-05: the live request budget of a scale cell, or `undefined` when the cell has none. */
export function requestBudget(cell: { scenario: string; setup: string; size: number; mode: string }): number | undefined {
  if (cell.scenario !== 'S-scale' || cell.setup !== 'C' || cell.mode !== 'flat') return undefined;
  if (cell.size === 20) return 1;
  if (cell.size === 100 || cell.size === 300) return 2;
  return undefined;
}

export type BudgetStatus = 'met' | 'failed' | 'unverified';

/**
 * 14 FR-05: budget outcome over a cell's attempts (the first run and at most one rerun). Met when an attempt
 * stayed within the budget; failed when an attempt exceeded it and none met it; unverified when no attempt had
 * request records. An unverified budget is never reported as met.
 */
export function requestBudgetStatus(budget: number, attempts: readonly (number | null)[]): BudgetStatus {
  if (attempts.some((requests) => requests !== null && requests <= budget)) return 'met';
  if (attempts.some((requests) => requests !== null)) return 'failed';
  return 'unverified';
}

/** Median and range of a list; `null` entries (unreported values) make the result `null`. */
export function medianRange(values: readonly (number | null)[]): { median: number; min: number; max: number } | null {
  if (values.length === 0 || values.some((v) => v === null)) return null;
  const sorted = [...(values as number[])].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  const median = sorted.length % 2 === 1 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
  return { median, min: sorted[0], max: sorted[sorted.length - 1] };
}

/** 14 FR-05: cache-read weights of the weighted token index (main and comparison column). */
export const INDEX_WEIGHTS = [0.1, 0.2] as const;

/** Uncached input plus `weight` times cache-read input, or `null` when either is unreported. */
export function weightedTokens(usage: UsageTotals, weight: number): number | null {
  if (usage.uncached_input_tokens === null || usage.cached_input_tokens === null) return null;
  return usage.uncached_input_tokens + weight * usage.cached_input_tokens;
}

export interface ScaleIndexRow {
  cell: string;
  size: number;
  setup: string;
  usage: UsageTotals;
  wallMs: number | null;
  requests: number | null;
  toolCalls: number | null;
  budget?: BudgetStatus;
}

/**
 * 14 FR-05: weighted token index and relative wall time per scale cell, with `B2` of the same size as 1.0x.
 * The index is a token measure, not a billed cost (feature 08 FR-05).
 */
export function renderScaleIndexTable(rows: readonly ScaleIndexRow[]): string {
  const ratio = (value: number | null, base: number | null) =>
    value === null || base === null || base === 0 ? 'n/a' : `${(value / base).toFixed(2)}x`;
  const lines = rows.map((row) => {
    const b2 = rows.find((r) => r.size === row.size && r.setup === 'B2');
    const indexes = INDEX_WEIGHTS.map((w) =>
      ratio(weightedTokens(row.usage, w), b2 ? weightedTokens(b2.usage, w) : null));
    return `| ${row.cell} | ${show(row.requests)} | ${show(row.toolCalls)} | ${row.wallMs === null ? 'n/a' : (row.wallMs / 1000).toFixed(1)} | `
      + `${indexes.join(' | ')} | ${ratio(row.wallMs, b2?.wallMs ?? null)} | ${row.budget ?? '—'} |`;
  });
  return [
    `| Cell | Model requests | Tool calls | Wall s | Weighted token index (cache read × ${INDEX_WEIGHTS[0]}) | Weighted token index (cache read × ${INDEX_WEIGHTS[1]}) | Wall time vs B2 | Request budget |`,
    '| :--- | ---: | ---: | ---: | ---: | ---: | ---: | :--- |',
    ...lines,
    '',
    'Weighted token index: uncached input plus the weight times cache-read input, divided by the same value for `B2` of the same size (`B2` = 1.00x). It is a token measure, not a billed cost.',
  ].join('\n');
}
