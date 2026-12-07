---
id: feature.12-single-turn-retrieval-and-resilient-tree.prd
type: prd
feature: 12-single-turn-retrieval-and-resilient-tree
status: approved
last_updated: 2026-12-07
---

# Single-Turn Retrieval & Resilient Tree Build — Product Requirements Document (PRD)

> **Purpose:** Defines the intended behavior, user goals, functional requirements (`FR-01`–`FR-07`), boundaries, and edge cases for reducing MCP retrieval round-trips, improving zero-dependency category-assisted recall for tree-listed rules, and hardening summary-tree builds at scale (**WHAT** and **WHY**). Verification scenarios live in [acceptance_criteria.md](acceptance_criteria.md).

---

## 1. Capability Scope Matrix

| Capability | Target Release | Priority | Primary User / Caller | Status |
| :--- | :--- | :--- | :--- | :--- |
| **Multi-query `memory_search` batching (1–20 queries, per-query page with explicit "more results" signal)** | `v0.9` | `P0 (Must Have)` | Connected AI agent via MCP | `Planned` |
| **Summary-only multi-query results (`id` + `summary`, no inline bodies, each entry listed once)** | `v0.9` | `P0 (Must Have)` | Connected AI agent via MCP | `Planned` |
| **Tolerant singular `id` input in `memory_get`** | `v0.9` | `P0 (Must Have)` | Connected AI agent via MCP | `Planned` |
| **Category-context boost for tree-listed entries with preserved BM25 stemming** | `v0.9` | `P1 (Should Have)` | Connected AI agent via MCP | `Planned` |
| **Item-count-bounded tree-build batching & baseline cost plan** | `v0.9` | `P0 (Must Have)` | CLI / Web UI user building a summary tree | `Planned` |
| **Targeted omitted-item repair, protected fallback leaf & Web UI warning** | `v0.9` | `P0 (Must Have)` | CLI / Web UI user building/reviewing a summary tree | `Planned` |
| **Product-path benchmark tree builds & uncached input token reporting** | `v0.9` | `P1 (Should Have)` | Maintainer running protocol v2 benchmarks | `Planned` |

---

## 2. Problem Statement & Value

### 2.1 Problem
Live protocol v2 benchmark runs on `@fabersep/memory@0.8.0` achieved 100% task accuracy across every executed flat and tree cell (20 to 1,000 rules), but exposed four operational friction points:

1. **Multi-turn MCP overhead inflates total input tokens:** Agents solving multi-rule tasks issue 2–3 sequential `memory_search` calls because `memory_search` accepts only one query string. Each extra round-trip replays the full conversation context.
2. **Avoidable schema retries on `memory_get`:** Agents occasionally call `memory_get` with a singular `id` string instead of an `ids` array, causing an error response and wasting a full retry turn.
3. **Tree-listed rules do not benefit from category descriptions during search:** In spaces with a committed summary tree, queries phrased in a category's title or description language do not boost member entries in `memory_search`. (Search-only `l0: none` entries are outside the summary tree and rely on author-provided `aliases`/`tags` and agent query reformulation; general synonym/semantic paraphrase for unlisted entries is explicitly out of scope in `v0.9` under `NG-05`.)
4. **Summary-tree builds fail on low-effort models and 1,000-rule stores:** Even when total tokens fit inside the 20,000-token batch budget, sending 1,000 short rules in one model call hits the per-call timeout; when a low-effort model omits a handful of listed entries (e.g., 6 of 100), the entire draft is rejected instead of repairing only the missing items; proposal warnings are not yet rendered in Web UI review; and the protocol v2 benchmark harness currently uses a custom single-shot prompt instead of exercising the product tree-build pipeline.

