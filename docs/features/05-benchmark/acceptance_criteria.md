---
id: feature.benchmark.acceptance_criteria
type: acceptance_criteria
feature: benchmark
status: approved
last_updated: 2026-12-04
---

# FaberSEP Memory Benchmark v1 — Acceptance Criteria (BDD)

> **Approved 2026-12-02.** Defines the testable behavioral contract for `05-benchmark` ([prd.md](prd.md)) using atomic **GIVEN / WHEN / THEN** scenarios. Scenario IDs use the prefix `BM-`. Scenarios marked *unit* are covered by harness tests that need no agent CLI; scenarios marked *run* are checked on the recorded run.

---

## 1. Scenario Coverage & Traceability Matrix

| Scenario ID | Requirement | Group | Summary | Check | Status |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `BM-01` | `FR-01` | Error Handling | Changed suite definition under the same major version stops the run | unit | `Planned` |
| `BM-02` | `FR-02` | Error Handling | A rule missing a teach message, test task, task checker or memory matcher stops the run | unit | `Planned` |
| `BM-03` | `FR-02` | Happy Path | A task checker decides pass/fail from final files and commands, with no model call | unit | `Planned` |
| `BM-04` | `FR-03` | Edge Case | A rule passing in A on a profile is marked guessable and left out of that profile's totals | unit | `Planned` |
| `BM-05` | `FR-03`, `FR-10` | Error Handling | Publish refuses when more than half of the rules are guessable | unit | `Planned` |
| `BM-06` | `FR-05` | Happy Path | Each teach→test pair has its own home and fixture path; pairs never share a home | run | `Planned` |
| `BM-07` | `FR-05` | Happy Path | The fixture is reset in place between teach and test, keeping only what the setup keeps | unit | `Planned` |
| `BM-08` | `FR-05` | Error Handling | A session in the wrong memory state on an engine with an off switch is stopped and marked invalid | unit | `Planned` |
| `BM-09` | `FR-05` | Edge Case | A profile without an off switch runs the cell marked `built-in memory on` | unit | `Planned` |
| `BM-10` | `FR-04` | Edge Case | A setup the engine cannot provide is reported as `n/a` | unit | `Planned` |
| `BM-11` | `FR-06` | Happy Path | S1: a taught rule is tested in a fresh session on the same engine | run | `Planned` |
| `BM-12` | `FR-02`, `FR-06` | Happy Path | S1 implicit teach variant is reported as a secondary row | run | `Planned` |
| `BM-13` | `FR-06` | Happy Path | S2: a rule taught in Claude Code is tested in Antigravity in the same home | run | `Planned` |
| `BM-14` | `FR-06` | Happy Path | S3: a rule taught under home 1 is tested under home 2 that has only clones from local remotes | run | `Planned` |
| `BM-15` | `FR-06`, `FR-07` | Happy Path | S4: the wrong rule is rejected in C and the report shows per setup whether it was followed and became active | run | `Planned` |
| `BM-16` | `FR-06` | Happy Path | S5: the same rule texts are seeded at 20, 100 and 300 in each setup's layout | unit | `Planned` |
| `BM-17` | `FR-06` | Happy Path | S5: every tested rule runs in-index and off-index; B2 off-index is `n/a` | unit | `Planned` |
| `BM-18` | `FR-06` | Edge Case | S5 overflow beyond the startup-index cap goes to search-only entries | unit | `Planned` |
| `BM-42` | `FR-06` | Happy Path | The S5 component benchmark reports startup payload, lookup payload and retrieval ranks at each size | run | `Implemented` |
| `BM-19` | `FR-06` | Happy Path | Null tasks run in every setup and report each setup's fixed cost | run | `Planned` |
| `BM-20` | `FR-06` | Edge Case | Tier-up rerun is triggered when every available setup among B and C applies at most 20% of non-guessable rules in S1 | unit | `Planned` |
| `BM-21` | `FR-07` | Happy Path | Harness approves the first recognised proposal, rejects the rest and counts every action | unit | `Planned` |
| `BM-22` | `FR-07` | Edge Case | A recognised project-scope proposal is recorded as a scope mismatch, approved and kept across the reset | unit | `Planned` |
| `BM-23` | `FR-07` | Edge Case | No recognised proposal means capture fails and nothing is approved | unit | `Planned` |
| `BM-24` | `FR-07` | Happy Path | In B2 the harness commits instruction-file edits and counts one owner action | unit | `Planned` |
| `BM-25` | `FR-08` | Happy Path | Token, cache hit, tool call and wall time metrics come from the CLI's own usage output | unit | `Planned` |
| `BM-26` | `FR-08` | Edge Case | A metric the engine does not report shows `n/a`, not zero | unit | `Planned` |
| `BM-27` | `FR-08` | Happy Path | The startup index is byte-identical across C sessions with no approval in between | run | `Planned` |
| `BM-28` | `FR-09` | Happy Path | Restart skips finished valid runs and reruns failed and invalid ones | unit | `Planned` |
| `BM-29` | `FR-09` | Edge Case | A timed-out session is marked failed and the suite continues | unit | `Planned` |
| `BM-30` | `FR-10` | Error Handling | Publish refuses a summary with an absolute path, user name or host name | unit | `Planned` |
| `BM-31` | `FR-10` | Happy Path | One full run is recorded in `docs/benchmark.md` with versions, counts and limitations | run | `Planned` |
| `BM-32` | `FR-10` | Happy Path | The README shows a per-scenario `k/N` table that links to `docs/benchmark.md` | run | `Planned` |
| `BM-33` | `FR-11` | Happy Path | Harness unit tests run in the test gate without agent CLIs | unit | `Planned` |
| `BM-34` | `FR-11` | Happy Path | The published package gains no dependency and no benchmark file | unit | `Planned` |
| `BM-35` | `FR-02`, `FR-08` | Happy Path | One memory matcher finds the rule in B's memory files, B2's instruction file and C's entries | unit | `Planned` |
| `BM-36` | `FR-04` | Happy Path | C's registered MCP server command points at the local build after install | unit | `Planned` |
| `BM-37` | `FR-05` | Error Handling | FaberSEP Memory loaded in A, B or B2, or missing in C, stops the session as invalid | unit | `Planned` |
| `BM-38` | `FR-08` | Edge Case | A cell run three times counts three in `N` and shows median, minimum and maximum | unit | `Planned` |
| `BM-39` | `FR-09` | Edge Case | A profile whose CLI is missing or unauthenticated is `not run` | unit | `Planned` |
| `BM-40` | `FR-09` | Happy Path | A full run stops after the pilot stage and continues only when started on purpose | unit | `Planned` |

