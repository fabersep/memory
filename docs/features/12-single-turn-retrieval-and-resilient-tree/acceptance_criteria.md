---
id: feature.12-single-turn-retrieval-and-resilient-tree.acceptance_criteria
type: acceptance_criteria
feature: 12-single-turn-retrieval-and-resilient-tree
status: approved
last_updated: 2026-12-07
---

# Single-Turn Retrieval & Resilient Tree Build — Acceptance Criteria (BDD)

> **Purpose:** Defines the testable behavioral contract for Single-Turn Retrieval & Resilient Tree Build using atomic **GIVEN / WHEN / THEN** scenarios (`STR-01`–`STR-24`). Discussions and approvals of these scenarios are recorded in the PRD's **Review & Approval Record** ([prd.md](prd.md)), not here.

---

## 1. Scenario Coverage & Traceability Matrix

| Scenario ID | Requirement | Group | Summary | Status |
| :--- | :--- | :--- | :--- | :--- |
| `STR-01` | `FR-01` | Happy Path | Multi-query `memory_search` supports up to 20 queries in one call with one labeled group per query | `Pending` |
| `STR-02` | `FR-01` | Edge Case | Combining `query` and `queries` deduplicates overlapping strings case-insensitively | `Pending` |
| `STR-03` | `FR-01` | Error Handling | Oversized (>20 unique queries), blank, or >200-char query (including merged singular `query`) returns a clear validation error | `Pending` |
| `STR-04` | `FR-01` | Edge Case | A query with more matches than the page size reports exact `total_matches`, `has_more`, and `next_offset` | `Pending` |
| `STR-05` | `FR-02` | Happy Path | Multi-query `memory_search` returns `id` and `summary` only, each entry listed once, with zero inline bodies (amended by feature 14 `FRT-08`–`FRT-11`: top matches carry short bodies) | `Pending` |
| `STR-06` | `FR-02` | Edge Case | Empty-query `memory_search` listing includes zero inline bodies | `Pending` |
| `STR-07` | `FR-02` | Compatibility | Single-query `memory_search` keeps Feature 09's response shape; only `FR-04` changes its ranking | `Pending` |
| `STR-08` | `FR-03` | Happy Path | `memory_get` accepts a singular `id` string for entries, project index, and categories, and its schema no longer requires `ids` | `Pending` |
| `STR-09` | `FR-03` | Edge Case | `memory_get` merges and deduplicates when both `id` and `ids` are passed | `Pending` |
| `STR-10` | `FR-03` | Error Handling | `memory_get` rejects empty or missing `id` and `ids` with a clear validation error | `Pending` |
| `STR-11` | `FR-04` | Happy Path | Category-context boost lifts tree-member entries without outranking direct hits | `Pending` |
| `STR-12` | `FR-04` | Edge Case | Existing BM25 stemming is preserved; spaces without a valid tree and unlisted (`l0: none`) entries receive no category boost | `Pending` |
| `STR-13` | `FR-05` | Happy Path | Summary-tree build splits 1,000 short rules into batches of at most 150 entries with a timeout per model call | `Pending` |
| `STR-14` | `FR-05` | Edge Case | Cost plan reflects item-bounded batch count and labels output as a baseline estimate | `Pending` |
| `STR-15` | `FR-06` | Happy Path | Targeted repair places omitted entries (<=20%) on a structurally valid draft without a full retry | `Pending` |
| `STR-16` | `FR-06` | Edge Case | Small post-repair omissions (<=10%) land in a protected `uncategorized` leaf exempt from small-leaf merging | `Pending` |
| `STR-17` | `FR-06` | Happy Path | Auto-placed fallback warnings persist on the proposal and render visibly in CLI and Web UI review | `Pending` |
| `STR-18` | `FR-06` | Edge Case | General tree validation keeps an existing committed tree valid when new active entries are added so tree update succeeds | `Pending` |
| `STR-19` | `FR-06` | Error Handling | Full-build proposal gate blocks saving any full-build proposal that omits an active listed entry | `Pending` |
| `STR-20` | `FR-06` | Error Handling | Severe omission (>10% remaining after repair) fails cleanly with missing count and writes no invalid tree | `Pending` |
| `STR-21` | `FR-07` | Happy Path | Benchmark summary reports `uncached_input_tokens` per engine and `n/a` when unreported | `Pending` |
| `STR-22` | `FR-07` | Happy Path | 1,000-rule synthetic store builds via the product pipeline (90-second per-call timeout) and reports status `passed`, 100% coverage of listed `l0: line` entries (`995 / 995`), call count, token totals, and end-to-end wall time (live benchmark run, not `npm test`) | `Passed` |
| `STR-23` | `FR-01` | Happy Path | Requesting the next page with `offset` returns the remaining matches without repeats or gaps | `Pending` |
| `STR-24` | `FR-06` | Edge Case | Fallback entries from several batches share one `uncategorized` leaf that merge rounds and splitting leave untouched | `Pending` |