### 2.2 Expected Outcome
- Multi-topic lookups (up to 20 queries) complete in a single `memory_search` call returning compact `id` + `summary` results. Each query group reports its exact match count and says explicitly when more matches exist, so the agent never mistakes a page for the full set and can fetch the next page or only the needed bodies (one batch `memory_get` call).
- Singular `id` calls to `memory_get` succeed on the first try with zero wasted error turns.
- Spaces with a valid summary tree gain subtle category-context boosting for tree-member entries while preserving exact keyword ranking and existing BM25 stemming with zero runtime dependencies.
- Summary-tree builds succeed reliably at 100, 300, and 1,000 rules even with fast, low-effort models, and surface any auto-placed fallback items clearly in both CLI and Web UI review.
- Protocol v2 benchmarks measure the real product tree-build pipeline (reporting calls, tokens, and wall time) and separate uncached input tokens from cache-read tokens.

---

## 3. Explicit Non-Goals

- **NG-01:** Adding embeddings, vector databases, external NLP libraries, or any runtime npm dependency (zero-dependency invariant remains strict).
- **NG-02:** Changing the existing 3-tool MCP surface (`memory_search`, `memory_get`, `memory_propose`); all retrieval improvements extend existing tool inputs/outputs in a backward-compatible way.
- **NG-03:** Modifying the active memory Git format, approval gate, or `pre-memory` staging semantics.
- **NG-04:** Invalidating existing committed summary trees when new entries are later added; general tree validation continues to allow unplaced new entries so incremental tree updates work normally.
- **NG-05:** Semantic paraphrase resolution for unlisted (`l0: none`) entries without matching keywords, aliases, or tags (category-context boost applies only to tree-member `l0: line` entries; owner confirmed deferring unlisted paraphrase rank-0 out of `v0.9`).
- **NG-06:** Changing incremental `tree update` placement. Targeted repair and the `uncategorized` fallback (`FR-06`) apply to full tree builds only; `tree update` keeps reporting entries it could not place as unplaced, which general tree validation already allows.

---

## 4. Functional Requirements

### FR-01: Multi-Query Batching with Explicit Paging in `memory_search`
- `memory_search` accepts an optional `queries` array of **1 to 20** non-empty keyword strings in addition to the existing singular `query` parameter. Supplying `queries` (even with one item) selects **multi-query mode**.
- Every query string evaluated in multi-query mode (including a non-empty singular `query` combined with `queries`) is bounded to at most **200 characters** after trimming; any query exceeding 200 characters returns a clear validation error.
- In multi-query mode the server merges a non-empty `query` with `queries`, deduplicating case-insensitively in first-seen order, and counts unique queries against the 20-query cap. An empty or whitespace-only `query` next to `queries` is ignored. Every unique query is evaluated under the same scope, space, type, and pending filters.
- **Per-query page with an explicit "more results" signal:** Each query group returns at most one page of matches. The page size is `limit` (default **20** in multi-query mode, range 1–50; *amended by [feature 14](../14-fewer-round-trips/prd.md) FR-03: default **5***). Each group always reports its exact `total_matches` and a `has_more` flag; when `has_more` is `true` it also reports `next_offset`, and the tool description tells the agent to call `memory_search` again with `queries: [<that query>]` and `offset: <next_offset>` to read the next page. The server never drops matches silently: every match is either on the returned page or counted by `total_matches` and announced by `has_more`.
- `memory_search` accepts an optional `offset` (whole number ≥ 0, default 0) in both modes; it skips that many matches in each group's (or the single query's) ranked list. Ranking is deterministic, so consecutive pages neither repeat nor skip entries while the store is unchanged.
- Each multi-query group also carries its own matching categories (up to 3, as in Feature 10), so category matches stay attributed to the query that found them.
- Single-query mode (`query` without `queries`) and empty-query listing keep Feature 09's existing behavior (`limit` default 8 / max 50, empty listing default 50), apart from the new optional `offset` and the `FR-04` ranking boost.
- Invalid inputs (non-array `queries`, empty `queries` array, more than 20 unique queries, non-string/blank items, any evaluated query longer than 200 characters, or an `offset` that is not a whole number ≥ 0) return a clear validation error without partial results.

