---
id: feature.14-fewer-round-trips.acceptance_criteria
type: acceptance_criteria
feature: 14-fewer-round-trips
status: in_review
last_updated: 2026-12-08
---

# Fewer Round-Trips per Task — Acceptance Criteria (BDD)

> **Purpose:** Defines the testable behavioral contract for Fewer Round-Trips per Task using atomic **GIVEN / WHEN / THEN** scenarios. Discussions and approvals of these scenarios are recorded in the PRD's **Review & Approval Record** ([prd.md](prd.md)), not here.

---

## 1. Scenario Coverage & Traceability Matrix

| Scenario ID | Requirement | Group | Summary | Status |
| :--- | :--- | :--- | :--- | :--- |
| `FRT-01` | `FR-01` | Happy Path | No project-index instruction when no folder has enabled spaces | `Verified` |
| `FRT-02` | `FR-01` | Happy Path | Instruction names the folders that have enabled spaces | `Verified` |
| `FRT-03` | `FR-01` | Edge Case | More than 20 folders fall back to the general form | `Verified` |
| `FRT-04` | `FR-01` | Edge Case | Disabling the last enabled space removes the instruction | `Verified` |
| `FRT-05` | `FR-01` | Edge Case | A deleted folder drops out of the list | `Verified` |
| `FRT-06` | `FR-01` | Happy Path | Fetching the project index still works without the instruction | `Verified` |
| `FRT-07` | `FR-01` | Regression | Claude Code files are unchanged | `Verified` |
| `FRT-33` | `FR-01` | Regression | Antigravity files are unchanged | `Verified` |
| `FRT-36` | `FR-01` | Happy Path | MCP server start in a project adds its folder to the Codex instruction | `Verified` |
| `FRT-08` | `FR-02` | Happy Path | Each query's top short match carries its body | `Verified` |
| `FRT-09` | `FR-02` | Happy Path | A near-tie second match carries its body | `Verified` |
| `FRT-10` | `FR-02` | Edge Case | A long body is not inlined | `Verified` |
| `FRT-11` | `FR-02` | Edge Case | A shared top match carries its body once | `Verified` |
| `FRT-12` | `FR-02` | Edge Case | Pending proposals never carry a body | `Verified` |
| `FRT-13` | `FR-02` | Edge Case | Empty-query listing carries no bodies | `Verified` |
| `FRT-14` | `FR-02` | Happy Path | Tool description says top matches carry short bodies | `Verified` |
| `FRT-15` | `FR-03` | Happy Path | Multi-query default page is 5 per query | `Verified` |
| `FRT-16` | `FR-03` | Edge Case | Paging signals still announce further matches | `Verified` |
| `FRT-17` | `FR-03` | Edge Case | An explicit limit is still honored | `Verified` |
| `FRT-18` | `FR-03` | Regression | Single-query mode keeps its default page of 8 | `Verified` |
| `FRT-19` | `FR-04` | Happy Path | Opened category ends with the search note | `Verified` |
| `FRT-20` | `FR-04` | Edge Case | Two opened categories carry the note once | `Verified` |
| `FRT-21` | `FR-05` | Happy Path | Request count is recorded per task session | `Verified` |
| `FRT-38` | `FR-05` | Edge Case | Request count is n/a without per-request records | `Verified` |
| `FRT-39` | `FR-05` | Error Handling | A budget without request records is unverified, never met | `Verified` |
| `FRT-22` | `FR-05` | Happy Path | Codex per-request usage is recorded | `Verified` |
| `FRT-23` | `FR-05` | Error Handling | Unreadable Codex log gives n/a, session stays valid | `Verified` |
| `FRT-24` | `FR-05` | Happy Path | Repeated cells report median and range | `Verified` |
| `FRT-32` | `FR-05` | Happy Path | One session per cell by default | `Verified` |
| `FRT-25` | `FR-05` | Happy Path | A C cell brings its same-size B2 cell into the run | `Verified` |
| `FRT-26` | `FR-05` | Happy Path | Weighted token index with 0.1 weight, B2 as 1.0x | `Verified` |
| `FRT-34` | `FR-05` | Happy Path | Second weighted token index with 0.2 weight | `Verified` |
| `FRT-35` | `FR-05` | Happy Path | Relative wall time with B2 as 1.0x | `Verified` |
| `FRT-37` | `FR-05` | Error Handling | A cell missing its request budget twice is recorded as failing it | `Verified` |
| `FRT-27` | `FR-06` | Happy Path | Antigravity scale cells run with the same checks | `Verified` |
| `FRT-28` | `FR-06` | Error Handling | Missing Antigravity marks its cells unavailable | `Verified` |
| `FRT-29` | `FR-06` | Edge Case | Unreported Antigravity usage is n/a | `Verified` |
| `FRT-40` | `FR-07` | Happy Path | Claude scale cells run with the same checks, B in Claude's own memory | `Verified` |
| `FRT-41` | `FR-07` | Error Handling | Missing Claude Code or sign-in marks its cells unavailable | `Verified` |
| `FRT-42` | `FR-07` | Happy Path | The wire check sees what each setup puts before the model | `Verified` |
| `FRT-43` | `FR-07` | Edge Case | Claude usage counts cache writes as uncached input | `Verified` |
| `FRT-44` | `FR-07` | Edge Case | The late variant puts the targets outside the seen index | `Verified` |
| `FRT-30` | `FR-01`, `FR-02` | Live evidence | 20-rule C cell answers in one request | `Pending` |
| `FRT-31` | `FR-02`, `FR-03` | Live evidence | 100- and 300-rule C cells answer in at most two requests | `Pending` |