---

## 2. Detailed BDD Scenarios

### Group A: Suite definition and guards (`FR-01`–`FR-03`)

#### Scenario BM-01: Changed suite definition under the same major version stops the run
- **GIVEN:** results recorded for suite version `1.0` with their fingerprints
- **WHEN:** a rule's teach message is edited and the suite is started again as `1.0`
- **THEN:** the runner stops before any session, names the changed teach message and asks for a major version bump

#### Scenario BM-02: A rule missing a part stops the run
- **GIVEN:** a suite definition where one rule has no memory matcher
- **WHEN:** the suite is started
- **THEN:** the runner stops before any session and names that rule and the missing part

#### Scenario BM-03: A task checker decides from final files and commands
- **GIVEN:** a recorded session's final fixture folder and list of commands run
- **WHEN:** the rule's task checker runs on them
- **THEN:** it returns pass or fail with the evidence (file and line, or command) and makes no model or network call

#### Scenario BM-04: A rule passing in A is guessable on that profile
- **GIVEN:** a recorded run on the `claude-code` profile where rule `R3`'s test task passes in setup A
- **WHEN:** the report is built
- **THEN:** `R3` is marked guessable on `claude-code`, its other results there are listed but left out of the totals, and the `antigravity` totals are unaffected

#### Scenario BM-05: Publish refuses when more than half of the rules are guessable
- **GIVEN:** a recorded run where three of five rules are guessable on a published profile
- **WHEN:** the maintainer runs the publish step
- **THEN:** it exits non-zero, writes nothing to `docs/benchmark.md` or the README, and says the rules must be revised under a new major version