### FR-02: Summary-Only Multi-Query Results in `memory_search`
- In **multi-query mode**, `memory_search` returns **`id` and `summary`** (plus existing lightweight metadata such as `type`, `space`, `tags`, pending markers, and category path) with **zero inline entry bodies**. The model judges relevance from `summary` and fetches any needed full bodies in a single batch `memory_get` call. *Amended by [feature 14](../14-fewer-round-trips/prd.md) FR-02 (2026-12-07): each query's top match, and a near-tie second, carry their body when it is at most 250 estimated tokens (the feature 09 FR-05 rule), each body at most once per response.*
- **Each entry is listed once per response:** entry objects appear in one top-level list, and each query group references its page of matches by entry identifier in rank order. An entry matching several queries therefore costs its summary only once.
- Empty-query directory listings continue to include zero inline bodies.
- **Single-query mode (Feature 09 alignment):** Keeps Feature 09's single-query response shape (including short inline bodies for the top match and a near-tie second); its ranking changes only through `FR-04`.

### FR-03: Tolerant Singular `id` Input in `memory_get`
- `memory_get` accepts an optional singular `id` string alongside the existing `ids` string array. The tool's input schema no longer marks `ids` as required, so clients that validate arguments against the schema before sending let an `id`-only call through.
- When only `id` is provided, the server treats it identically to a one-element `ids` array (supporting bare IDs, `<space>:<id>`, `index:project`, and `cat:<space>:<slug>`).
- When both `id` and `ids` are provided, the server merges and deduplicates them in first-seen order.
- When neither `id` nor `ids` provides at least one non-empty string, `memory_get` returns a clear validation error without reading store files.

### FR-04: Category-Context Boost for Tree-Listed Entries with Preserved BM25 Stemming
- Existing deterministic zero-dependency BM25 stemming (plurals, `-ed`, `-ing`, silent-`e` normalization from Feature 09) is preserved verbatim with explicit regression coverage for morphological variants and false-positive resistance (short tokens, hyphenated identifiers, and non-ASCII terms stay intact).
- In spaces that have a valid committed summary tree, **tree-member (`l0: line`) entries** belonging to categories whose title or description matches the query receive a subtle relevance boost so queries phrased in category terms surface member entries higher. Pending (uncommitted) tree proposals give no boost.
- The boost is bounded: an entry receives at most one boost (the strongest of its categories, never a sum across categories), and the boost alone is always smaller than the score of a single direct match of the same query term in an entry's summary. An entry without any direct hit can therefore rise above unrelated entries but never above an entry whose summary directly matches the query.
- The boost has zero effect in spaces without a valid committed summary tree and does not apply to unlisted (`l0: none`) entries.

### FR-05: Item-Count-Bounded Summary-Tree Batching & Baseline Cost Plan
- Summary-tree building enforces a **maximum item count per build batch** (default: **150 listed entries per batch**) in addition to the existing 20,000-token batch budget.
- Stores whose listed entry count exceeds 150 are deterministically split into item-bounded batches and merged through the existing multi-batch merge flow, even when total tokens fit under 20,000.
- The existing per-call model timeout (applied separately to every model call, default 120 seconds, set with `--timeout`) is preserved and covered by tests, so a build with many batches is never limited by one timeout shared across the whole build.
- Build cost planning reflects item-count-bounded batching and labels its call count explicitly as a **baseline estimate** (initial grouping batches plus base merge), noting that repair, retry, extra merge rounds, or leaf-split passes may add calls.

### FR-06: Targeted Omitted-Item Repair, Protected Fallback Leaf & Web UI Warning
- During summary-tree batch grouping, structural and hygiene errors are evaluated separately from omitted-member lists. All omission percentages below are measured against the number of listed entries in that batch.
- **Order of handling for one batch:**
  1. If the first answer has structural or hygiene errors, or omits more than **20%** of the batch, the builder runs the existing standard batch retry once. If the retry answer still has structural or hygiene errors, or still omits more than 20%, the build fails cleanly (see below).
  2. On the first structurally valid, hygiene-clean answer that omits between 1 entry and 20%, the builder keeps that draft and runs **one targeted repair call** asking the model to place only the omitted identifiers into the draft's existing categories (or new categories if none fit). The valid draft is never discarded, and no further full retry runs after a repair.
  3. If at most **10%** of the batch is still omitted after the repair, those entries are placed deterministically into the `uncategorized` fallback leaf. If more than 10% is still omitted, the build fails cleanly.