`FRT-30` and `FRT-31` are measured acceptance targets verified by a live benchmark run (one rerun on a miss, `FRT-37`) recorded in the benchmark results, not by `npm test`; `npm test` covers every other scenario with deterministic fixtures and a fake model client.

---

## 2. BDD Authoring Rules

1. **Behavior Over Implementation:** Describe observable user, CLI, API, or agent outcomes — never internal variable names, private functions, or class internals.
2. **Atomic Scenarios:** Each scenario verifies **one** concrete outcome.
3. **Observable Assertions:** Assertions name concrete results.

---

## 3. Detailed BDD Scenarios

### Group A: Codex project-index instruction (FR-01)

#### Scenario FRT-01: No instruction when no folder has enabled spaces
- **GIVEN:** Codex is connected and no remembered project folder has an enabled space
- **WHEN:** the user runs `faber-memory compile`
- **THEN:** the managed block in the global Codex instruction file contains no instruction to fetch `index:project`

#### Scenario FRT-02: Instruction names the folders with enabled spaces
- **GIVEN:** Codex is connected and two remembered project folders each have an enabled space
- **WHEN:** the user runs `faber-memory compile`
- **THEN:** the managed block tells the agent to fetch `index:project` once only when its working folder is one of those two folders or inside one of them, and names both folders

#### Scenario FRT-03: More than 20 folders fall back to the general form
- **GIVEN:** 21 remembered project folders have enabled spaces
- **WHEN:** the user runs `faber-memory compile`
- **THEN:** the managed block tells the agent to fetch `index:project` once when the session is inside a Git repository, and names no folder

#### Scenario FRT-04: Disabling the last enabled space removes the instruction
- **GIVEN:** exactly one remembered project folder has exactly one enabled space and the Codex block names it
- **WHEN:** the user disables that space for that project
- **THEN:** the managed block in the global Codex instruction file no longer contains an instruction to fetch `index:project`

#### Scenario FRT-05: A deleted folder drops out of the list
- **GIVEN:** the Codex block names two folders and one of them has been deleted
- **WHEN:** the user runs `faber-memory compile`
- **THEN:** the managed block names only the folder that still exists

