---
id: feature.14-fewer-round-trips.prd
type: prd
feature: 14-fewer-round-trips
status: in_review
last_updated: 2026-12-17
---

# Fewer Round-Trips per Task — Product Requirements Document (PRD)

> **Purpose:** Defines the intended behavior, user goals, functional requirements (`FR-01`–`FR-07`), boundaries, and edge cases for cutting the number of model requests an agent needs to apply remembered rules (**WHAT** and **WHY**). Verification scenarios live in [acceptance_criteria.md](acceptance_criteria.md).

---

## 1. Capability Scope Matrix

| Capability | Target Release | Priority | Primary User / Caller | Status |
| :--- | :--- | :--- | :--- | :--- |
| **Codex project-index instruction only where a project has enabled spaces** | `v0.11` | `P0 (Must Have)` | Codex agent at session start | `Implemented` |
| **Short bodies of the top matches inside multi-query search results** | `v0.11` | `P0 (Must Have)` | Connected AI agent via MCP | `Implemented` |
| **Smaller default page for multi-query search** | `v0.11` | `P0 (Must Have)` | Connected AI agent via MCP | `Implemented` |
| **Category view that says unlisted rules need a search** | `v0.11` | `P1 (Should Have)` | Connected AI agent via MCP | `Implemented` |
| **Benchmark reports model requests per task, repeats cells and runs the full-file baseline in the same run** | `v0.11` | `P1 (Should Have)` | Maintainer running protocol v2 benchmarks | `Implemented` |
| **Antigravity as a second benchmark engine for the 20- and 100-rule scale cells** | `v0.11` | `P2 (Nice to Have)` | Maintainer running protocol v2 benchmarks | `Implemented` |

---

## 2. Problem Statement & Value

### 2.1 Problem
In the protocol v2 run on `@fabersep/memory@0.10.1` (Codex `gpt-6-luna`, low effort; [benchmark results](../../benchmark.md)), every FaberSEP Memory (`C`) scale cell applied the right rules except one 1,000-rule tree cell, but `C` cost more than one plain rules file (`B2`) at 20 and 100 rules and was slower at every size. The startup index itself is not the cause: at 20 rules it is about the same size as the plain file (about 1,400 estimated tokens each), as [feature 13](../13-progressive-l0-expansion/prd.md) intended. The cost comes from extra model requests, because every tool call sends the whole conversation to the model again (about 13,000 tokens per request in these cells, and 3–5 seconds):

1. **A wasted project-index call on Codex.** The global Codex block tells the agent to fetch `index:project` whenever the session is inside a Git repository ([feature 11](../11-spaces/prd.md) FR-08, [feature 09](../09-search-and-lookup-efficiency/prd.md) FR-06). In four of the measured `C` cells the agent made that call and got back "no project space is enabled here". At 20 rules that turned a one-request task into a two-request task.
2. **Search, then a second call for the bodies.** Multi-query search returns summaries only ([feature 12](../12-single-turn-retrieval-and-resilient-tree/prd.md) FR-02), so the agent always needs a second `memory_get` request to read the rule it found. The 100-rule cells used four requests where `B2` used one.
3. **Large search pages.** The multi-query default page is 20 matches per query; the measured responses were 12–13 KB and stayed in the context for every later request.
4. **A wrong rule picked from a category.** In the 1,000-rule tree cell the agent opened two categories (20 KB), picked a similarly named rule (`billing-api-timeout`) and never searched for the unlisted `billing-timeout` rule it needed.
5. **The evidence is too thin to publish cost claims.** Each cell ran once, cache warmth was not controlled, the per-request usage Codex logs was deleted with the session, and the `B2` figures at 100 and 300 rules came from an earlier run.

### 2.2 Expected Outcome
- Request budget, counted as model requests per task session in a folder with no enabled project space:
  - a store whose needed rule bodies are all in the startup index (20 rules in the benchmark) answers in **one model request**, so `C` costs about the same as `B2` plus the tool definitions;
  - a task whose needed rules have short bodies (at most 250 estimated tokens) and are top matches of their queries answers in **at most two model requests** (one search that already carries the bodies, then the answer).