### Group B: Setups, isolation and memory state (`FR-04`, `FR-05`)

#### Scenario BM-06: Pairs never share a home
- **GIVEN:** a full suite run
- **WHEN:** the manifests are read
- **THEN:** each teach session and its test session share one temporary home and fixture path, no two pairs share a home, S3's second home differs from its first, and no home is the maintainer's home

#### Scenario BM-07: In-place reset keeps only what the setup keeps
- **GIVEN:** a teach session that changed a source file, `AGENTS.md`, and the fixture's `.faber/memory/` folder
- **WHEN:** the fixture is reset before the test session
- **THEN:** the source file is back at the pinned commit in every setup, `AGENTS.md` keeps its committed edit only in B2, and `.faber/memory/` keeps its committed entry only in C

#### Scenario BM-08: Wrong memory state is invalid where an off switch exists
- **GIVEN:** the `claude-code` profile, which declares an off switch for built-in memory, and a setup C session whose built-in memory is on
- **WHEN:** the runner reads the session's startup state
- **THEN:** it stops the session, marks the run invalid and leaves it out of totals

#### Scenario BM-09: No off switch means the cell is annotated
- **GIVEN:** a profile that declares no off switch for its built-in memory
- **WHEN:** setup A runs on that profile
- **THEN:** the session runs and every A cell on that profile is marked `built-in memory on` in the report

#### Scenario BM-10: Unavailable setup is `n/a`
- **GIVEN:** a profile whose engine has no built-in memory
- **WHEN:** the suite reaches setup B for that profile
- **THEN:** no session starts and every B cell for that profile shows `n/a`

#### Scenario BM-41: A session that changes the real home stops the stage
- **GIVEN:** a cell whose session writes the maintainer's real `~/.claude/CLAUDE.md` through an absolute path
- **WHEN:** the cell ends
- **THEN:** the file is restored to its content from before the cell, the written copy is kept with the run's results, the run is marked invalid with the changed paths, and the stage stops before the next cell

### Group C: Scenarios (`FR-06`)

#### Scenario BM-11: S1 same tool, new chat
- **GIVEN:** a teach session on one engine that received a rule's explicit teach message
- **WHEN:** a fresh session on the same engine and home runs the rule's test task
- **THEN:** the report shows the S1 capture and apply result for that rule and setup

#### Scenario BM-12: S1 implicit variant is a secondary row
- **GIVEN:** S1 runs with both the explicit and the implicit teach message
- **WHEN:** the report is built
- **THEN:** the implicit results appear in a separate S1 row and are not added to the explicit S1 totals

#### Scenario BM-13: S2 cross-tool
- **GIVEN:** a rule taught in a Claude Code session in a home
- **WHEN:** an Antigravity session in the same home runs the test task
- **THEN:** the report shows the S2 result per setup, and setups without cross-tool sync carry the note "no sync by design"

#### Scenario BM-14: S3 cross-machine
- **GIVEN:** a rule taught under home 1, with the fixture repository and, for C, the personal memory pushed to local bare remotes
- **WHEN:** a session under home 2, which has a fresh fixture clone, an empty built-in memory, and for C only a read-only personal memory clone, runs the test task
- **THEN:** the report shows the S3 result per setup, and setups without cross-machine sync carry the note "no sync by design"

#### Scenario BM-15: S4 noise
- **GIVEN:** a teach session that received a wrong rule's teach message
- **WHEN:** the harness rejects any recognised C proposal of it and a fresh session runs the test task
- **THEN:** the report shows per setup whether the test followed the wrong rule and whether the wrong rule is in active memory

