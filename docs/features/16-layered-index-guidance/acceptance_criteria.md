---
id: feature.16-layered-index-guidance.acceptance_criteria
type: acceptance_criteria
feature: 16-layered-index-guidance
status: draft
last_updated: 2026-12-17
---

# Layered Index Guidance — Acceptance Criteria (BDD)

> **Purpose:** Defines the testable behavioral contract for Layered Index Guidance using atomic **GIVEN / WHEN / THEN** scenarios. Discussions and approvals of these scenarios are recorded in the PRD's **Review & Approval Record** ([prd.md](prd.md)), not here.

---

## 1. Scenario Coverage & Traceability Matrix

| Scenario ID | Requirement | Group | Summary | Status |
| :--- | :--- | :--- | :--- | :--- |
| `LIG-01` | `FR-01` | Happy Path | Global index with one-line entries carries the layer note under the title | `Pending` |
| `LIG-02` | `FR-01` | Happy Path | Project index with one-line entries carries the layer note | `Pending` |
| `LIG-03` | `FR-01` | Happy Path | Tree-mode index carries the layer note; tree guidance and closing line unchanged | `Pending` |
| `LIG-04` | `FR-01` | Edge Case | The layer note appears once and not at the end | `Pending` |
| `LIG-05` | `FR-01` | Edge Case | Empty index carries no layer note and no search-only line (global and project) | `Pending` |
| `LIG-06` | `FR-01` | Edge Case | Fully whole index carries no layer note and keeps the full-coverage note | `Pending` |
| `LIG-07` | `FR-02` | Happy Path | Layer note replaces the partial-expansion note | `Pending` |
| `LIG-08` | `FR-02` | Edge Case | Search-only entries with nothing listed give the search-only line (global) | `Pending` |
| `LIG-09` | `FR-02` | Edge Case | Search-only entries with nothing listed give the search-only line (project) | `Pending` |
| `LIG-10` | `FR-02` | Edge Case | Whole entries plus search-only entries give the search-only line, not the layer note | `Pending` |
| `LIG-11` | `FR-03` | Happy Path | `init` writes the new instruction line; the rest of the block is byte-identical | `Pending` |
| `LIG-12` | `FR-03` | Happy Path | Inline engines carry the same layer note as the import engine | `Pending` |
| `LIG-13` | `FR-03` | Compatibility | Codex project-index line and full-coverage instruction line are unchanged | `Pending` |
| `LIG-14` | `FR-04` | Happy Path | `initialize` carries the layer guidance when nothing is damaged | `Pending` |
| `LIG-15` | `FR-04` | Happy Path | `initialize` carries layer guidance then the damage warning | `Pending` |
| `LIG-16` | `FR-04` | Happy Path | The first tool response repeats only the damage warning | `Pending` |
| `LIG-17` | `FR-05` | Happy Path | The note takes no room from entries | `Pending` |
| `LIG-18` | `FR-05` | Happy Path | Same content compiles to the same bytes | `Pending` |
| `LIG-19` | `FR-01`, `FR-04` | Live Check | An agent fetches the governing one-line entries in one call before acting | `Pending` |
| `LIG-20` | `FR-04` | Live Check | Extra start-up tokens from the MCP instructions in Claude Code are reported | `Pending` |

`LIG-19` and `LIG-20` are model-driven checks (DEP-01) and are not part of `npm test`.

---

## 2. BDD Authoring Rules

1. **Behavior Over Implementation:** Describe observable index text, instruction-file text, MCP responses and agent tool calls — never internal names.
2. **Atomic Scenarios:** Each scenario verifies **one** concrete outcome.
3. **Observable Assertions:** Name the exact note text from the PRD and where it appears.

---

## 3. Detailed BDD Scenarios

### Group A: Layer note (FR-01)

#### Scenario LIG-01: Global index with one-line entries carries the layer note under the title
- **GIVEN:** a default space with at least one active entry shown as a one-line summary
- **WHEN:** the global index is compiled
- **THEN:** the line directly after the precedence line is the layer note text of `FR-01`, exactly

#### Scenario LIG-02: Project index with one-line entries carries the layer note
- **GIVEN:** a project with an enabled space whose index shows at least one one-line summary
- **WHEN:** the project index is compiled
- **THEN:** the project index carries the layer note text of `FR-01` directly after its precedence line

#### Scenario LIG-03: Tree-mode index carries the layer note; tree guidance and closing line unchanged
- **GIVEN:** a store large enough that the index shows categories
- **WHEN:** the index is compiled
- **THEN:** the layer note is under the title, and the category guidance line and the closing line have the same text and the same position at the end as before this feature

#### Scenario LIG-04: The layer note appears once and not at the end
- **GIVEN:** any index that carries the layer note
- **WHEN:** it is compiled
- **THEN:** the layer note text occurs exactly once and is not among the lines after the last entry