---

## 2. BDD Authoring Rules

1. **Behavior Over Implementation:** Describe observable user, CLI, MCP, Web UI, or agent outcomes — never internal variable names, private functions, or class internals.
2. **Atomic Scenarios:** Each scenario verifies **one** concrete outcome.
3. **Observable Assertions:** Every `THEN` specifies concrete returned fields, ordering, status, or file state.

---

## 3. Detailed BDD Scenarios

### Group A: Multi-Query `memory_search` (`id` + `summary`, Paged per Query)

#### Scenario STR-01: Multi-query `memory_search` handles up to 20 queries in one call
- **GIVEN:** Active memory contains distinct rules across 20 topics
- **WHEN:** An agent calls `memory_search` with 20 non-empty strings (each <=200 chars) in `queries`
- **THEN:** The response succeeds in one tool call and returns 20 groups, each labeled with its `query` and reporting `total_matches` and `has_more`, under the active filters

#### Scenario STR-02: Combining `query` and `queries` deduplicates overlapping strings
- **GIVEN:** Active memory contains entries matching `release review` and `ledger export`
- **WHEN:** An agent calls `memory_search` with `query: "release review"` and `queries: ["Release Review", "ledger export"]`
- **THEN:** The response evaluates two unique queries (`release review` and `ledger export`) in first-seen order without duplicating the repeated group

#### Scenario STR-03: Oversized, blank, or overly long query input returns a clear error
- **GIVEN:** An active MCP session
- **WHEN:** An agent calls `memory_search` with 21 distinct strings in `queries`, a blank/whitespace-only string, or any query string longer than 200 characters (including a singular `query` merged with `queries`)
- **THEN:** The server returns a validation error explaining the 1–20 non-empty queries and <=200-character per-query constraints without returning partial results

#### Scenario STR-04: A query with more matches than the page size says that more exist
- **GIVEN:** Active memory where a query inside `queries` matches 25 distinct rules
- **WHEN:** An agent calls `memory_search` with `queries` containing that query and no `limit`
- **THEN:** That query group lists the top 20 matches in rank order and reports `total_matches: 25`, `has_more: true`, and `next_offset: 20`; a group whose matches all fit reports `has_more: false` and no `next_offset`

#### Scenario STR-23: The next page returns the remaining matches without repeats or gaps
- **GIVEN:** The same store and query as `STR-04`, unchanged since the first call
- **WHEN:** The agent calls `memory_search` with `queries: [<that query>]` and `offset: 20`
- **THEN:** The group lists the remaining 5 matches, none of which appeared on the first page, and reports `total_matches: 25` and `has_more: false`

#### Scenario STR-05: Multi-query `memory_search` returns `id` and `summary` only, each entry listed once
- **GIVEN:** Active memory contains short active entries matching 3 queries, one of which matches two of the queries
- **WHEN:** An agent calls `memory_search` with those 3 queries in `queries`
- **THEN:** Every returned entry object includes its `id` and `summary` (plus metadata) and omits `body`; the entry matching two queries appears once as an object and is referenced by identifier in both groups