- Each of these adds one request: a Codex session in a folder with enabled spaces (the project-index fetch), and a needed body that is long or not a top match (one `memory_get` for all such bodies).
- These budgets are measured targets for the live benchmark (`FR-05`), not guarantees: the agent may still choose other calls.
- Search responses stay small enough that they do not dominate later requests.
- The benchmark reports requests per task (and the median when a cell is rerun) and a same-run `B2` baseline, on Codex and, when needed, on Antigravity, so cost and speed claims in the README rest on evidence that can be reproduced.

---

## 3. Explicit Non-Goals

- **NG-01:** No new MCP tool and no change to `memory_propose`; the 3-tool surface stays (feature 12 NG-02).
- **NG-02:** No embeddings, vector search or runtime dependency (`NG-01` of the project).
- **NG-03:** No change to how the startup index is compiled or to the feature 13 expansion budget. (Amended by [feature 16](../16-layered-index-guidance/prd.md): the index gains a fixed layer note; the expansion budget is unchanged.)
- **NG-04:** No write into a project file Git tracks; feature 11 FR-08's rule that tracked files are never written stays, so the Codex project hint lives in the global block only.
- **NG-05:** No change to single-query search results ([feature 09](../09-search-and-lookup-efficiency/prd.md) FR-05 keeps its inlined short bodies and default page of 8).
- **NG-06:** No cash prices or billed-cost claims in benchmark output; cost stays in tokens and in a weighted token index derived from them ([feature 08](../08-benchmark-evidence/prd.md) FR-05).

---

## 4. Functional Requirements

### FR-01: Codex project-index instruction only for folders that have enabled spaces
- This amends [feature 11](../11-spaces/prd.md) FR-08 (Codex bullet) and [feature 09](../09-search-and-lookup-efficiency/prd.md) FR-06 (the sentence that the Codex block always carries the project-index instruction).
- The global Codex block carries the project-index instruction only when at least one remembered project folder has one or more enabled spaces. The instruction then names those folders and tells the agent to fetch `index:project` once at the start only when its working folder is one of them or inside one of them.
- When no remembered project folder has an enabled space, the Codex block carries no project-index instruction at all.
- When more than 20 folders qualify, the block keeps the general form (fetch once when inside a Git repository) instead of a list, so the block stays small.
- The block is rewritten by the same commands that keep it current today (`init`, `space enable`, `space disable`, `compile`, `sync`, `approve`, direct saves) and when the MCP server starts inside a project (feature 11 FR-08), so a fresh clone of a project with enabled spaces is listed from the next session on. A folder that no longer exists or whose identity changed drops out of the list on the next such command or server start.
- The session in which the MCP server first starts in a folder that is not yet listed gets no instruction, because Codex has already read the global block; its spaces stay reachable through search and fetch.
- Fetching `index:project` keeps working everywhere; only the instruction to call it changes. A session in a folder the tool has never seen does not load the project index at startup, and the spaces stay reachable through search and fetch, as feature 11 FR-08 already says.
- Engines with a per-project file (Claude Code, Antigravity) are unchanged.

### FR-02: Short bodies of the top matches in multi-query search
- This amends [feature 12](../12-single-turn-retrieval-and-resilient-tree/prd.md) FR-02 ("zero inline entry bodies" in multi-query mode).
- In multi-query mode, each query group applies the same short-body rule as single-query mode (feature 09 FR-05): the group's first active match, and its second when the second's score is at least 90% of the first's, carry their body when that body is at most 250 estimated tokens.
- A body appears at most once per response, on the entry object, even when the entry is a top match for several queries.
- Pending proposals, category results and empty-query listings never carry a body.
- The `memory_search` description tells the agent that the top matches already carry short bodies, so it fetches with `memory_get` only bodies that are missing.
- With 20 queries at most 40 bodies of at most 250 estimated tokens each can be inlined; the description recommends one query per rule needed.