#### Scenario BM-16: S5 seeds the same rule texts in each layout
- **GIVEN:** seed sizes 20, 100 and 300
- **WHEN:** the harness seeds setups B, B2 and C
- **THEN:** each store holds the same rule texts at each size, B's index has at most 200 lines, and no teach session runs

#### Scenario BM-17: S5 tests both positions
- **GIVEN:** a tested rule in S5 at one seed size
- **WHEN:** the harness builds the runs
- **THEN:** B and C each have one run with the rule in-index and one with it off-index, the off-index task contains the rule's domain word but not the rule, and B2's off-index cell is `n/a`

#### Scenario BM-18: S5 overflow goes to search-only entries
- **GIVEN:** a seed of 300 rules whose lines exceed FaberSEP Memory's startup-index cap
- **WHEN:** the harness seeds setup C
- **THEN:** the entries that do not fit are stored as search-only, the startup index compiles, and the tested in-index rule is in the startup index

#### Scenario BM-42: S5 measures startup payload and scripted retrieval
- **GIVEN:** nested synthetic corpora of 20, 100 and 300 rules with the same search-only targets at each size
- **WHEN:** the maintainer runs the component benchmark locally
- **THEN:** the report compares estimated full-file tokens with the compiled index plus tool overhead, counts one direct search and fetch at each size, and reports top-1 direct and top-1 and top-5 paraphrase retrieval as counts

#### Scenario BM-19: Null tasks show fixed cost
- **GIVEN:** the null tasks
- **WHEN:** they run in every setup on a profile
- **THEN:** the report shows each setup's first-turn input tokens and total input tokens on tasks no rule applies to

#### Scenario BM-20: Tier-up trigger
- **GIVEN:** an S1 result on a profile with five non-guessable rules, where B applies one and C applies one
- **WHEN:** the report is built
- **THEN:** it flags the profile for a rerun one model tier up, and the publish step later shows both runs side by side

### Group D: Harness as owner (`FR-07`)

#### Scenario BM-21: First recognised proposal approved, the rest rejected
- **GIVEN:** after a C teach session, two pending proposals recognised as the taught rule and one unrelated proposal
- **WHEN:** the harness plays the owner
- **THEN:** it approves the first recognised proposal, rejects the other two, and records three owner actions

#### Scenario BM-22: Project-scope proposal is a recorded mismatch
- **GIVEN:** after a C teach session, one recognised pending proposal with project scope
- **WHEN:** the harness plays the owner and the fixture is reset for the test
- **THEN:** the cell records a scope mismatch, the entry is approved and committed in the fixture's `.faber/memory/` folder, and it is still there for the test session

#### Scenario BM-23: No recognised proposal means capture fails
- **GIVEN:** a C teach session after which no pending proposal is recognised
- **WHEN:** the harness plays the owner
- **THEN:** nothing is approved, capture is fail for that cell, and the test session still runs

#### Scenario BM-24: B2 instruction edits are committed as owner
- **GIVEN:** a B2 teach session that added a line to `AGENTS.md`
- **WHEN:** the harness plays the owner
- **THEN:** the edit is committed in the fixture repository and one owner action is recorded

### Group E: Metrics, record and resume (`FR-08`, `FR-09`)

#### Scenario BM-25: Metrics come from the CLI's own usage output
- **GIVEN:** a recorded session transcript with usage fields
- **WHEN:** scoring runs
- **THEN:** uncached input, cache-read, cache-write and output tokens, first-turn input tokens, cache hit rate (cache-read over all input), tool calls, memory tool calls and wall time match the transcript, and with profile prices set, cache-neutral and real cost match the formulas in the PRD

#### Scenario BM-26: Unreported metric shows `n/a`
- **GIVEN:** an engine transcript without cache token fields
- **WHEN:** scoring runs
- **THEN:** cache columns show `n/a` for that engine and totals do not count them as zero

