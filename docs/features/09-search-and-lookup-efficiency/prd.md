---
id: feature.search-and-lookup-efficiency.prd
type: prd
feature: search-and-lookup-efficiency
status: approved
last_updated: 2026-12-04
---

# FaberSEP Memory: Search and Lookup Efficiency — Product Requirements Document (PRD)

> **Approved 2026-12-04.** Makes `memory_search` find rules written in other words, and makes a lookup cost fewer model turns and fewer tokens, without adding runtime dependencies (**WHAT** and **WHY**). Verification scenarios live in [acceptance_criteria.md](acceptance_criteria.md) (`SLE-` prefix). How the startup index stays complete as the store grows (category tree) is a separate feature ([10](../10-category-tree-index/prd.md)). Benchmark method stays in [feature 08](../08-benchmark-evidence/prd.md).

---

## 1. Capability Scope Matrix

| Capability | Target Release | Priority | Primary User / Caller | Status |
| :--- | :--- | :--- | :--- | :--- |
| **Alternative phrasings (aliases) on entries and proposals** | `v0.7` | `P0 (Must Have)` | AI coding agent, maintainer | `Built` |
| **Field-weighted ranking and word-form matching** | `v0.7` | `P0 (Must Have)` | AI coding agent | `Built` |
| **Bounded search results with inlined short bodies** | `v0.7` | `P0 (Must Have)` | AI coding agent | `Built` |
| **Startup index written into the instruction file of engines without file import** | `v0.7` | `P0 (Must Have)` | User of an engine without file import (Antigravity, Codex) | `Built` |
| **Read-only tools pre-approved where the engine supports per-tool approval** | `v0.7` | `P1 (Should Have)` | User of such an engine (Codex today) | `Built` |
| **Search guidance for query rewriting** | `v0.7` | `P1 (Should Have)` | AI coding agent | `Built` |

---

## 2. Problem Statement & Value

### 2.1 Problem

The [2026-12-04 benchmark](../../benchmark.md), run with Codex as the agent, showed four product problems. They are not specific to Codex: any agent pays for the same turns, and every engine whose instruction file cannot import a file has the same startup read.

1. **Paraphrases miss.** Search matches exact words only. A query that describes a rule in other words ("billing requests taking too long" for a billing timeout rule) found the target first in 0 of 5 cases at 100 and 300 rules. Ties between entries that share the same words are broken alphabetically.
2. **Lookups cost turns.** With FaberSEP Memory, the agent (Codex in that run) used 2.76 times the total input of one Markdown file holding all 300 rules. Most of that was repeated, cached context from extra turns: uncached input was lower than the Markdown file's (43,508 against 52,648). On an engine without file import (Antigravity and Codex today; Claude Code imports the file with `@`) every session spends a turn reading the startup index file, and every rule needs a search call and then a separate fetch call.
3. **Search answers are large.** A search returns up to 50 results as indented JSON, without saying whether more matched.
4. **The engine blocks the read tools.** Four sessions were invalid because the engine (Codex in that run) held a memory tool for approval.

### 2.2 Expected Outcome

An agent finds a rule written in other words when the rule's author listed such phrasings, usually answers a rule question with one search call, and on every engine without file import starts each session with the startup index already in context. Startup index content, determinism and prompt-cache behavior stay as they are.

---

## 3. Explicit Non-Goals

- **NG-01:** No vector or embedding search, model download or runtime dependency (zero runtime dependencies stays).
- **NG-02:** No change to which entries the startup index lists, and no selection by usage (feature 10 adds the category tree; the index stays compiled from committed content only).
- **NG-03:** No automatic promotion of search-only entries into the startup index, whatever the store size.
- **NG-04:** Engines that import the index file (Claude Code) or have no instruction file (Cursor, Claude Desktop) keep their current blocks.
- **NG-05:** `memory_propose` stays without pre-approval.
- **NG-06:** Benchmark method, reruns and published numbers belong to feature 08.

---

## 4. Functional Requirements