#### Scenario STR-06: Empty-query `memory_search` listing includes zero inline bodies
- **GIVEN:** Active memory contains multiple short active entries
- **WHEN:** An agent calls `memory_search` with an empty query
- **THEN:** The listing returns entry metadata and summaries with zero inline bodies

#### Scenario STR-07: Single-query `memory_search` keeps Feature 09's response shape
- **GIVEN:** Active memory in a space without a summary tree contains a short top match (under 250 estimated tokens) and a close second match
- **WHEN:** An agent calls `memory_search` with a single `query` string (and no `queries`)
- **THEN:** The response is identical to Feature 09's single-query contract: default 8 results, `total_matches`, and the short top and near-tie second bodies inline

### Group B: `memory_get` Tolerance

#### Scenario STR-08: `memory_get` accepts a singular `id` string
- **GIVEN:** Active memory contains a rule with identifier `ledger-export` and a valid project index
- **WHEN:** An agent calls `memory_get` with `id: "ledger-export"` (or `id: "index:project"`) without providing `ids`
- **THEN:** The server returns the full entry content (or project index) identically to calling `memory_get` with a single-element `ids` array, and the published `memory_get` input schema lists no required property

#### Scenario STR-09: `memory_get` merges and deduplicates `id` and `ids`
- **GIVEN:** Active memory contains rules `accounts-timeout` and `billing-timeout`
- **WHEN:** An agent calls `memory_get` with `id: "accounts-timeout"` and `ids: ["accounts-timeout", "billing-timeout"]`
- **THEN:** The server returns each entry once in first-seen order without duplicates

#### Scenario STR-10: `memory_get` rejects empty or missing identifiers
- **GIVEN:** An active MCP session
- **WHEN:** An agent calls `memory_get` with neither `id` nor `ids`, or with `id: "   "` and an empty `ids` array
- **THEN:** The server returns a clear validation error without reading store files

### Group C: Category-Context Boost & Preserved BM25 Stemming

#### Scenario STR-11: Category-context boost lifts tree-member entries without outranking direct hits
- **GIVEN:** A space with a valid committed summary tree has a category described with `payment processing delays` containing listed (`l0: line`) rule `billing-retry-window`, plus another rule whose summary directly contains `payment processing delays`
- **WHEN:** An agent searches for `payment processing delays`
- **THEN:** The direct summary match ranks first, and `billing-retry-window` ranks higher than unrelated entries due to its matching category description

#### Scenario STR-12: Existing BM25 stemming stays intact and non-tree / `l0: none` entries are unaffected
- **GIVEN:** Active memory contains a space without a committed tree holding `retries`, `api-v2`, `s3`, and non-ASCII terms, plus an unlisted (`l0: none`) rule in a space with a committed tree
- **WHEN:** An agent searches for `retried`, `api-v2`, `s3`, the non-ASCII terms, or a category description unrelated to the `l0: none` rule's own text
- **THEN:** `retried` matches `retries` via existing stemming, short/hyphenated/non-ASCII tokens match verbatim, and neither the tree-less space nor the `l0: none` entry receives a category boost

### Group D: Resilient Summary-Tree Build & Review Warnings

#### Scenario STR-13: Large short-rule stores split by 150-item batch cap with per-call timeouts
- **GIVEN:** A space contains 1,000 short active listed rules whose combined lines fit under 20,000 tokens, and a deterministic fake model client
- **WHEN:** A summary-tree build runs with default limits and a 60-second timeout
- **THEN:** The builder splits the 1,000 entries into batches of at most 150 entries each, applies the 60-second timeout to each model call separately rather than to the whole build, merges the batch groups into one tree, and the proposal covers `1,000 / 1,000` listed entries

#### Scenario STR-14: Cost plan reflects item-bounded batching as a baseline estimate
- **GIVEN:** A space contains 400 short active listed rules under 20,000 tokens
- **WHEN:** The user inspects the tree build cost plan
- **THEN:** The plan reports 3 item-bounded grouping batches plus the base merge call and labels the count as a baseline estimate noting that repair, retry, extra merge rounds, or leaf-split passes may add calls

