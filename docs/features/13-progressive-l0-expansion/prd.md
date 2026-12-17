---
id: feature.progressive-l0-expansion.prd
type: prd
feature: progressive-l0-expansion
status: approved
last_updated: 2026-12-17
---

# FaberSEP Memory: Progressive Full-Body L0 Expansion — Product Requirements Document (PRD)

> **Approved 2026-12-07** (owner accepted the recommended answers to OQ-01..OQ-04). **Purpose:** Lets a small store put whole entries, not only their one-line summaries, into the startup index (L0) while the index stays within its token budget, so an agent can apply the rules with no tool calls, and while the store stays on the flat path, adding an entry takes away room for whole entries only up to that entry's own size, and how many whole entries that turns back into lines is bounded as FR-02 states (**WHAT** and **WHY**). Verification scenarios live in [acceptance_criteria.md](acceptance_criteria.md) (`PLE-` prefix).

---

## 1. Capability Scope Matrix

| Capability | Target Release | Priority | Primary User / Caller | Status |
| :--- | :--- | :--- | :--- | :--- |
| **Fill the unused index budget with whole entries** | `v0.10` | `P0 (Must Have)` | Agent reading the global or project index | `Planned` |
| **Deterministic, cache-friendly choice of which entries are whole** | `v0.10` | `P0 (Must Have)` | Agent engine prefix cache | `Planned` |
| **Turn expansion off** | `v0.10` | `P1 (Should Have)` | Store owner | `Planned` |

---

## 2. Problem Statement & Value

### 2.1 Problem
The protocol v2 benchmark on 0.9.1 showed that at 20 rules a plain Markdown file (about 1,376 tokens, no tool calls) costs fewer total tokens than FaberSEP Memory: the index lists only one-line summaries (about 307 tokens), so the agent needs two tool calls (search, then fetch) and three turns to read the rules. The index budget (1,500 tokens by default) has room for every whole entry, but it is left unused.

### 2.2 Expected Outcome
- A store whose whole entries fit in the budget shows every entry whole in the index; the agent applies them with zero tool calls, like plain Markdown.
- A slightly larger store shows as many whole entries as fit and one-line summaries for the rest; while the store stays on the flat path, adding one entry takes away room for whole entries only up to that entry's own whole size; how many entries this turns back into one line depends on the ratio of a summary line to the extra cost of showing an entry whole (FR-02). Many very short entries kept whole by a small leftover room can turn back together; the step to the overflow path is outside this promise (OQ-04).
- Stores whose one-line summaries already overflow the budget (tree mode) are unchanged.

---

## 3. Explicit Non-Goals

- **NG-01:** No change to the overflow path: when the one-line summaries do not all fit, the index is built exactly as today (flat shares or category tree), with no whole entries added.
- **NG-02:** No ranking by relevance, recency or use; the choice of whole entries depends only on the store's content and the budget.
- **NG-03:** No new frontmatter value; `l0: body` and `l0: none` keep their meaning.
- **NG-04:** No change to `memory_search`, `memory_get` or their result shapes.
- **NG-05:** No per-space budget for expansion; one budget covers the whole index, as today.

---

## 4. Functional Requirements

### FR-01: Expansion fills the unused budget
- Expansion applies only when every pinned entry and every one-line summary fits in the index budget (the flat path).
- After placing them, the compiler replaces one-line summaries with the entry's whole text (heading, type and body, the same form an `l0: body` entry has) while the index stays within the budget.
- Eligible entries are active entries shown as one line: `l0: line` (the default) and `l0: always`. `l0: body` entries are already whole; `l0: none` entries stay out.
- Both the global index and the project index use this rule, each against its own budget.
- The budget is measured as today (feature 11 FR-07): the estimated tokens of entry texts (pinned entries, summary lines and whole entries); section headings, the generated-file comment, the title and the precedence line are not counted.

### FR-02: Deterministic order, no cliff
- Eligible entries are considered in the order the index already uses: spaces in section order, entries by identifier within a space.
- An entry is expanded when its whole text, in place of its summary line, still fits in what is left of the budget; when it does not fit, it stays one line and the compiler moves on to the next entry.
- The same store content and the same budget always produce byte-identical output (prefix cache).
- While the store stays on the flat path, adding one entry reduces the room left for whole entries by at most that entry's whole size (its summary line, plus the extra for showing it whole if it is chosen). How many whole entries this turns back into lines depends on their sizes: for entries of equal size it is at most ceil(line size / (whole size - line size)) + 1; when the whole entries are each smaller than the new entry, more of them can turn back at once. This bound, not a fixed count, is the no-cliff promise.
- The promise does not cover the step from the flat path to the overflow path: there the overflow path applies unchanged (NG-01), so any entries still whole at that point turn back into lines at once (OQ-04).

### FR-03: Whole entries look like pinned whole entries
- A whole entry is shown in exactly the same form as an `l0: body` entry (a heading with its identifier and type, then its body), so the agent sees its body and needs no fetch.
- No new line is added to the index: summary lines keep their current form, which already tells the agent to fetch with `memory_get`.