### FR-03: Smaller default page in multi-query search
- This amends [feature 12](../12-single-turn-retrieval-and-resilient-tree/prd.md) FR-01 (multi-query default page of 20).
- The multi-query default page becomes **5 matches per query**. The allowed range (1–50), `total_matches`, `has_more`, `next_offset` and paging are unchanged, so no match is ever dropped silently.
- The `memory_search` description states the new default.

### FR-04: Category view says unlisted rules need a search
- When an opened category (`cat:<space>:<slug>`) is shown, its answer ends with one line saying that rules not listed in the startup index are not members of any category, and that the agent should run `memory_search` with the exact system and operation when the rule it needs is not in the list.
- The line is added once per `memory_get` response, not once per opened category.
- Category member lines and ordering are otherwise unchanged ([feature 10](../10-category-tree-index/prd.md) FR-05).

### FR-05: Benchmark evidence for requests, repeats and a same-run baseline
- This extends [feature 08](../08-benchmark-evidence/prd.md) for the scale cells.
- For every task session the benchmark records the number of model requests, taken from the engine's per-request usage records (never inferred from the number of tool calls, since one request can make several tool calls), the usage of each request (total input, cache-read input, output), and the number of tool calls separately. Codex per-request records are read from the session's own log before the temporary home is removed. When an engine gives no per-request records, the request count is `n/a`.
- Each scale cell runs once by default and can be set to run several times; with more than one session per cell, summaries report the median and the range for tokens, requests and wall time. Every session counts against the stage limit.
- When a scale run includes a `C` cell of a size, it also runs that size's `B2` cell in the same run, unless `B2` is unavailable for that size (for example the Codex instruction-document cap at 1,000 rules).
- The summary adds a **weighted token index** column: uncached input plus 0.1 times cache-read input, divided by the same value for `B2` of the same size and engine (`B2` = 1.0x). A second index column uses a 0.2 weight for comparison, and a relative wall-time column divides by `B2`'s wall time. Each weight is shown in its column heading, and the table states that the index is not a billed cost (feature 08 FR-05).
- The live request budgets of section 2.2 are acceptance targets for the 20-, 100- and 300-rule Codex `C` cells. A cell that misses its budget is rerun once; if the rerun also misses, the cell is recorded as failing the budget, with its request count and the tool calls it made. When a session's request count is `n/a`, the session stays valid for its task result but its request budget is `unverified`; the cell is rerun once, and a budget still `unverified` after the rerun is reported as such and never published as met.

### FR-06: Antigravity as a second benchmark engine
- The protocol v2 runner can run the scale cells with Antigravity (`agy`) in print mode with structured output, on the cheapest available model at its lowest effort, in an isolated home, with the same tasks, checks and session accounting as Codex.
- Antigravity reads the project index from its per-project rule file, so its `C` cells measure FaberSEP Memory without any Codex-specific instruction.
- When Antigravity's output does not report a usage field, that field is `n/a` (feature 12 FR-07), never `0`.
- Building the Antigravity runner is in scope; running it is conditional. The maintainer runs the 20- and 100-rule scale cells (`A`, `B2`, `C`) on Antigravity when a Codex result needs confirming or Codex-specific behavior is suspected (owner, 2026-12-07: "gerekirse", if needed).

---