### FR-01: Aliases on entries and proposals
- An entry may carry an optional list of alternative phrasings (`aliases`): at most 5, each at most 60 characters, plain words.
- `memory_propose` accepts `aliases`; its description asks the agent to add 2 to 5 phrasings a user would use for the same thing in other words.
- Proposal, approval and compile reject an aliases list that breaks these limits or fails the existing secret and machine-path hygiene checks, with a message naming the entry and the limit.
- Entries without aliases behave as today; existing stores need no migration.

### FR-02: Field-weighted ranking
- Search scores the identifier, summary, tags, aliases and body as separate fields. Identifier, summary, tags and aliases weigh more than the body; tags weigh the same as the summary.
- An entry's aliases do not lower its score through length normalisation of the body.
- Equal scores keep a deterministic order.

### FR-03: Word-form matching
- Search and indexing reduce common English word forms to one form (plural `-s`/`-es` and verb `-ed`/`-ing` endings), and ignore a small fixed list of filler words.
- A query with no searchable words left after filler removal is treated as an empty query (FR-04).
- The same query over the same committed store returns the same order on every machine.

### FR-04: Bounded results
- A search with a non-empty query returns at most 8 results by default; an empty query lists at most 50 entries, as today.
- An optional `limit` argument, a whole number from 1 to 50, replaces the default for both kinds of search; any other value is rejected with an error naming the range.
- Every search answer carries a top-level `total_matches` field next to `results`, so the agent can tell when results were cut.
- The answer is compact JSON without indentation or line breaks.

### FR-05: Inlined short bodies
- For a non-empty query, take the active results (entries, not pending proposals) in rank order. The body of the first, and of the second when its score is at least 90% of the first one's score, is included in the answer when that body is at most 250 estimated tokens (UTF-8 bytes divided by 4, rounded up). Pending proposals and category results ranked between or above them are skipped for this rule and never move the slots.
- Longer bodies and later results carry no body; the agent fetches them with `memory_get`.
- An empty-query listing never includes bodies, and pending proposals never carry an inlined body.

### FR-06: Startup index inside the instruction file of engines without file import
- An engine without file import is one whose instruction file cannot reference another file, so its managed block today tells the agent to read the index file (Antigravity and Codex today; the engine table marks it). For every such engine, the managed block in its global instruction file contains the compiled startup index text and the tool guidance line, instead of an instruction to read the index file. Codex's block also carries the project-index instruction of [feature 11](../11-spaces/prd.md) FR-08 (fetch `index:project` once when the session is inside a Git repository); it is written in every case and is a no-op outside a Git repository. *Amended by [feature 14](../14-fewer-round-trips/prd.md) FR-01 (2026-12-07): the Codex block carries that instruction only when remembered project folders have enabled spaces, and then names those folders (more than 20: the general form); with none it carries no instruction.*
- `init` compiles the index before writing the block, as it does today; when that compile fails, `init` writes no block and reports the compile error.
- `compile`, `sync`, `approve` and a direct save rewrite the block when its current content differs from the block they would write, whether or not the index file changed. So a block left stale by an earlier failed write, or by an older version's read instruction, is repaired by the next `compile`.
- `compile --check` never writes an engine instruction file.
- The block is updated only when the file already exists and holds a FaberSEP managed block; the tool never creates the file or adds a block outside `init`.
- Compile fails with a hygiene error when an entry would put the managed-block markers into the compiled index.
- The write is atomic, follows symlinks and leaves text outside the block unchanged.
- When the file cannot be written, the startup index file is still updated and the command prints a warning naming the engine whose block is stale; the command does not fail.
- `doctor` reports, per engine, when the block differs from the current compiled index and tells the user to run `compile`.
- `init`, `compile` and `doctor` warn when an engine instruction file the tool writes exceeds that engine's known size limit for that file; an engine with no known limit gets no warning. Antigravity has one: 24,000 bytes per rules file (its built-in documentation, checked with Antigravity CLI 1.5.24), so the warning applies to its global instruction file. Codex reads its global instruction file (`~/.codex/AGENTS.md`, the only Codex file the tool writes) whole; its `project_doc_max_bytes` cap (32 KiB by default, content past the cap is cut silently from the end) applies only to project instruction files, which the tool never writes (checked with codex-cli 0.173.0, DEP-03). `doctor` reports the size of each inlined block in bytes and estimated tokens, so its context cost stays visible.
- `docs/guide.md` explains the inlined block, which engines get it, the size trade-off and how to repair a stale block.