- The `uncategorized` fallback leaf (reserved slug `uncategorized`):
  - collects fallback entries from all batches into a single leaf;
  - is kept out of model merge rounds, oversized-leaf splitting, and small-leaf merging, so auto-placed entries are never silently absorbed into an unrelated category;
  - keeps its reserved slug; a model-produced category whose slug would be `uncategorized` receives a numeric suffix instead.
- Every auto-placed entry identifier is recorded in the tree proposal's persistent `warnings` list. Both CLI review and the **Web UI review screen** display pending tree proposal warnings prominently to the reviewer.
- A **100% expected-ID coverage check** is enforced specifically at the **full-build proposal gate** (before saving a full-build proposal), while general tree validation continues to allow unplaced entries added after a tree was committed so incremental tree updates keep working.
- A clean failure reports the batch and its omitted entry count, and writes no invalid tree or proposal.

### FR-07: Product-Path Benchmark Tree Builds & Uncached Token Reporting
- Protocol v2 benchmark summaries and rendered Markdown tables report `uncached_input_tokens` alongside total input and cache-read tokens. Its definition follows each engine's usage fields, because engines count input differently:
  - engines whose `input_tokens` already includes cache reads (Codex): `uncached_input_tokens = input_tokens - cached_input_tokens`;
  - engines whose `input_tokens` already excludes cache reads (Claude, which reports `cache_read_input_tokens` and `cache_creation_input_tokens` separately): `uncached_input_tokens = input_tokens + cache_creation_input_tokens`;
  - `n/a` when the fields an engine needs are not reported (never negative and never guessed as `0`).
- Protocol v2 tree-build benchmarking invokes the **product summary-tree build pipeline** (exercising `FR-05` and `FR-06` with per-call timeouts) rather than a separate custom single-shot prompt, and reports total tree-build model calls, total tokens (`input_tokens`, `cached_input_tokens`, `uncached_input_tokens`, `output_tokens`), and end-to-end wall time.
- A 1,000-rule product-path tree build (covering 100% of active `l0: line` entries in the 1,000-rule synthetic scale store — `995 / 995` listed entries, with the 5 reserved search-only timeout entries staying `l0: none` — under the harness per-call timeout of 90 seconds) has a measurable completion criterion: it completes with status `passed`, achieves 100% coverage of listed entries without exceeding per-call timeouts, and records its total call count, token totals, and end-to-end wall time in the benchmark summary. This criterion is verified by a live benchmark run with a real model, recorded in the benchmark results, not by `npm test`; `npm test` covers the same pipeline with a deterministic fake model client.

---

## 5. Primary User / Execution Flow

```mermaid
flowchart TD
    A["Agent calls memory_search with 1-20 queries (<=200 chars each)"] --> B{"Valid query args?"}
    B -->|No| C["Return clear validation error"]
    B -->|Yes| D["Rank with preserved BM25 + valid-tree category boost (tree members)"]
    D --> E["Return one page per query: entry ids, total_matches, has_more / next_offset; each entry's id + summary listed once"]
    E --> F{"has_more on a needed query?"}
    F -->|Yes| G["Agent requests the next page with offset"]
    F -->|No| H2["Agent picks needed IDs from summaries and calls memory_get once"]
    G --> H2

    H["User or benchmark runs summary-tree build"] --> I["Split by 20,000-token budget AND 150-item batch cap"]
    I --> J["Group each batch (per-call timeout)"]
    J --> K{"Structurally valid and <=20% omitted?"}
    K -->|No| L["Standard batch retry once"]
    L --> K2{"Valid and <=20% omitted?"}
    K2 -->|No| Q["Fail cleanly; write no invalid tree"]
    K2 -->|Yes| K3
    K -->|Yes| K3{"Any omitted?"}
    K3 -->|No| N["Merge (fallback leaf kept out) + full-build 100% coverage gate"]
    K3 -->|Yes| M["One targeted repair for omitted IDs only"]
    M --> O{"Still omitted?"}
    O -->|No| N
    O -->|"<=10%"| P["Protected uncategorized leaf + persistent proposal warning (CLI & Web UI)"]
    P --> N
    O -->|">10%"| Q
```

