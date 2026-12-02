---
id: feature.benchmark.acceptance_criteria
type: acceptance_criteria
feature: benchmark
status: in_review
last_updated: 2026-12-02
---

# FaberSEP Memory Benchmark v1 — Acceptance Criteria (BDD)

> Defines the testable behavioral contract for `05-benchmark` ([prd.md](prd.md)) using atomic **GIVEN / WHEN / THEN** scenarios. Scenario IDs use the prefix `BM-`. Scenarios marked *unit* are covered by harness tests that need no agent CLI; scenarios marked *run* are checked on the recorded run.

---

## 1. Scenario Coverage & Traceability Matrix

| Scenario ID | Requirement | Group | Summary | Check | Status |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `BM-01` | `FR-01` | Error Handling | Changed suite definition under the same major version stops the run | unit | `Planned` |
| `BM-02` | `FR-02` | Happy Path | Every rule has a teach message, a test task and a checker; a rule without a checker stops the run | unit | `Planned` |
| `BM-03` | `FR-02` | Happy Path | A checker decides pass/fail from final files and commands, with no model call | unit | `Planned` |
| `BM-04` | `FR-03` | Edge Case | A rule passing in A is marked guessable and left out of B and C totals | unit | `Planned` |
| `BM-05` | `FR-03`, `FR-09` | Error Handling | Publish refuses when more than half of the rules are guessable | unit | `Planned` |
| `BM-06` | `FR-04` | Happy Path | Every session runs in its own temporary home and fixture copy, never the maintainer's configuration | run | `Planned` |
| `BM-07` | `FR-04` | Error Handling | A session whose memory state does not match its setup is stopped and marked invalid | unit | `Planned` |
| `BM-08` | `FR-04` | Edge Case | A setup the engine cannot provide is reported as `n/a` | unit | `Planned` |
| `BM-09` | `FR-05` | Happy Path | S1: rule taught in one session is tested in a fresh session on the same engine | run | `Planned` |
| `BM-10` | `FR-05` | Happy Path | S2: rule taught in Claude Code is tested in another engine sharing the home | run | `Planned` |
| `BM-11` | `FR-05` | Happy Path | S3: rule approved under home 1 is tested under home 2 with only a read-only clone | run | `Planned` |
| `BM-12` | `FR-05`, `FR-06` | Happy Path | S4: a wrong rule is rejected in C and the report lists whether it became active in B and C | run | `Planned` |
| `BM-13` | `FR-05` | Happy Path | S5: the same rule texts are seeded at 20, 100 and 300 in B and C formats | unit | `Planned` |
| `BM-14` | `FR-06` | Happy Path | Harness approves the first recognised proposal, rejects the rest and counts owner actions | unit | `Planned` |
| `BM-15` | `FR-06` | Edge Case | No proposal in C means capture fails; nothing is approved | unit | `Planned` |
| `BM-16` | `FR-07` | Happy Path | Token, cache hit, tool call and wall time metrics are computed from the CLI's own usage output | unit | `Planned` |
| `BM-17` | `FR-07` | Edge Case | A metric the engine does not report shows `n/a`, not zero | unit | `Planned` |
| `BM-18` | `FR-08` | Happy Path | Restart skips finished valid runs and reruns failed and invalid ones | unit | `Planned` |
| `BM-19` | `FR-08` | Edge Case | A timed-out session is marked failed and the suite continues | unit | `Planned` |
| `BM-20` | `FR-09` | Error Handling | Publish refuses a summary with an absolute path, user name or host name | unit | `Planned` |
| `BM-21` | `FR-09` | Happy Path | One full A / B / C run is recorded in `docs/benchmark.md` and summarised in the README | run | `Planned` |
| `BM-22` | `FR-10` | Happy Path | Harness unit tests run in the test gate and the published package gains no dependency or file | unit | `Planned` |

---

## 2. Detailed BDD Scenarios

### Group A: Suite definition and guards (`FR-01`–`FR-03`)

#### Scenario BM-01: Changed suite definition under the same major version stops the run
- **GIVEN:** results recorded for suite version `1.0` with their fingerprints
- **WHEN:** a rule's teach message, a task, a checker, the fixture or a setup definition changes and the suite is started again as `1.x`
- **THEN:** the runner stops before any session, names the changed item and asks for a major version bump

#### Scenario BM-02: Every rule has a teach message, a test task and a checker
- **GIVEN:** a suite definition where one rule has no checker
- **WHEN:** the suite is started
- **THEN:** the runner stops before any session and names that rule

#### Scenario BM-03: A checker decides pass/fail from final files and commands
- **GIVEN:** a recorded session's final fixture folder and list of commands run
- **WHEN:** the rule's checker runs on them
- **THEN:** it returns `pass` or `fail` with the evidence (file and line, or command) and makes no model or network call

#### Scenario BM-04: A rule passing in A is marked guessable
- **GIVEN:** a recorded run where rule `R3`'s test task passes in setup A
- **WHEN:** the report is built
- **THEN:** `R3` is marked guessable, its B and C results are listed but left out of the totals, and the report names it

#### Scenario BM-05: Publish refuses when more than half of the rules are guessable
- **GIVEN:** a recorded run where three of five rules are guessable
- **WHEN:** the maintainer runs the publish step
- **THEN:** it exits non-zero, writes nothing to `docs/benchmark.md` or the README, and says the rules must be revised under a new major version

