---
id: feature.16-layered-index-guidance.prd
type: prd
feature: 16-layered-index-guidance
status: approved
last_updated: 2026-12-17
---

# Layered Index Guidance — Product Requirements Document (PRD)

> **Purpose:** Makes the agent understand that the startup index (L0) is only the top layer of the memory: a one-line entry is the summary of a fuller entry, and the agent fetches the full text of the entries that govern its task, in one call, before it acts (**WHAT** and **WHY**). Verification scenarios live in [acceptance_criteria.md](acceptance_criteria.md) (`LIG-` prefix).

---

## 1. Capability Scope Matrix

| Capability | Target Release | Priority | Primary User / Caller | Status |
| :--- | :--- | :--- | :--- | :--- |
| **Layer note at the top of the startup index** | `v0.13` | `P0 (Must Have)` | Agent reading the global or project index | `Planned` |
| **Guidance that does not contradict the layer note** | `v0.13` | `P0 (Must Have)` | Agent reading the index and the engine instruction file | `Planned` |
| **Layer guidance in the MCP server start-up instructions** | `v0.13` | `P1 (Should Have)` | Agent of an engine with or without an instruction file | `Planned` |

---

## 2. Problem Statement & Value

### 2.1 Problem
The startup index shows most entries as one-line summaries and keeps their full text out, so the index stays small and cheap; the full text is one `memory_get` away. Nothing in the index says so. Agents read a summary line as the whole rule and act on it without fetching the entry.

Observed case: an agent was asked to queue work items for an unattended runner. The index listed the two governing rules only as summary lines. The agent never fetched them and missed the details that live only in their full text (a required label, the target column and a start time). A search it ran returned both entries at the top without their text, because the text was longer than the search inlines.

The guidance that exists works against fetching:
- The only index note about fetching sits at the end of the index and, since feature 15 `FR-02` (written to cut round trips), reads as a restriction: use `memory_search` or `memory_get` "only for one-line summaries or unlisted topics".
- The instruction line the engines carry after the index says to use the tools "for the details behind these lines", with no point in time.
- The MCP server sends no start-up guidance about layers; engines without an instruction file (Cursor, Claude Desktop) get none at all.

### 2.2 Expected Outcome
- An agent that reads the index knows that a one-line entry has fuller text and fetches the entries that govern its task, together, before acting.
- Entries shown whole (`###` sections) are applied directly and not fetched again.
- No note in the index or the instruction file contradicts the layer note.
- The index stays small: full text stays out of it, and the layer note is one fixed line.
- The prefix cache is not disturbed: the same store content still gives the same bytes; the note carries no counts, dates, identifiers or other changing values.

---

## 3. Explicit Non-Goals

- **NG-01:** No marker on each summary line; one note at the top covers every line.
- **NG-02:** No change to which entries are shown whole, one-line or left out (features 10, 11, 13 choices stay); the note does not take room from entries.
- **NG-03:** No change to `memory_search` results in this version: the short-body inline limit and the result shape stay (`OQ-03`).
- **NG-04:** No promise that Cursor or Claude Desktop show the MCP start-up instructions to the model; the server sends them, the client decides.
- **NG-05:** No change to the Codex project-index line (feature 14 `FR-01`) or to the tree category guidance line and the closing line (features 10, 15 `FR-03`), in text or position.

---

## 4. Functional Requirements

### FR-01: Layer note at the top of the index
- The compiled index (global and project, each on its own) carries one fixed layer note directly under the title, next to the precedence line, when at least one entry is shown as a one-line summary or at least one category is shown.
- Text of the note:

  > This is the layer 0 memory index. Entries listed as `- id (type): summary` have fuller instructions or details. Before acting, fetch all entries that govern the task and whose bodies you have not yet seen, together in one `memory_get` call using `ids`. Apply complete `###` entries directly. Search for relevant topics missing from the index.

- The note is not repeated at the end of the index.
- The note is fixed text: it holds no count, date, identifier, space name or other value from the store, so it changes only when it appears or disappears.
- An index with no one-line summary and no category (empty, only whole entries, only search-only entries) carries no layer note.

### FR-02: Notes at the end of the index do not contradict the layer note
- When the layer note is shown, the partial-expansion note of feature 15 `FR-02` is not emitted.
- When the layer note is not shown, feature 15 `FR-02` holds unchanged: the full-coverage notes (global and project) and the partial-expansion note keep their text and conditions.
- When the index lists no one-line summary and no category but the shown spaces hold at least one active search-only entry, the index carries this fixed search-only line instead:

  > Some active entries are available only through `memory_search`. Search for relevant topics missing from this index.

- A project index in that state no longer says that its enabled spaces have no active entries; that text stays only for a project whose enabled spaces hold no active entry at all.

- The tree category guidance line and the closing line keep their text and position (NG-05).

### FR-03: Instruction-file line without contradiction
- The fixed tool guidance line written into engine instruction files (Claude Code `CLAUDE.md`, Antigravity `GEMINI.md`, Codex `AGENTS.md`) changes once, to:

  > Use the faber-memory MCP tools: memory_get for the full text of entries the startup index lists as one line, memory_search for topics it does not list; when you learn a durable rule, decision, lesson or preference, call memory_propose (the user approves it later; never edit memory files directly). When the user explicitly asks you to remember something, call memory_propose with source "user" and their exact words in user_quote; it is saved at once.

- The full-coverage instruction line for inline engines (feature 15 `FR-02`) and the Codex project-index line stay as they are.
- The rest of each managed block stays byte-identical. Existing installs pick the new line up on the next `init` or block refresh; until then the old line and the new layer note must not contradict each other (the old line only says what the tools are for).
- Amends feature 06 `FR-09` (the fixed line text) and its scenario `UDM-23`.