#### Scenario FRT-06: Fetching the project index still works without the instruction
- **GIVEN:** the Codex block carries no project-index instruction
- **WHEN:** an agent calls `memory_get` with the identifier `index:project`
- **THEN:** the call succeeds and returns the project index, or an empty body with a note when no project space is enabled

#### Scenario FRT-07: Claude Code files are unchanged
- **GIVEN:** a store and a project folder with an enabled space, and the Claude Code global block and per-project file written for them by the previous release
- **WHEN:** the user runs `faber-memory compile` with this release
- **THEN:** the Claude Code global block and per-project file are byte-for-byte the same as the previous release's

#### Scenario FRT-33: Antigravity files are unchanged
- **GIVEN:** a store and a project folder with an enabled space, and the Antigravity global block and per-project rule file written for them by the previous release
- **WHEN:** the user runs `faber-memory compile` with this release
- **THEN:** the Antigravity global block and per-project rule file are byte-for-byte the same as the previous release's

#### Scenario FRT-36: MCP server start in a project adds its folder
- **GIVEN:** Codex is connected and a freshly cloned project folder, not yet remembered, belongs to a project with an enabled space
- **WHEN:** the MCP server starts inside that folder
- **THEN:** the managed block in the global Codex instruction file names that folder in its project-index instruction

### Group B: Short bodies in multi-query search (FR-02)

#### Scenario FRT-08: Each query's top short match carries its body
- **GIVEN:** an active store where the top match for each of two queries has a body of at most 250 estimated tokens
- **WHEN:** an agent calls `memory_search` with those two queries
- **THEN:** both top matches appear with their full body in the response

#### Scenario FRT-09: A near-tie second match carries its body
- **GIVEN:** a query whose second active match scores at least 90% of the first and has a short body
- **WHEN:** an agent calls `memory_search` with that query among others in `queries`
- **THEN:** the second match also appears with its body, and the third match does not

#### Scenario FRT-10: A long body is not inlined
- **GIVEN:** a query whose top match has a body longer than 250 estimated tokens
- **WHEN:** an agent calls `memory_search` with that query in `queries`
- **THEN:** the top match appears with its summary and without its body

#### Scenario FRT-11: A shared top match carries its body once
- **GIVEN:** one entry is the top match for two different queries
- **WHEN:** an agent calls `memory_search` with both queries
- **THEN:** the response contains that entry's body exactly once

#### Scenario FRT-12: Pending proposals never carry a body
- **GIVEN:** a pending proposal ranks first for a query and pending results are included
- **WHEN:** an agent calls `memory_search` with that query in `queries`
- **THEN:** the pending proposal carries no body, and the first active match below it carries its body when it is short

#### Scenario FRT-13: Empty-query listing carries no bodies
- **GIVEN:** an active store with short bodies
- **WHEN:** an agent calls `memory_search` with an empty query
- **THEN:** no listed entry carries a body

#### Scenario FRT-14: Tool description says top matches carry short bodies
- **GIVEN:** the MCP server is running
- **WHEN:** a client lists the tools
- **THEN:** the `memory_search` description says that the top matches of each query carry short bodies and that `memory_get` is needed only for bodies that are missing

### Group C: Multi-query page size (FR-03)

#### Scenario FRT-15: Multi-query default page is 5 per query
- **GIVEN:** an active store where a query has 12 matches
- **WHEN:** an agent calls `memory_search` with that query in `queries` and no `limit`
- **THEN:** the query group lists 5 matches

#### Scenario FRT-16: Paging signals still announce further matches
- **GIVEN:** the same 12-match query
- **WHEN:** an agent calls `memory_search` with that query in `queries` and no `limit`
- **THEN:** the group reports 12 total matches, says more results exist, and gives 5 as the next offset

#### Scenario FRT-17: An explicit limit is still honored
- **GIVEN:** the same 12-match query
- **WHEN:** an agent calls `memory_search` with that query in `queries` and a limit of 10
- **THEN:** the query group lists 10 matches