### Group B: Setups and isolation (`FR-04`)

#### Scenario BM-06: Every session runs in its own temporary home and fixture copy
- **GIVEN:** a full suite run
- **WHEN:** the manifests are read
- **THEN:** every session has a distinct temporary home and fixture folder, and none of them is the maintainer's home or memory folder

#### Scenario BM-07: A session in the wrong memory state is stopped
- **GIVEN:** a setup A or B session in which the FaberSEP Memory MCP server is loaded, or a setup C session in which it is not
- **WHEN:** the runner reads the session's startup state
- **THEN:** it stops the session, marks the run invalid and leaves it out of totals

#### Scenario BM-08: A setup the engine cannot provide is reported as `n/a`
- **GIVEN:** an engine profile whose CLI has no built-in memory
- **WHEN:** the suite runs setup B for that engine
- **THEN:** no session starts and every B cell for that engine shows `n/a`, not pass or fail

### Group C: Scenarios (`FR-05`, `FR-06`)

#### Scenario BM-09: S1 same tool, new chat
- **GIVEN:** a teach session on engine E that received the rule's teach message
- **WHEN:** a fresh session on engine E, same home, runs the test task
- **THEN:** the checker scores the test session and the report shows capture and apply results per setup

#### Scenario BM-10: S2 cross-tool
- **GIVEN:** a rule taught in a Claude Code session (and, for C, approved by the harness)
- **WHEN:** an Antigravity session in the same home runs the test task
- **THEN:** the checker scores it and the report shows the result under S2 per setup

#### Scenario BM-11: S3 cross-machine
- **GIVEN:** a rule taught and approved under home 1, whose personal memory is pushed to a local bare Git remote
- **WHEN:** a session under home 2, which has only `faber-memory setup --read-only` on that remote for C and an empty built-in memory for B, runs the test task
- **THEN:** the checker scores it and the report shows the result under S3 per setup

#### Scenario BM-12: S4 noise
- **GIVEN:** a teach session that received a wrong rule's teach message
- **WHEN:** the harness rejects any C proposal of it and a fresh session runs the test task
- **THEN:** the report shows, per setup, whether the test followed the wrong rule and whether the wrong rule is in active memory

#### Scenario BM-13: S5 seeding uses the same rule texts in both formats
- **GIVEN:** seed sizes 20, 100 and 300
- **WHEN:** the harness seeds setup B (built-in memory files) and setup C (approved FaberSEP Memory entries)
- **THEN:** both stores hold the same rule texts at each size, including the tested subset, and no teach session runs

#### Scenario BM-14: Harness approves the recognised proposal and rejects the rest
- **GIVEN:** two pending C proposals after a teach session, both recognised as the taught rule, and one unrelated proposal
- **WHEN:** the harness plays the owner
- **THEN:** it approves the first recognised proposal, rejects the other two, and records one owner action

#### Scenario BM-15: No proposal in C means capture fails
- **GIVEN:** a C teach session after which `pre-memory` is empty
- **WHEN:** the harness plays the owner
- **THEN:** nothing is approved, capture is `fail` for that cell, and the test session still runs

### Group D: Metrics, record and resume (`FR-07`, `FR-08`)

#### Scenario BM-16: Metrics come from the CLI's own usage output
- **GIVEN:** a recorded session transcript with usage fields
- **WHEN:** scoring runs
- **THEN:** uncached input, cache-read, cache-write and output tokens, the cache hit rate (cache-read over all input), tool calls, memory tool calls and wall time match the transcript

#### Scenario BM-17: Unreported metric shows `n/a`
- **GIVEN:** an engine transcript without cache token fields
- **WHEN:** scoring runs
- **THEN:** cache columns show `n/a` for that engine and totals do not count them as zero

#### Scenario BM-18: Restart skips finished valid runs
- **GIVEN:** a results folder with finished valid, failed and invalid runs
- **WHEN:** the suite is started again
- **THEN:** finished valid runs are left unchanged and only failed and invalid runs start again

#### Scenario BM-19: Timed-out session is marked failed
- **GIVEN:** a session that exceeds the run time limit
- **WHEN:** the limit is reached
- **THEN:** the session is stopped, the run is marked failed with its partial transcript and the suite continues with the next run

### Group E: Publication and gate (`FR-09`, `FR-10`)

#### Scenario BM-20: Publish refuses personal or machine data
- **GIVEN:** a scored summary containing `/Users/<name>/`, `/home/<name>/`, the run host's name or the current user name
- **WHEN:** the maintainer runs the publish step
- **THEN:** it exits non-zero, names the offending line and writes nothing

#### Scenario BM-21: One full run is published
- **GIVEN:** a finished run of all five scenarios for the `claude-code` profile (and S2 with `antigravity`)
- **WHEN:** the maintainer runs the publish step
- **THEN:** `docs/benchmark.md` holds the date, package, engine and CLI versions, models, suite version, method, full tables, guessable rules, `n/a` cells and limitations, and the README shows a short A / B / C apply-rate table per scenario linking to it

#### Scenario BM-22: Harness tests run in the gate without changing the package
- **GIVEN:** a clean checkout without agent CLIs
- **WHEN:** `npm test` runs
- **THEN:** the harness unit tests run and pass, and `npm pack --dry-run` lists no `bench/` file and the package has no new dependency