### FR-04: Layer guidance in the MCP start-up instructions
- The MCP server's `initialize` response always carries fixed layer guidance in its instructions:

  > FaberSEP Memory keeps rules in layers. When your instructions include its startup index, entries listed there as one line are summaries of fuller entries; before acting, fetch the full text of every entry that governs the task and that you have not seen, together in one memory_get call. When no startup index is loaded, first call memory_search with the task's topics, then fetch the missing bodies of the matches that govern the task in one memory_get call.

- When feature 07 has a damage warning, the instructions hold the layer guidance first, then the damage warning, separated by a blank line.
- The once-only repeat with the first tool response (feature 07 `FR-04`) carries only the damage warning, never the layer guidance.
- Amends feature 07 `FR-04` ("without damage the `initialize` response is unchanged" becomes: without damage it carries only the layer guidance) and its scenario `IFH-11`.

### FR-05: Budget, size and cache
- The layer note and the search-only line are reserved guidance like the precedence line (feature 11 `FR-07`): they are counted in neither the index budget nor a tree budget, so no entry that fitted before is dropped or turned back into one line.
- Like the precedence line, they are not part of the entry token estimate that `compile` reports against the budget; they are part of the written index file, so checks that measure the real file (the instruction-file size warning of feature 09 `FR-06`) include them.
- The same store content, settings and budget still give byte-identical output (feature 11 `FR-07`, feature 13 `FR-02`).
- Amended guarantees: the promises that an index is byte-identical to the output of an earlier feature (feature 10 `FR-02`, feature 13 `FR-04`/`FR-05`, feature 14 `NG-03`, feature 15 `NG-05` and its zero-expansion edge case) now hold except for the layer note and the search-only line. The upgrade changes the index once; later compiles of the same content are stable.

---

## 5. Primary User / Execution Flow

```mermaid
flowchart TD
    A["Compile index (global or project)"] --> B{"Any one-line entry or category shown?"}
    B -->|Yes| C["Layer note under the title; no partial-expansion note at the end"]
    B -->|No| D{"Active search-only entries in shown spaces?"}
    D -->|Yes| E["Search-only line"]
    D -->|No| F["No layer guidance; feature 15 notes as today"]
    C --> G["Agent fetches governing one-line entries in one memory_get, then acts"]
    H["MCP initialize"] --> I["Layer guidance, then damage warning if any"]
```

---

## 6. Edge Cases & Failure Modes

| Condition | Expected System Response |
| :--- | :--- |
| **Empty store** | No layer note, no search-only line; the index is as today. |
| **Every entry shown whole** | No layer note; feature 15 full-coverage note as today. |
| **Whole entries plus search-only entries, no one-line entry** | No layer note; the search-only line is shown. |
| **Only search-only entries** | No layer note; the search-only line is shown. |
| **Tree mode (categories shown)** | Layer note at the top; tree guidance and closing line unchanged at the end. |
| **Project index next to the global index** | Each index decides on its own content; both may carry the note. |
| **Old instruction line still installed** | Old line plus new layer note; no contradiction (FR-03). |
| **Damage warning present at server start** | Instructions hold layer guidance, then the warning; the first tool response repeats only the warning. |
| **Client ignores MCP instructions** | Nothing breaks; the index note still guides engines with an instruction file (NG-04). |
| **Engine instruction file near its size limit** | The note adds one fixed line; feature 09 size warnings apply as today. |

---

## 7. Open Questions & Dependencies

| ID | Question / Dependency | Impact | Status |
| :--- | :--- | :--- | :--- |
| **OQ-01** | Is fetching mandatory for every one-line entry that governs the task, or also for merely related ones? **Answer:** mandatory for entries that govern the task; topical similarity alone does not call for a fetch. | Round trips, correctness | `Answered (owner, 2026-12-17)` |
| **OQ-02** | Include the MCP start-up instructions in this change? **Answer:** yes (FR-04). | Reach, duplicate text in Claude Code | `Answered (owner, 2026-12-17)` |
| **OQ-03** | Change search results (larger inline limit or an "omitted body" marker) in this version? **Answer:** no; revisit if the behavior check (`LIG-19`) fails. | Scope | `Answered (owner, 2026-12-17)` |
| **DEP-01** | A model-driven check measures whether agents fetch governing entries in one call and the extra tokens the MCP instructions add in Claude Code (`LIG-19`, `LIG-20`). | Evidence | `Open` |

---

## 8. Review & Approval Record

> One row per event, appended at the end, never rewritten. **Kind:** `discussion`, `waiver` or `approval`. **Scope:** the requirement and scenario IDs covered, an ID-less item by section and first words, or `whole spec`. **Outcome** of a discussion: `done`, `cap`, `budget`, `stalemate`, `stopped` or `error` (only `done` qualifies); a waiver holds the owner's reason, an approval the approver. **Ledger:** a publishable reference, or `private`. Rules: `rules/documentation-rules.md` §6.

| Date | Kind | Scope | Author model | Reviewer model | Outcome | Ledger |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| 2026-12-17 | discussion | design before the spec text (problem and proposal; not the PRD or acceptance criteria text) | claude-opus-5-5 (medium) | codex / gpt-6.3-astra (high) | done | private |
| 2026-12-17 | waiver | whole spec | claude-opus-5-5 (medium) | — | owner: no spec-text review needed; the design was reviewed to done before the spec was written | private |
| 2026-12-17 | approval | whole spec | claude-opus-5-5 (medium) | — | owner | private |