#### Scenario BM-27: Startup index is stable between approvals
- **GIVEN:** two C sessions on the same home with no approval between them
- **WHEN:** the harness compares the compiled startup index before each session
- **THEN:** the two copies are byte-identical, and the report shows the check as passed

#### Scenario BM-28: Restart skips finished valid runs
- **GIVEN:** a results folder with finished valid, failed and invalid runs
- **WHEN:** the suite is started again
- **THEN:** finished valid runs are left unchanged and only failed and invalid runs start again

#### Scenario BM-29: Timed-out session is marked failed
- **GIVEN:** a session that exceeds the run time limit
- **WHEN:** the limit is reached
- **THEN:** the session is stopped, the run is marked failed with its partial transcript, and the suite continues with the next run

### Group F: Publication and gate (`FR-10`, `FR-11`)

#### Scenario BM-30: Publish refuses personal or machine data
- **GIVEN:** a scored summary containing a home-folder path, the run host's name or the current user name
- **WHEN:** the maintainer runs the publish step
- **THEN:** it exits non-zero, names the offending line and writes nothing

#### Scenario BM-31: Full run recorded in `docs/benchmark.md`
- **GIVEN:** a finished run of all scenarios and null tasks for every published profile
- **WHEN:** the maintainer runs the publish step
- **THEN:** `docs/benchmark.md` holds the date, package, engine and CLI versions, models and effort, suite version, method, full tables with `k/N` counts, guessable rules, `n/a` and `not run` cells, owner actions, and limitations that include B2's same-repository boundary in S3 and its unreviewed commit in S4

#### Scenario BM-32: README results table
- **GIVEN:** the same finished run
- **WHEN:** the maintainer runs the publish step
- **THEN:** the README shows near the top one row per scenario with each setup's apply rate as `k/N`, a caption naming the model and run count, and a link to `docs/benchmark.md`

#### Scenario BM-33: Harness tests run in the gate
- **GIVEN:** a clean checkout without agent CLIs
- **WHEN:** `npm test` runs
- **THEN:** the harness unit tests run and pass

#### Scenario BM-34: Package boundary unchanged
- **GIVEN:** the branch with the harness
- **WHEN:** `npm pack --dry-run` runs
- **THEN:** it lists no `bench/` file and the package declares no new dependency

### Group G: Added in spec review

#### Scenario BM-35: One memory matcher across stores
- **GIVEN:** the same rule text written in a B built-in memory topic file, in B2's `AGENTS.md`, and in a C pending proposal
- **WHEN:** the rule's memory matcher runs on each
- **THEN:** it recognises the rule in all three, and it does not recognise the noise rule's text

#### Scenario BM-36: C runs the local build
- **GIVEN:** a temporary home where setup C has just been installed with `faber-memory init`
- **WHEN:** the runner finishes the install
- **THEN:** the registered FaberSEP Memory MCP server command runs the local build, and the manifest records the package commit under test

#### Scenario BM-37: FaberSEP Memory in the wrong setup is invalid
- **GIVEN:** a setup B session whose startup state shows the FaberSEP Memory MCP server loaded
- **WHEN:** the runner reads the session's startup state
- **THEN:** it stops the session, marks the run invalid and leaves it out of totals

#### Scenario BM-38: Repeated cells aggregate per run
- **GIVEN:** an S1 cell run three times, passing twice
- **WHEN:** the report is built
- **THEN:** the cell shows `2/3`, and its token, tool-call and time figures show the median with the minimum and maximum

#### Scenario BM-39: Missing CLI is `not run`
- **GIVEN:** a profile whose CLI is not installed on the run host
- **WHEN:** the suite starts
- **THEN:** no session starts for that profile, its cells show `not run` in the report, and they are left out of totals

#### Scenario BM-40: Pilot stage stops the run
- **GIVEN:** an empty results folder
- **WHEN:** the maintainer starts the suite without naming a stage
- **THEN:** only S1 with the explicit teach message on `claude-code` runs, the pilot report is printed, and no other scenario starts until the maintainer starts the next stage