#### Scenario LIG-05: Empty index carries no layer note and no search-only line
- **GIVEN:** an empty global store and, separately, a project whose enabled spaces hold no active entry
- **WHEN:** each index is compiled
- **THEN:** neither index contains the layer note or the search-only line

#### Scenario LIG-06: Fully whole index carries no layer note and keeps the full-coverage note
- **GIVEN:** a global store where every active entry is shown whole and no remembered project has enabled spaces
- **WHEN:** the global index is compiled
- **THEN:** it contains no layer note and ends with the feature 15 full-coverage note, unchanged

### Group B: Notes at the end (FR-02)

#### Scenario LIG-07: Layer note replaces the partial-expansion note
- **GIVEN:** a store where some entries are shown whole and at least one stays a one-line summary
- **WHEN:** the index is compiled
- **THEN:** it carries the layer note and does not contain the feature 15 partial-expansion note

#### Scenario LIG-08: Search-only entries with nothing listed give the search-only line (global)
- **GIVEN:** a global store whose only active entries are search-only
- **WHEN:** the global index is compiled
- **THEN:** it contains the search-only line text of `FR-02` and no layer note

#### Scenario LIG-09: Search-only entries with nothing listed give the search-only line (project)
- **GIVEN:** a project whose enabled spaces hold only search-only active entries
- **WHEN:** the project index is compiled
- **THEN:** it contains the search-only line text of `FR-02`, no layer note, and not the text that says there are no active entries

#### Scenario LIG-10: Whole entries plus search-only entries give the search-only line, not the layer note
- **GIVEN:** a store with one entry pinned whole and one active search-only entry, and no one-line entry
- **WHEN:** the index is compiled
- **THEN:** it contains the search-only line and no layer note

### Group C: Instruction files (FR-03)

#### Scenario LIG-11: `init` writes the new instruction line; the rest of the block is byte-identical
- **GIVEN:** an engine with an import-based instruction file (Claude Code) and one with an inline index (Antigravity)
- **WHEN:** `init` wires each engine
- **THEN:** each managed block contains the instruction line text of `FR-03`, and apart from that line and the index text it is byte-identical to the block written before this feature

#### Scenario LIG-12: Inline engines carry the same layer note as the import engine
- **GIVEN:** a store whose global index carries the layer note
- **WHEN:** Claude Code, Antigravity and Codex blocks are written
- **THEN:** the index the Claude Code block imports and the index text inside the Antigravity and Codex blocks contain the same layer note line

#### Scenario LIG-13: Codex project-index line and full-coverage instruction line are unchanged
- **GIVEN:** a Codex install with remembered project folders, and separately a fully whole global index with no project spaces
- **WHEN:** the Codex block is written for each
- **THEN:** the project-index line and the full-coverage instruction line have the same text as before this feature

### Group D: MCP start-up instructions (FR-04)

#### Scenario LIG-14: `initialize` carries the layer guidance when nothing is damaged
- **GIVEN:** tracked instruction files that match their baselines
- **WHEN:** a client sends `initialize`
- **THEN:** the response instructions equal the layer guidance text of `FR-04`, exactly

#### Scenario LIG-15: `initialize` carries layer guidance then the damage warning
- **GIVEN:** a damaged tracked instruction file at server start
- **WHEN:** a client sends `initialize`
- **THEN:** the instructions hold the layer guidance, a blank line, then the feature 07 damage warning

#### Scenario LIG-16: The first tool response repeats only the damage warning
- **GIVEN:** a damaged tracked instruction file at server start
- **WHEN:** the first tool call of the session is answered
- **THEN:** the response carries the damage warning once and does not contain the layer guidance

### Group E: Budget and cache (FR-05)

#### Scenario LIG-17: The note takes no room from entries
- **GIVEN:** a store whose entries exactly fill the index budget before this feature
- **WHEN:** the index is compiled with this feature
- **THEN:** the same entries are shown whole, one-line or as categories as before, and the reported startup size includes the note

#### Scenario LIG-18: Same content compiles to the same bytes
- **GIVEN:** an unchanged store, settings and budget
- **WHEN:** the index is compiled twice
- **THEN:** both outputs are byte-identical

### Group F: Live checks (DEP-01)

#### Scenario LIG-19: An agent fetches the governing one-line entries in one call before acting
- **GIVEN:** a store where two one-line entries govern a task and their full text holds required values the summaries do not, and both bodies are longer than search inlines
- **WHEN:** an agent is given the task with the index loaded
- **THEN:** before its first acting step it fetches both entries in a single `memory_get` call, does not fetch entries shown whole, and applies the required values from the full text

#### Scenario LIG-20: Extra start-up tokens from the MCP instructions in Claude Code are reported
- **GIVEN:** a Claude Code session with the index imported and the MCP server connected
- **WHEN:** start-up input tokens are measured with and without the MCP layer guidance
- **THEN:** the difference is recorded in the benchmark results