#### Scenario FRT-18: Single-query mode keeps its default page of 8
- **GIVEN:** the same 12-match query
- **WHEN:** an agent calls `memory_search` with that query as a single `query` and no `limit`
- **THEN:** the response lists 8 matches

### Group D: Category view note (FR-04)

#### Scenario FRT-19: Opened category ends with the search note
- **GIVEN:** a space with a committed summary tree
- **WHEN:** an agent opens one of its categories with `memory_get`
- **THEN:** the response ends with a line saying that rules not listed in the startup index are in no category and should be found with `memory_search` using the exact system and operation

#### Scenario FRT-20: Two opened categories carry the note once
- **GIVEN:** a space with a committed summary tree
- **WHEN:** an agent opens two categories in one `memory_get` call
- **THEN:** the response contains the search note exactly once

### Group E: Benchmark evidence (FR-05)

#### Scenario FRT-21: Request count is recorded per task session
- **GIVEN:** a scale task session whose engine log holds three per-request usage records and two tool calls
- **WHEN:** the session finishes
- **THEN:** the session record and the summary report three model requests and, separately, two tool calls

#### Scenario FRT-39: A budget without request records is unverified
- **GIVEN:** a 20-rule Codex `C` cell whose session and one rerun both lack per-request records
- **WHEN:** the summary is rendered
- **THEN:** the cell keeps its task result, its request budget is reported as `unverified`, and it is not counted as meeting the budget

#### Scenario FRT-38: Request count is n/a without per-request records
- **GIVEN:** a scale task session whose engine gives only session totals and no per-request records
- **WHEN:** the session finishes
- **THEN:** the request count is reported as `n/a`, never estimated from the tool calls

#### Scenario FRT-22: Codex per-request usage is recorded
- **GIVEN:** a Codex scale task session whose own log lists usage for each model request
- **WHEN:** the session finishes
- **THEN:** the session record lists total input, cache-read input and output tokens for each request before the temporary home is removed

#### Scenario FRT-23: Unreadable Codex log gives n/a
- **GIVEN:** a Codex scale task session whose own log is missing
- **WHEN:** the session finishes
- **THEN:** per-request usage is reported as `n/a`, the session totals are still recorded, and the session counts as valid

#### Scenario FRT-32: One session per cell by default
- **GIVEN:** a scale run with no repeat setting
- **WHEN:** the run is planned
- **THEN:** each cell has exactly one task session

#### Scenario FRT-24: Repeated cells report median and range
- **GIVEN:** a scale run set to 3 repeats per cell
- **WHEN:** a cell's three sessions finish
- **THEN:** the summary reports the median and the lowest and highest values of input tokens, requests and wall time for that cell, and three sessions are counted against the stage limit

#### Scenario FRT-25: A C cell brings its same-size B2 cell into the run
- **GIVEN:** a targeted scale run that names only the 100-rule `C` cell
- **WHEN:** the run is planned
- **THEN:** the plan also contains the 100-rule `B2` cell

#### Scenario FRT-26: Weighted token index with 0.1 weight
- **GIVEN:** a finished scale run with `B2` and `C` results for the same size and engine
- **WHEN:** the summary table is rendered
- **THEN:** it shows a weighted token index computed as uncached input plus 0.1 times cache-read input, divided by the same value for `B2`, with `B2` as 1.0x, the 0.1 weight in the column heading, and a note that the index is not a billed cost

#### Scenario FRT-34: Second weighted token index with 0.2 weight
- **GIVEN:** a finished scale run with `B2` and `C` results for the same size and engine
- **WHEN:** the summary table is rendered
- **THEN:** it shows a second weighted token index computed the same way with a 0.2 weight, with the 0.2 weight in its column heading

#### Scenario FRT-35: Relative wall time with B2 as 1.0x
- **GIVEN:** a finished scale run with `B2` and `C` results for the same size and engine
- **WHEN:** the summary table is rendered
- **THEN:** it shows each cell's wall time divided by `B2`'s wall time, with `B2` as 1.0x