### FR-04: Turn expansion off
- A setting in the machine configuration turns expansion on or off. With it off, the index is byte-identical to the output before this feature.
- Expansion is on by default (OQ-01).
- `faber-memory compile` reports how many entries were shown whole in the global index and, when run inside a project, in that project's index. Other project indexes it refreshes are not reported. Outside a project only the global count is reported.

### FR-05: Existing guarantees stay
- Pinned entries over budget still stop the compile as today; overflow warnings, the 80% early warning (measured on one-line summaries, as today) and the direct-save check keep their behavior.
- Entries shown whole count as shown in the index for the direct-save check, as summary lines do today.
- With expansion off, every existing index test passes unchanged; with it on, tests that assert the flat output state the setting they need.
- Feature 10 FR-02 (a fitting store is byte-identical to feature 11's flat output, CTI-010) is amended: this holds with expansion off, and with expansion on when no entry is expanded.
- Amended by [feature 16](../16-layered-index-guidance/prd.md) `FR-05`: the byte-identity promises against earlier output (here and in feature 10 FR-02) hold except for the fixed layer note and search-only line; the same content still gives the same bytes.

---

## 5. Primary User / Execution Flow

```mermaid
flowchart TD
    A["Compile index"] --> B{"Pinned + all summary lines fit the budget?"}
    B -->|No| C["Today's overflow path (flat shares or tree), unchanged"]
    B -->|Yes| D{"Expansion on?"}
    D -->|No| E["Today's flat output, byte-identical"]
    D -->|Yes| F["Walk eligible entries in index order"]
    F --> G{"Whole text fits in what is left?"}
    G -->|Yes| H["Show entry whole"]
    G -->|No| I["Keep summary line"]
    H --> F
    I --> F
    F --> J["Flat output with whole entries and summary lines, no new line"]
```

---

## 6. Edge Cases & Failure Modes

| Condition | Expected System Response |
| :--- | :--- |
| **Empty store** | Same empty index as today; no guidance line. |
| **Every entry fits whole** | Every eligible entry is whole; no guidance line, since nothing needs a fetch. |
| **No entry fits whole** | All summary lines, as today; no guidance line. |
| **One very long entry early in the order** | It stays one line; later shorter entries can still be whole (FR-02). |
| **Store grows past the flat path** | Overflow path as today; no whole entries beyond `l0: body` (NG-01). |
| **Invalid setting value** | Treated as the default, with a `doctor` warning; the compile does not fail. |
| **Entry body contains Markdown headings** | Shown as-is, the same as an `l0: body` entry today. |
| **Index inlined into an engine file with a size limit** | The index stays within the token budget, as today; feature 09's size warnings for engine instruction files apply unchanged. |

---

## 7. Open Questions & Dependencies

| ID | Question / Dependency | Impact | Status |
| :--- | :--- | :--- | :--- |
| **OQ-01** | Default of the expansion setting. **Answer:** on by default; existing tests that assert flat output set it off. | Compatibility, cost | `Answered (owner, 2026-12-07)` |
| **OQ-02** | Whether `l0: always` entries are eligible. **Answer:** yes (FR-01). | Scope | `Answered (owner, 2026-12-07)` |
| **OQ-03** | Expansion makes small-store indexes larger (up to the budget) on every session start. **Answer:** accepted; the index is prefix-cached and the benchmark measures total tokens including tool-call turns. | Cost | `Answered (owner, 2026-12-07)` |
| **OQ-04** | Whether the no-cliff promise must also hold where the store leaves the flat path. **Answer:** no for the first version; the overflow path stays unchanged (NG-01), and a later feature can expand within tree mode if the benchmark shows a need. | Scope | `Answered (owner, 2026-12-07)` |
| **DEP-01** | A protocol v2 rerun (cards for the post-0.9.2 benchmark) measures the 20-rule and 21-rule cells after implementation. | Evidence | `Open` |

---

## 8. Review & Approval Record

> One row per event, appended at the end, never rewritten. **Kind:** `discussion`, `waiver` or `approval`. **Scope:** the requirement and scenario IDs covered, an ID-less item by section and first words, or `whole spec`. **Outcome** of a discussion: `done`, `cap`, `budget`, `stalemate`, `stopped` or `error` (only `done` qualifies); a waiver holds the owner's reason, an approval the approver. **Ledger:** a publishable reference, or `private`. Rules: `rules/documentation-rules.md` §6.

| Date | Kind | Scope | Author model | Reviewer model | Outcome | Ledger |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| 2026-12-07 | discussion | whole spec except the Purpose line and §2.2 second bullet (reworded after the final round, F-12) | claude-opus-5-5 (medium) | codex / gpt-6-sol (medium) | cap | private |
| 2026-12-07 | discussion | Purpose line, §2.2 second bullet, FR-02 first bullet, FR-04 default, OQ-01..OQ-04 answers (F-12..F-14) | claude-opus-5-5 (medium) | codex / gpt-6-sol (medium) | done | private |
| 2026-12-07 | approval | whole spec | claude-opus-5-5 (medium) | — | owner | private |
