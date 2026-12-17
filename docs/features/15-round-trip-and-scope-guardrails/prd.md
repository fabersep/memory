---
id: feature.15-round-trip-and-scope-guardrails.prd
type: prd
feature: 15-round-trip-and-scope-guardrails
status: in_review
last_updated: 2026-12-17
---

# Round-Trip and Scope Guardrails — Product Requirements Document (PRD)

> **Purpose:** Defines the intended behavior, functional requirements (`FR-01`–`FR-04`), boundaries, and edge cases for eliminating the remaining unnecessary model round-trips observed in the `@fabersep/memory@0.11.0` scale benchmark (**WHAT** and **WHY**). Verification scenarios live in [acceptance_criteria.md](acceptance_criteria.md).

---

## 1. Capability Scope Matrix

| Capability | Target Release | Priority | Primary User / Caller | Status |
| :--- | :--- | :--- | :--- | :--- |
| **Replace `scope` with opt-in `project_only` on `memory_search` schema (with backward-compatible handler)** | `v0.12` | `P0 (Must Have)` | Connected AI agent via MCP | `Planned` |
| **Compiler-backed full-body expansion guidance shared across inline and import engines** | `v0.12` | `P0 (Must Have)` | AI agent reading compiled startup index | `Planned` |
| **Tighter tree category guidance to avoid opening categories after direct body hits** | `v0.12` | `P1 (Should Have)` | Connected AI agent in tree mode | `Planned` |
| **Concise keyword query guidance for paraphrase queries** | `v0.12` | `P2 (Nice to Have)` | Connected AI agent via MCP | `Planned` |

---

## 2. Problem Statement & Value

### 2.1 Problem
In the protocol v2 rerun on `@fabersep/memory@0.11.0` (Codex `gpt-6-luna`, low effort), Feature 14 cut 100- and 300-rule flat searches to 2 model requests when the agent searched cleanly, but three recurring round-trip leaks remained in the session traces:

1. **Accidental project-only filtering on search.** Advertising a `scope` parameter whose only value is `"project"` leads low-effort models to pass `scope: "project"` whenever a task mentions "project rules" or "platform standards". Because active rules live in enabled spaces, the search returns zero results and a warning asking the agent to search again without `scope`, wasting 1–2 model requests (~13,000 input tokens each).
2. **Contradictory startup guidance on fully expanded indexes.** Even when Feature 13 expands every active entry in full in the startup index (for example at 20 rules), the startup block still tells the agent to call `memory_search` and `memory_get` "for the details behind these lines". As a result, the 20-rule scale cell missed its 1-request budget on both attempts (2 and 3 requests).
3. **Redundant category fetches in tree mode.** When `memory_search` already returns the target rules at rank 1 with their full inlined bodies, the response still lists matching categories and the guidance encourages opening them via `memory_get`, adding an unnecessary request.
4. **Long prose paraphrase queries in tree mode.** Searching long prose sentences instead of concise `system + concept` keywords misses rules when the exact concept word is omitted.

### 2.2 Expected Outcome
- Agents no longer stumble into project-only search filtering when applying active space rules.
- Small stores whose active entries are all expanded in full clearly tell every supported engine (inline and `@`-import) to apply those entries directly without extra search or fetch calls, without making false claims when `l0: none` entries or project-enabled spaces exist.
- Tree mode keeps category links available for recovery from wrong top matches, while guiding agents to open categories only when returned entries do not already answer the question.

---

## 3. Explicit Non-Goals

- **NG-01:** No new MCP tool and no change to `memory_propose` (its `scope: "project"` behavior stays unchanged; Feature 11 `SPC-51`).
- **NG-02:** No embeddings, vector search, synonym dictionaries, or runtime dependencies (project `NG-01`, Feature 14 `NG-02`).
- **NG-03:** No weakening of space isolation; inactive spaces never appear in search results or hints.
- **NG-04:** No silent fallback results when `project_only` is explicitly `true` (strict empty results + warning remain).
- **NG-05:** No change to unexpanded flat index output (`l0Expand: false` or zero expanded entries stays byte-identical).

---

## 4. Functional Requirements

### FR-01: Opt-in `project_only` search filter replacing advertised `scope`
- Amends [feature 11](../11-spaces/prd.md) FR-11 (`SPC-148`, `SPC-149`).
- `memory_search`'s advertised input schema removes `scope` and exposes `project_only` (boolean, default `false`), described as: leave `false` (default) to search the project and every active space; set `true` only to exclude all spaces and return project-local `.faber/memory` entries alone.
- Passing a non-boolean value for `project_only` returns a validation error before searching.
- For backward compatibility, the `memory_search` handler continues to accept `scope: "project"` as equivalent to `project_only: true` and continues to reject other `scope` values with an error pointing to `space` or `project_only: true`.
- When `project_only: true` (or legacy `scope: "project"`) returns zero matches while active spaces have matches, `memory_search` keeps returning empty results (strict filter contract) and adds a warning naming the matching active spaces and advising the agent to search again without `project_only` (or without `scope` for legacy calls).