### FR-07: Claude Code as a benchmark engine, with its own memory as setup B
- The protocol v2 runner can run the flat scale cells with Claude Code (`claude`) in print mode with structured output, on the cheapest model at its lowest effort (Haiku, `low`), in an isolated home (`HOME` and `CLAUDE_CONFIG_DIR` under the run's temporary folder), with the same task, answer check and session accounting as Codex. Without `--only` it runs `C` and `B` at 20, 100, 300 and 1,000 rules; `--only` can add that size's `A` or `B2`.
- Setup `B` is Claude Code's own memory (auto memory): every rule is a Markdown file with the frontmatter Claude Code writes, and `MEMORY.md` holds one index line per rule in corpus order, in the project memory folder of the session's workspace. Each `B` target is reported `index-reachable` when its index line is within the part of `MEMORY.md` a session sees, and `file-only` otherwise. Codex keeps `B` unavailable. A `late` variant of a `B` cell (`S-scale-<n>-B-late`, run only when named with `--only`, at sizes larger than the part of the index a session sees) moves the two target rules to the end of the index, as the most recently added rules, so they are `file-only`.
- Setup `C` gets the Claude Code global block (which imports the compiled index file) and the FaberSEP Memory MCP server as `faber-memory init` writes them; a `C` session whose memory server is not connected is not valid.
- Before live sessions, a wire check sends the first request of each planned `B` and `C` cell to a loopback receiver with no upstream and checks what reaches the model: `B` carries its native index (cut at the session limit) and no rule body, FaberSEP index or memory tools; `C` carries the FaberSEP index and memory tools (listed or deferred) and no native index.
- Claude usage is reported in the same keys as Codex: total input is uncached input plus cache writes plus cache reads, uncached input includes cache writes, and an unreported field is `n/a`. The session's own price estimate (`total_cost_usd`) is recorded with it; the request budgets of FR-05 do not apply.
- The sign-in is copied into the isolated home only for the length of a session; a sign-in the session refreshed is written back to the maintainer's credentials file.

## 5. Primary User / Execution Flow

```mermaid
flowchart TD
    A["Session starts"] --> B{"Rule body already in startup index?"}
    B -->|Yes| C["Answer in one request"]
    B -->|No| D{"Codex in a folder with enabled spaces?"}
    D -->|Yes| E["Fetch index:project once"]
    D -->|No| F["memory_search with one query per needed rule"]
    E --> F
    F --> G["Top matches carry short bodies; 5 per query by default"]
    G --> H{"All needed bodies present?"}
    H -->|Yes| I["Answer"]
    H -->|No| J["memory_get only the missing bodies"]
    J --> I
    I --> K["Requests: 2, plus 1 for the project-index fetch, plus 1 for missing bodies"]
```

---

## 6. Edge Cases & Failure Modes

| Condition | Expected System Response |
| :--- | :--- |
| **No remembered project folder has enabled spaces** | Codex block carries no project-index instruction. |
| **More than 20 folders have enabled spaces** | Codex block keeps the general "inside a Git repository" form. |
| **A listed folder was deleted or its remote changed** | It drops out of the list on the next command that rewrites the block. |
| **The top match's body is longer than 250 estimated tokens** | No body for it; the agent fetches it with `memory_get`. |
| **The same entry is the top match for several queries** | Its body appears once. |
| **A query group's top result is a pending proposal** | No body for it; the slot rule skips pending proposals as in feature 09 FR-05. |
| **An agent passes an explicit `limit` in multi-query mode** | That limit is used (1–50), as today. |
| **The Codex session log cannot be read** | Per-request usage is `n/a` for that session; the session's totals are still recorded and the session stays valid. |
| **Antigravity is not installed or not signed in** | The Antigravity cells are reported `unavailable` before any session is started. |

---

## 7. Open Questions & Dependencies

| ID | Question / Dependency | Impact | Status |
| :--- | :--- | :--- | :--- |
| **OQ-01** | Is naming project folders (absolute paths) in the global Codex instruction file acceptable? **Answer:** yes; the file is local to the user's machine and is not committed anywhere. | Privacy, UX | `Answered (owner, 2026-12-07)` |
| **OQ-02** | Default multi-query page. **Answer:** 5 per query (FR-03). | Token cost vs recall | `Answered (owner, 2026-12-07)` |
| **OQ-03** | Default repeats per scale cell. **Answer:** 1; the maintainer reruns a cell when a result needs confirming (FR-05). | Evidence vs quota | `Answered (owner, 2026-12-07)` |
| **OQ-04** | Cache-read weight for the relative cost column. **Answer:** 0.1 as the main column, with a 0.2 column for comparison (FR-05). | Reporting | `Answered (owner, 2026-12-07)` |
| **DEP-01** | Antigravity print mode reports per-session usage in its structured output; checked against the installed `agy` before the runner is built. **Checked 2026-12-07 (Antigravity CLI 1.5.25):** `agy --print <prompt> --output-format stream-json` runs one non-interactive session and prints an `init` event (with the model), one `step_update` event per step and a final `result` (status, response, usage). Each finished `agent_response` step carries that model request's usage, and the result's usage is the sum over those steps, so the request count comes from the steps. Usage keys are `input_tokens` (input not read from the cache), `cache_read_tokens`, `output_tokens`, `thinking_tokens` and `total_tokens`. The cheapest model at its lowest effort is the model ID `gemini-4-hydrogen-low` (effort is part of the ID). Everything `agy` reads lives under `$HOME/.gemini` (`GEMINI.md`, `config/mcp_config.json`, `antigravity-cli/`); the sign-in is a token in the macOS keychain, found through `$HOME/Library/Keychains`, so a temporary home holding only a link to that folder is signed in and has no MCP servers, plugins or instruction files. `agy models` prints "Please sign in" (exit status 0) without a sign-in. Not checked without a live session: that `agy` reads a workspace `AGENTS.md` as project rules (the `B2` cells depend on it; a `B2` application miss on Antigravity points here). | FR-06 feasibility | `Resolved` |
| **DEP-02** | Codex keeps a per-session log with per-request usage in its home folder (codex-cli 0.173.0); checked before FR-05 is built. **Checked 2026-12-07:** the log holds one `token_count` event per model request (with that request's usage) and is not written with `--ephemeral`, so the benchmark no longer passes that flag. | FR-05 feasibility | `Resolved` |
| **DEP-04** | Claude Code print mode reports per-request usage and loads its auto memory in a non-interactive session; checked against the installed `claude` before the runner is built. **Checked 2026-12-08 (Claude Code 2.1.337, Linux):** `claude -p <prompt> --output-format stream-json --verbose` prints a `system`/`init` event (model, tools, MCP servers with their status), one `assistant` event per content block (blocks of one model request share `message.id` and `message.usage`) and a final `result` with the answer, usage and `total_cost_usd`. Usage follows the Messages API (`input_tokens` excludes `cache_read_input_tokens` and `cache_creation_input_tokens`). Everything Claude Code reads is under `CLAUDE_CONFIG_DIR` (`CLAUDE.md`, `settings.json`, `.credentials.json` for the Linux sign-in); the auto memory of a workspace is `projects/<workspace path with each non-alphanumeric character replaced by "-">/memory/MEMORY.md`. A loopback capture showed the index in the first user message, cut after about 200 lines, with linked files read only on demand; MCP tools are deferred (listed by name and loaded through ToolSearch); an `@` import in `CLAUDE.md` is expanded when the imported file exists. | FR-07 feasibility | `Resolved` |
| **DEP-03** | Features 09, 11 and 12 PRDs and acceptance criteria are updated for the amended items in the implementation pull request. | Spec consistency | `Open` |

---

## 8. Review & Approval Record

> One row per event, appended at the end, never rewritten. **Kind:** `discussion`, `waiver` or `approval`. **Scope:** the requirement and scenario IDs covered, an ID-less item by section and first words, or `whole spec`. **Outcome** of a discussion: `done`, `cap`, `budget`, `stalemate`, `stopped` or `error` (only `done` qualifies); a waiver holds the owner's reason, an approval the approver. **Ledger:** a publishable reference, or `private`. Rules: `rules/documentation-rules.md` §6.

| Date | Kind | Scope | Author model | Reviewer model | Outcome | Ledger |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| 2026-12-07 | discussion | whole spec | claude-opus-5-5 | codex gpt-6-sol (medium) | done | private |
| 2026-12-07 | approval | whole spec | — | — | approved by owner | — |