#### Scenario STR-15: Targeted repair places omitted entries without a full retry
- **GIVEN:** A batch of 100 listed entries where the model's structurally valid, hygiene-clean first grouping draft omits 6 listed entries (6% <= 20%)
- **WHEN:** The builder processes the draft
- **THEN:** The builder issues one targeted repair call containing only the 6 omitted entries and the draft's existing categories, makes no full batch retry, merges the placements, and produces a valid batch covering 100/100 entries

#### Scenario STR-16: Protected `uncategorized` fallback leaf survives small-leaf merging
- **GIVEN:** A batch of 100 listed entries where 2 entries (2% <= 10%) remain omitted after the targeted repair
- **WHEN:** The builder finalizes the tree including small-leaf cleanup
- **THEN:** Those 2 entries remain in an explicit `uncategorized` leaf category (never merged into an unrelated leaf) and the proposal covers 100/100 listed entries

#### Scenario STR-24: Fallback entries from several batches share one protected leaf
- **GIVEN:** A 400-entry build where two batches each leave entries for the fallback, and the model names one of its own categories `Uncategorized`
- **WHEN:** The builder runs the merge rounds and leaf splitting and finalizes the proposal
- **THEN:** All fallback entries sit in a single leaf with slug `uncategorized` that was never sent to a merge round or split, and the model's own category keeps a numeric-suffixed slug

#### Scenario STR-17: Auto-placed fallback warnings appear in CLI and Web UI review
- **GIVEN:** A pending tree build proposal created with 2 entries placed into `uncategorized`
- **WHEN:** The user inspects the proposal in CLI review or opens the Tree review panel in the Web UI
- **THEN:** The persistent warning naming the auto-placed `uncategorized` entries is displayed visibly in both CLI output and the Web UI

#### Scenario STR-18: General tree validation keeps committed trees valid after new entries are added
- **GIVEN:** A space with a valid committed summary tree to which a new active listed rule is later added
- **WHEN:** The user runs tree status or incremental tree update
- **THEN:** General tree validation still treats the committed tree as valid, reports the new entry as unplaced, and allows incremental tree update to succeed

#### Scenario STR-19: Full-build proposal gate blocks incomplete full-build proposals
- **GIVEN:** A full-build candidate tree missing one active listed entry from the space
- **WHEN:** The builder runs the full-build proposal gate
- **THEN:** Saving the full-build proposal is blocked with an explicit missing-entry error

#### Scenario STR-20: Severe omission fails cleanly without writing an invalid tree
- **GIVEN:** A batch of 100 listed entries where more than 10% remain omitted after the targeted repair
- **WHEN:** The builder finalizes the batch
- **THEN:** The build fails with an explicit error naming the batch and its omitted entry count, and no partial or invalid tree proposal or file is written

### Group E: Benchmark Product-Path Tree Build & Uncached Token Reporting

#### Scenario STR-21: Benchmark summary reports `uncached_input_tokens` per engine or `n/a`
- **GIVEN:** A completed Codex session with `input_tokens: 52955` and `cached_input_tokens: 38400`, a completed Claude session with `input_tokens: 1200`, `cache_creation_input_tokens: 3000`, and `cache_read_input_tokens: 40000`, and a session with `usage: null`
- **WHEN:** The protocol v2 summary report is rendered
- **THEN:** The Codex session reports `14,555` uncached input tokens, the Claude session reports `4,200`, and the session without usage reports `n/a`

#### Scenario STR-22: 1,000-rule store builds via the product pipeline with full completion metrics
- **GIVEN:** The 1,000-rule synthetic benchmark store (995 active `l0: line` entries and 5 reserved `l0: none` search-only timeout entries), a real model client, and the harness 90-second per-call timeout
- **WHEN:** The protocol v2 tree-build step runs via the product summary-tree build pipeline
- **THEN:** The build completes with status `passed`, reports 100% coverage of listed entries (`995 / 995`), and records total model call count, token totals (`input_tokens`, `cached_input_tokens`, `uncached_input_tokens`, `output_tokens`), and end-to-end wall time in the benchmark results (verified by a live benchmark run, not by `npm test`)