### FR-02: Compiler-backed state-aware expansion guidance
- Amends [feature 13](../13-progressive-l0-expansion/prd.md) and [feature 14](../14-fewer-round-trips/prd.md) NG-03 (the startup index now appends a deterministic guidance note when entries are expanded in full).
- During index rendering, the compiler explicitly computes whether every active entry in the compiled sections is shown in full: at least one entry expanded, zero omitted entries, zero tree sections, zero active `l0: none` entries in those sections, and zero remaining one-line summary items.
- When entries are expanded in full, the compiler emits one deterministic note inside the compiled index text itself so both inline engines (Codex, Antigravity) and `@`-import engines (Claude Code) receive the exact same guidance from one source:
  - **Full-coverage global index** (every active entry shown in full AND no remembered project folder has enabled spaces): states that every active entry in this index is shown in full above (`###` sections) and tells the agent to apply them directly without calling `memory_search` or `memory_get` unless it needs pending proposals.
  - **Full-coverage project index** (every active entry in the project's enabled spaces is shown in full): states that every active entry in this project index is shown in full above (`###` sections) and tells the agent to apply them directly without calling `memory_search` or `memory_get`; makes no claim about the global index.
  - **Partial expansion** (at least one entry expanded, but one-line summaries, `l0: none` entries, omitted entries, tree sections, or project-enabled spaces remain): states that `###` sections above are already complete and should not be fetched again, and to use `memory_search` or `memory_get` only for one-line summaries or unlisted topics.
  - **Zero expanded entries:** emits no extra note (byte-identical to previous output).
  - Amended by [feature 16](../16-layered-index-guidance/prd.md) `FR-01`/`FR-02`: when a one-line entry or category is shown, the index opens with the layer note and the partial-expansion note is not emitted; an index that lists nothing as one line but has search-only entries carries the search-only line; NG-05 holds except for these two fixed lines.
- For inline-index engines (Codex, Antigravity), when the compiled global index carries the full-coverage note, the inline block's tool-guidance footer uses a matching non-contradictory form (keeping the exact `memory_propose` and `user_quote` instructions) instead of telling the agent to fetch details behind summary lines.
- Prefix caching stays deterministic: the guidance changes only when the compiled index or enabled project folders change.

### FR-03: Conditional tree category guidance
- Keeps matching `categories` in `memory_search` responses unchanged so agents retain a recovery path when a top match is wrong.
- Updates the tree guidance line in compiled tree indexes and the `memory_search` description so agents are told to open a category with `memory_get` only when the returned entries do not already answer the question.

### FR-04: Concise keyword query guidance
- Updates the `memory_search` description to encourage concise `system + concept` keywords rather than long prose sentences when querying. Treated as a low-cost phrasing experiment to be verified by benchmark rerun.

---

## 5. Edge Cases & Failure Modes

| Condition | Expected System Response |
| :--- | :--- |
| **Store has 10 expanded entries and 1 active `l0: none` entry** | Full-coverage note is NOT emitted; partial-expansion note is emitted instead. |
| **Global store is fully expanded, but one remembered project has an enabled space** | Global L0 emits the partial-expansion note, not the full-coverage note. |
| **Global store has 0 expanded entries (`l0Expand: false` or empty store)** | No expansion note is emitted; inline and import engine blocks remain byte-identical to prior behavior. |
| **Agent passes `project_only: "yes"` (non-boolean)** | `memory_search` returns a validation error without running a search. |
| **Legacy caller passes `scope: "project"`** | Treated identically to `project_only: true` with strict empty results and active-space hint warning when active spaces match. |
| **Legacy caller passes `scope: "team"`** | Refused with an error guiding to `space` or `project_only: true`. |
| **Project index is fully expanded while global index is truncated** | Project index emits the project-scoped full-coverage note without making any claim about the global index. |

---

## 6. Open Questions & Decisions

| ID | Question | Impact | Status |
| :--- | :--- | :--- | :--- |
| **OQ-01** | When `project_only: true` matches 0 project-local entries while active spaces match, keep strict empty `entries: []` + warning (Option A) or add a separate `fallback_entries` field (Option B)? **Answer:** Option A (strict empty results + warning). | Search API contract | `Answered (owner, 2026-12-08)` |
| **OQ-02** | Record all four packages as a new Feature 15 spec amending Feature 11 (`SPC-148`/`SPC-149`) and referencing Features 13/14? **Answer:** Yes. | Spec organization | `Answered (owner, 2026-12-08)` |

---

## 7. Review & Approval Record

> One row per event, appended at the end, never rewritten. Rules: `rules/documentation-rules.md` §6.

| Date | Kind | Scope | Author model | Reviewer model | Outcome | Ledger |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| 2026-12-08 | discussion | whole spec | gemini-4-neon-medium | codex gpt-6-sol (medium) | done | private |
| 2026-12-08 | approval | whole spec | — | — | approved by owner | — |