### FR-07: Read-only tools pre-approved where the engine supports it
- On a new connection to an engine whose MCP configuration supports per-tool approval (Codex today; another engine is added once its setting is confirmed, DEP-01), `init` adds approval for `memory_search` and `memory_get` only, and `init --preview` lists it.
- An existing FaberSEP server entry in the engine's configuration is left unchanged; `doctor` reports when it lacks the approval and shows the lines to add.

### FR-08: Search guidance
- The `memory_search` description tells the agent to search again with other words (the system name plus a likely rule word) when the top results do not fit.

---

## 5. Primary User / Execution Flow

```mermaid
flowchart TD
    A["Session starts on an engine without file import"] --> B["Startup index already in the instruction file"]
    B --> C{"Rule needed is listed?"}
    C -->|Yes| D["Apply it, no tool call"]
    C -->|No| E["memory_search with keywords"]
    E --> F{"Top hit fits?"}
    F -->|Yes, body inlined| D
    F -->|Yes, body long| G["memory_get"] --> D
    F -->|No| H["Search again in other words"] --> F
```

---

## 6. Edge Cases & Failure Modes

| Condition | Expected System Response |
| :--- | :--- |
| **Aliases list longer than 5 or a phrase over 60 characters** | Proposal rejected with the limit named; no proposal written. |
| **Alias contains a secret or machine path** | Rejected by the hygiene check like any body text. |
| **Generic alias ("error", "slow")** | Accepted; field weighting and the 5-phrase cap bound its effect. Not detected automatically. |
| **Query matches more than the limit** | Results cut to the limit; the total count shows the cut. |
| **Top body exactly at the cap / just over** | At 250 estimated tokens inlined; over it not inlined. |
| **Engine instruction file missing or without a managed block** | Not created or changed by compile; the index file is still updated. |
| **Engine instruction file read-only or locked** | Index file updated, warning printed, exit status unchanged. |
| **Inlined block already equal to the block to write** | Instruction file not rewritten. |
| **Index unchanged but an inlined block stale** | Block rewritten on the next `compile`. |
| **Query of filler words only** | Treated as an empty query: listing, up to 50, no bodies. |
| **User edited text outside the block** | Kept byte for byte. |
| **Entry body contains the block markers** | Compile fails with a hygiene error naming the entry. |

---

## 7. Open Questions & Dependencies

| ID | Question / Dependency | Impact | Status |
| :--- | :--- | :--- | :--- |
| **OQ-1** | Pre-approve the two read-only tools by default on new installs of an engine that supports per-tool approval, with existing installs only reported by `doctor` (FR-07)? Answered by the owner (2026-12-04): yes, so users are not asked for permission on every lookup. | Permissions | `Closed` |
| **OQ-2** | Should an opt-in "all bodies in the startup index" mode for small stores exist? Answered by the owner (2026-12-04): no; feature 10 keeps every listed entry reachable through the category tree instead. | Scope | `Closed` |
| **OQ-5** | May `compile`, `sync`, `approve` and direct saves update an existing managed block in an engine instruction file (FR-06)? Answered by the owner (2026-12-04): yes, with the FR-06 guards. | File-write boundary | `Closed` |
| **DEP-01** | Per-tool approval settings: Codex's, as used by the benchmark harness, confirmed against the current Codex CLI before release; Antigravity's and other engines' checked and added when they exist. | Compatibility | `Open` |
| **DEP-02** | Feature 08 reruns measure the effect; the v0.5.2 results stay the frozen pre-fix baseline. | Evidence | `Open` |
| **DEP-03** | Engine instruction-file limits: on 2026-12-04 codex-cli 0.173.0 read a 36 KB global `~/.codex/AGENTS.md` whole and cut a 36 KB project `AGENTS.md` at 32 KiB (`project_doc_max_bytes`) without notice. Re-checked on the current Codex version before each release; a limit found on a file the tool writes is added to the size warning. | Compatibility | `Open` |
