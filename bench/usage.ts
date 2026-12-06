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