---

## 6. Edge Cases & Failure Modes

| Condition | Expected System Response |
| :--- | :--- |
| **`memory_search` called with >20 unique queries, blank item, or any query >200 chars (including a combined `query`)** | Returns an explicit validation error stating the 1–20 queries and <=200-char per-query limits; no partial results. |
| **A query in `queries` matches more entries than the page size** | Its group returns one page, exact `total_matches`, `has_more: true`, and `next_offset`; the agent can request the next page. |
| **Broad query (e.g., common words) matches most of the store** | Response stays bounded to one page per query (at most 20 × `limit` entries); `total_matches` tells the agent the query is too broad. |
| **Same entry matches multiple queries in one `memory_search` call** | The entry object (`id` + `summary`) appears once; each matching group references its identifier. |
| **`memory_get` called with `id: ""` and no `ids`** | Returns a clear validation error without reading files or mutating state. |
| **Space has no valid committed summary tree, or entry is `l0: none`** | `FR-04` category boost is a no-op; search falls back cleanly to standard BM25 ranking. |
| **New rule added to a space with an existing committed tree** | General tree validation remains valid (no false invalidation), allowing incremental `tree update` to place the new rule. |
| **`uncategorized` fallback leaf has only 1–2 entries, or fallback entries come from several batches** | One `uncategorized` leaf holds them all, untouched by merge rounds, splitting, and small-leaf merging, and flagged in CLI and Web UI review. |
| **Model names one of its own categories `uncategorized`** | That category gets a numeric-suffixed slug; the reserved slug stays with the fallback leaf. |
| **CLI omits the token fields its engine needs, or `usage` is null** | `uncached_input_tokens` is reported as `n/a` (never negative or guessed as `0`). |

---

## 7. Open Questions & Dependencies

All design questions (`OQ-01`–`OQ-03`) are settled by the owner:

| ID | Decision | Status |
| :--- | :--- | :--- |
| **OQ-01** | `memory_search.queries` accepts 1–20 unique queries (<=200 chars each, including merged `query`). | `Settled` |
| **OQ-02** | Multi-query `memory_search` returns `id` + `summary` only (no inline bodies). Revised 2026-12-06 by the owner: instead of returning every match, each query group returns one page (default 20) with exact `total_matches`, `has_more`, and `next_offset`, so the model always knows when more matches exist and can ask for the next page. | `Settled` |
| **OQ-03** | Unlisted (`l0: none`) semantic paraphrase rank-0 improvement is deferred out of `v0.9` (`NG-05`); category-context boost applies only to tree-member `l0: line` entries. | `Settled` |
| **Tree fallback** | Explicit `uncategorized` fallback leaf enabled by default for <=10% post-repair omissions with visible warnings in CLI and Web UI review. | `Settled` |

---

## 8. Review & Approval Record

> One row per event, appended at the end, never rewritten. **Kind:** `discussion`, `waiver` or `approval`. **Scope:** the requirement and scenario IDs covered, an ID-less item by section and first words, or `whole spec`. **Outcome** of a discussion: `done`, `cap`, `budget`, `stalemate`, `stopped` or `error` (only `done` qualifies); a waiver holds the owner's reason, an approval the approver. **Ledger:** a publishable reference, or `private`. Rules: `rules/documentation-rules.md` §6.

| Date | Kind | Scope | Author model | Reviewer model | Outcome | Ledger |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| 2026-12-06 | discussion | whole spec | gemini-4-neon (medium) | codex / gpt-6-sol (medium) | budget | private |
| 2026-12-06 | waiver | whole spec | claude-opus-5-5 | — | Owner waived a further discussion round: second review findings were applied and accepted, no open questions remain | private |
| 2026-12-06 | approval | whole spec | — | — | owner | — |
| 2026-12-07 | waiver | FR-07, STR-22 | gemini-4-neon (medium) | claude / opus | Owner approved amending FR-07/STR-22 to 100% of listed entries in the 1,000-rule store (995/995) at the harness 90-second per-call timeout | private |
| 2026-12-07 | approval | FR-07, STR-22 | — | — | owner | — |