#### Scenario FRT-37: A cell missing its request budget twice is recorded as failing it
- **GIVEN:** a 100-rule Codex `C` cell whose session used three model requests with no enabled project space
- **WHEN:** its one rerun also uses more than two model requests
- **THEN:** the cell is recorded as failing its request budget, with the request count and tool calls of both sessions

### Group F: Antigravity engine (FR-06)

#### Scenario FRT-27: Antigravity scale cells run with the same checks
- **GIVEN:** Antigravity is installed and signed in, and the maintainer chose to confirm a Codex result on Antigravity
- **WHEN:** the maintainer runs the 20- and 100-rule scale cells with the Antigravity engine
- **THEN:** each `A`, `B2` and `C` cell runs in an isolated home with the same task, answer check and session accounting as the Codex cells

#### Scenario FRT-28: Missing Antigravity marks its cells unavailable
- **GIVEN:** Antigravity is not installed
- **WHEN:** the maintainer starts a run with the Antigravity engine
- **THEN:** every Antigravity cell is reported `unavailable` and no session is started

#### Scenario FRT-29: Unreported Antigravity usage is n/a
- **GIVEN:** an Antigravity session whose output does not report cache-read input
- **WHEN:** the session finishes
- **THEN:** cache-read and uncached input are reported as `n/a`, never as `0`

### Group F2: Claude Code engine (FR-07)

#### Scenario FRT-40: Claude scale cells run with the same checks, B in Claude's own memory
- **GIVEN:** Claude Code is installed and signed in
- **WHEN:** the maintainer runs the scale cells with the Claude engine
- **THEN:** each planned `C` and `B` cell (and any `A` or `B2` cell named with `--only`) runs in an isolated home with the same task, answer check and session accounting as the Codex cells, `B` with every rule in Claude Code's auto memory and one index line per rule in corpus order

#### Scenario FRT-41: Missing Claude Code or sign-in marks its cells unavailable
- **GIVEN:** Claude Code is not installed, its version cannot be read, or it has no credentials file
- **WHEN:** the maintainer starts a run with the Claude engine
- **THEN:** every planned cell is reported `unavailable` and no session is started

#### Scenario FRT-42: The wire check sees what each setup puts before the model
- **GIVEN:** the planned `B` and `C` cells
- **WHEN:** the runner sends each one's first request to a loopback receiver with no upstream
- **THEN:** `B` carries its native index cut at the session limit and no rule body, FaberSEP index or memory tools, and `C` carries the FaberSEP index and memory tools and no native index; otherwise the run stops before any live session

#### Scenario FRT-43: Claude usage counts cache writes as uncached input
- **GIVEN:** a Claude session whose usage reports uncached input, cache writes and cache reads
- **WHEN:** the session finishes
- **THEN:** total input is their sum, uncached input is uncached input plus cache writes, and a field Claude Code does not report is `n/a`

#### Scenario FRT-44: The late variant puts the targets outside the seen index
- **GIVEN:** a scale store larger than the part of the native index a session sees
- **WHEN:** the maintainer runs that size's `B-late` cell
- **THEN:** the two target rules are the last lines of `MEMORY.md`, both are reported `file-only`, and the wire check stops the run if either index line reaches the model

### Group G: Live evidence

#### Scenario FRT-30: 20-rule C cell answers in one request
- **GIVEN:** the 20-rule scale store, whose rule bodies all fit the startup index, and no enabled project space
- **WHEN:** the Codex `C` cell runs
- **THEN:** the session uses one model request and applies 2/2 targets

#### Scenario FRT-31: 100- and 300-rule C cells answer in at most two requests
- **GIVEN:** the 100- and 300-rule scale stores, no enabled project space, and both target rules with bodies of at most 250 estimated tokens that are the top match of the scale task's natural queries for them
- **WHEN:** each Codex `C` cell runs
- **THEN:** the session of each cell uses at most two model requests and applies 2/2 targets
