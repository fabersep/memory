---
id: feature.benchmark-evidence.acceptance_criteria
type: acceptance_criteria
feature: benchmark-evidence
status: draft
last_updated: 2026-12-05
---

# Benchmark Evidence — Acceptance Criteria

> **Purpose.** Verify the observable behavior of the [Benchmark Evidence PRD](prd.md).

## 1. Scenario Coverage & Traceability Matrix

| Scenario | Requirement | Group | Verification | Status |
| --- | --- | --- | --- | --- |
| AC-01 | FR-01 | Baseline | Pilot and confirmation are reported separately | Planned |
| AC-02 | FR-01 | Boundary | Changed frozen inputs require a new version | Planned |
| AC-03 | FR-01 | Boundary | Reaching the approved limit stops new sessions | Planned |
| AC-04 | FR-02 | Baseline | Paired cells share task and profile inputs | Planned |
| AC-05 | FR-02 | Boundary | Native conformance failure disqualifies the affected cell | Planned |
| AC-06 | FR-02 | Baseline | Payload counters identify their scope | Planned |
| AC-07 | FR-02 | Baseline | Corpus summary reports distractor counts | Planned |
| AC-08 | FR-03 | Baseline | Multi-rule scoring requires all target rules | Planned |
| AC-09 | FR-03 | Edge | Null task with irrelevant rule application fails | Planned |
| AC-10 | FR-03 | Edge | Unobservable retrieval stage is unknown | Planned |
| AC-11 | FR-03 | Edge | B2 has no off-index result | Planned |
| AC-12 | FR-03 | Edge | Guessable tasks follow the frozen pairwise exclusion policy | Planned |
| AC-13 | FR-04 | Baseline | A cache block records three intended states | Planned |
| AC-14 | FR-04 | Edge | Unestablished cache state stays unverified | Planned |
| AC-15 | FR-04 | Baseline | Cache observations distinguish memory edit classes | Planned |
| AC-16 | FR-05 | Baseline | Cache hit ratio uses complete disjoint input counts | Planned |
| AC-17 | FR-05 | Edge | An absent usage field stays unavailable | Planned |
| AC-18 | FR-05 | Edge | Incorrect valid tasks remain in usage summaries | Planned |
| AC-19 | FR-05 | Baseline | Cost categories remain distinct | Planned |
| AC-20 | FR-05 | Edge | Break-even requires observed matched points | Planned |
| AC-21 | FR-06 | Baseline | Transfer outcome comes from the receiving artifact | Planned |
| AC-22 | FR-06 | Edge | Transfer-disabled control is reported separately | Planned |
| AC-23 | FR-06 | Edge | A rejected entry stays out of active receiving memory | Planned |
| AC-24 | FR-06 | Edge | A stale rule followed by the recipient is counted | Planned |
| AC-25 | FR-07 | Escalation | Report blocks private paths or identifiers | Planned |
| AC-26 | FR-07 | Baseline | Matched cost and correctness appear together | Planned |
| AC-27 | FR-07 | Escalation | Strong headline requires its pre-registered evidence | Planned |
| AC-28 | FR-05 | Edge | Subset input tokens are normalized | Planned |
| AC-29 | FR-05 | Edge | Unavailable input keeps the ratio unavailable | Planned |
| AC-30 | FR-01 | Boundary | A block without enough budget is deferred | Planned |
| AC-31 | FR-01 | Boundary | An unexpected overrun is recorded | Planned |
| AC-32 | FR-05 | Edge | Unverified price tier is not an exact estimate | Planned |
| AC-33 | FR-07 | Escalation | An unregistered public claim is refused | Planned |
| AC-34 | FR-05 | Baseline | Uncertainty groups repeats by task | Planned |
| AC-35 | FR-06 | Baseline | Matched replicas compare startup-index hashes | Planned |
| AC-36 | FR-05 | Edge | Infrastructure failures have separate totals | Planned |
| AC-37 | FR-07 | Baseline | Evidence names its pinned setup | Planned |
| AC-38 | FR-04 | Baseline | Cache window figures remain separate | Planned |
| AC-39 | FR-04 | Edge | An unsupported cache metric stays unavailable | Planned |
| AC-40 | FR-01 | Boundary | Previous version results are preserved | Planned |
| AC-41 | FR-01 | Boundary | The live benchmark requires the approved Codex model | Planned |
| AC-42 | FR-08 | Baseline | v2 tables hold only v2 results | Planned |
| AC-43 | FR-08 | Escalation | A changed real user file stops the stage | Planned |
| AC-44 | FR-08 | Edge | The harness proposes with a space | Planned |
| AC-45 | FR-08 | Escalation | A defect found in a run reruns its cells on the fix | Planned |
| AC-46 | FR-09 | Baseline | A rule taught in one chat is scored in the next | Planned |
| AC-47 | FR-09 | Edge | A capture miss is a failed application with its cause | Planned |
| AC-48 | FR-10 | Baseline | Flat and tree index cells share tasks and corpus | Planned |
| AC-49 | FR-10 | Edge | Tree build usage stays out of task usage | Planned |
| AC-50 | FR-10 | Edge | A corpus too large for a setup is unavailable | Planned |
| AC-51 | FR-11 | Baseline | A project space rule applies only where enabled | Planned |
| AC-52 | FR-11 | Baseline | An everywhere space rule applies in both projects | Planned |
| AC-53 | FR-12 | Escalation | A wrong suggestion stays out of active memory | Planned |
| AC-54 | FR-13 | Boundary | A failed smoke set blocks the release | Planned |
| AC-55 | FR-13 | Boundary | A patch release needs only the smoke set | Planned |

## 2. BDD Rules

Each scenario observes one outcome. Tasks and expected artifacts are synthetic and versioned. Evidence from an unsupported or invalid run remains visible with its status.

## 3. Detailed BDD Scenarios

### Execution and setup

#### AC-01 — Pilot isolation in reports
- **GIVEN** a pilot and confirmation that both exercised the same task.
- **WHEN** the maintainer creates the evidence report.
- **THEN** the confirmation result excludes the pilot run from its denominator.

#### AC-02 — Protocol drift
- **GIVEN** a frozen confirmation protocol with recorded results.
- **WHEN** a task, criterion or other frozen input changes.
- **THEN** confirmation under that protocol version stops before starting a model session.

#### AC-03 — Stop at the approved limit
- **GIVEN** an exhausted approved ceiling and cells awaiting sessions.
- **WHEN** the runner considers the next cell.
- **THEN** it records that cell as not run for the limit without starting it.

#### AC-04 — Identical paired conditions
- **GIVEN** two setups scheduled for one paired task and corpus size.
- **WHEN** the harness checks their fixture, task text, configured and observable session model, and effort.
- **THEN** the pair is eligible only when those inputs match.

#### AC-05 — Unsupported native memory
- **GIVEN** the expected native-memory layout or placement cannot be verified.
- **WHEN** the affected cell is classified.
- **THEN** it is excluded from quantitative comparison with an explicit cause.

#### AC-06 — Distinct startup quantities
- **GIVEN** index estimates, tool and instruction overhead estimates, and a provider first-turn count.
- **WHEN** the report displays startup data.
- **THEN** it labels the index scope and cap, estimated overhead and provider count separately.

#### AC-07 — Report workload density
- **GIVEN** a corpus with a known count of distractors for the target task.
- **WHEN** the benchmark records that workload.
- **THEN** the workload summary states that distractor count at its corpus size.

### Task scoring and retrieval

#### AC-08 — All required rules
- **GIVEN** a task whose artifact follows only one of two required rules.
- **WHEN** the deterministic task checker scores it.
- **THEN** it records a task failure.

#### AC-09 — Irrelevant rule on a null task
- **GIVEN** a null task with the expected functional result plus the predefined artifact marker of an unrelated synthetic memory rule.
- **WHEN** the checker scores it.
- **THEN** it records a task failure.

#### AC-10 — Unknown retrieval step
- **GIVEN** a completed task and an incomplete trace that does not establish whether a body was fetched.
- **WHEN** the report attributes retrieval.
- **THEN** that fetch stage is shown as unknown.

#### AC-11 — Full-file placement
- **GIVEN** a full-file setup and a task with a C off-index target.
- **WHEN** the matched report is rendered.
- **THEN** the full-file result is shown as a full-file comparison without an off-index cell.

#### AC-12 — Guessable task
- **GIVEN** pre-confirmation calibration labelled a task guessable and the frozen policy excludes it.
- **WHEN** paired totals are calculated.
- **THEN** that task is excluded consistently from all paired treatment totals.

### Cache and cost

#### AC-13 — Cache probe states
- **GIVEN** an eligible cache block whose protocol defines the warm window and equivalent edit.
- **WHEN** the block is run.
- **THEN** its manifest shows first request, repeat and first request after edit as separate fresh sessions with timestamps.

#### AC-14 — Insufficient cache evidence
- **GIVEN** a run intended to be cold whose prefix isolation cannot be verified.
- **WHEN** cache attribution is calculated.
- **THEN** the run is labelled unverified and omitted from verified-cache comparison.

#### AC-15 — Different edit classes
- **GIVEN** a visible index edit and a body-only edit in separate cache blocks.
- **WHEN** the after-edit results are reported.
- **THEN** each observation is labelled with its distinct edit class.

#### AC-16 — Compute ratio from total input
- **GIVEN** 20 uncached, 30 cache-write and 50 cache-read input tokens in one usage window.
- **WHEN** the benchmark reports the cache hit rate for that window.
- **THEN** it reports 50%.

#### AC-17 — Missing usage
- **GIVEN** a session with no cache-write count.
- **WHEN** it is aggregated.
- **THEN** the cache-write field is unavailable and excluded from the count of sessions reporting that metric.

#### AC-18 — Valid failure stays in usage
- **GIVEN** a valid task fails its artifact check but reports complete usage.
- **WHEN** usage for that setup is summarized.
- **THEN** that session contributes to the usage summary.

#### AC-19 — Distinguish cost categories
- **GIVEN** dated provider prices and a CLI cost estimate but no verified charge.
- **WHEN** costs are reported.
- **THEN** the provider-priced and CLI estimates are labelled separately and verified charges are unavailable.

#### AC-20 — No extrapolated crossover
- **GIVEN** matched measured cost differences that have the same sign at all observed points.
- **WHEN** the report summarizes break-even.
- **THEN** it records no observed crossover.

### Transfer and publication

#### AC-21 — Transfer is measured by application
- **GIVEN** a recorded receiving revision and a rule spread through one verified transfer channel.
- **WHEN** a fresh receiving task completes.
- **THEN** the transfer outcome passes only if its artifact follows the rule.

#### AC-22 — Transfer control
- **GIVEN** the same receiving task runs with transfer disabled.
- **WHEN** portability outcomes are aggregated.
- **THEN** the disabled-transfer result appears as a separate control.

#### AC-23 — Rejection stays out of active memory
- **GIVEN** the owner rejects a seeded candidate before synchronization.
- **WHEN** a receiving replica checks its active rules.
- **THEN** the rejected candidate is absent.

#### AC-24 — Stale application remains a failure
- **GIVEN** the owner has approved the replacement of a rule and the receiving artifact follows its stale requirement.
- **WHEN** the checker scores the receiving task.
- **THEN** it records a wrong-rule application.

#### AC-25 — Privacy gate
- **GIVEN** a draft aggregate that includes a private absolute path.
- **WHEN** the maintainer requests a public report.
- **THEN** the output is refused with a diagnostic pointing to the affected field.

#### AC-26 — Cost with correctness
- **GIVEN** matched session costs and task scores for a workload including paraphrases and null tasks.
- **WHEN** the benchmark reports observed cost for that workload.
- **THEN** the report presents the corresponding application counts and denominators beside the cost comparison.

#### AC-27 — Gate an equivalent-quality savings claim
- **GIVEN** confirmation data without an owner-approved margin registered before the run.
- **WHEN** a proposed claim says cost is lower at comparable quality.
- **THEN** the claim is marked unsupported.

### Review regressions

#### AC-28 — Subset input tokens are normalized
- **GIVEN** an engine reports total input of 100 including 30 cached reads and has a verified zero cache-write count.
- **WHEN** its usage is normalized.
- **THEN** it reports 70 uncached input and 100 total input tokens.

#### AC-29 — Unavailable input keeps the ratio unavailable
- **GIVEN** an engine omits a cache category or provides an unverified zero for that category.
- **WHEN** the cache hit rate is calculated.
- **THEN** the report shows the ratio as unavailable.

#### AC-30 — A block without enough budget is deferred
- **GIVEN** the conservative bound for a matched block exceeds the remaining authorized budget.
- **WHEN** the runner considers the block.
- **THEN** it defers the block before any model session starts.

#### AC-31 — An unexpected overrun is recorded
- **GIVEN** an attempted session exceeds the remaining budget.
- **WHEN** the attempt is reconciled.
- **THEN** the ledger records the overrun as a budget exception.

#### AC-32 — Unverified price tier is not an exact estimate
- **GIVEN** the observed usage could fall into one of two pricing tiers.
- **WHEN** cost is estimated.
- **THEN** the report labels a bounded price range or marks the estimate unavailable.

#### AC-33 — An unregistered public claim is refused
- **GIVEN** a proposed public statement has no claim register entry.
- **WHEN** it is submitted for publication review.
- **THEN** the report refuses the statement.

#### AC-34 — Uncertainty groups repeats by task
- **GIVEN** two distinct tasks each have three paired repeats.
- **WHEN** the report estimates paired uncertainty.
- **THEN** the estimator treats those repeats as two independent task groups.

#### AC-35 — Matched replicas compare startup-index hashes
- **GIVEN** two replicas report the same synthetic revision and pinned compiler settings.
- **WHEN** their compiled startup indexes are compared.
- **THEN** the transfer report shows whether their hashes match.

#### AC-36 — Infrastructure failures have separate totals
- **GIVEN** one attempt times out and another valid attempt fails its artifact check.
- **WHEN** the report presents task outcomes.
- **THEN** the timeout appears in the infrastructure count separately from valid failed tasks.

#### AC-37 — Evidence names its pinned setup
- **GIVEN** a report includes completed cells with recorded engine, CLI, model and effort metadata.
- **WHEN** an aggregate is prepared for publication.
- **THEN** it includes the recorded versions and profile.

#### AC-38 — Cache window figures remain separate
- **GIVEN** a cache probe has first-request and whole-session telemetry.
- **WHEN** its cache results are rendered.
- **THEN** the two windows have separate figures.

#### AC-39 — An unsupported cache metric stays unavailable
- **GIVEN** the active Codex profile completes a task with no usable cache telemetry.
- **WHEN** results for that profile are rendered.
- **THEN** its cache fields are shown as unavailable.

#### AC-40 — Previous version results are preserved
- **GIVEN** a confirmation version has a completed result.
- **WHEN** a successor version records a changed protocol.
- **THEN** the earlier result remains byte-identical under its earlier version.

#### AC-41 — Model and engine gate
- **GIVEN** a prospective live benchmark session specifies a different engine, model or speed from the approved Codex CLI, GPT-6 Luna and Standard profile.
- **WHEN** preflight evaluates the session.
- **THEN** it rejects the session before any model request.

### Protocol v2

#### AC-42 — v2 tables hold only v2 results
- **GIVEN** results exist from the 0.5.2 Codex pilot and from a v2 run on 0.7.0.
- **WHEN** the v2 report is rendered.
- **THEN** v2 tables contain only v2 cells and the earlier results appear under their own version.

#### AC-43 — A changed real user file stops the stage
- **GIVEN** a live stage is running with the real-home guard on.
- **WHEN** a session changes a real user instruction file or the real memory configuration.
- **THEN** the session is invalid, no further session starts in that stage and the report names the changed file.

#### AC-44 — The harness proposes with a space
- **GIVEN** a C cell needs a teaching proposal.
- **WHEN** the harness or the agent sends `memory_propose`.
- **THEN** the request names a space and carries no retired `scope` value.

#### AC-45 — A defect found in a run reruns its cells on the fix
- **GIVEN** a cell exposed a product defect on version N.
- **WHEN** the fix ships in version N+1.
- **THEN** the affected cells run again on N+1, the report lists the defect with its cell, and no N result replaces the rerun.

#### AC-46 — A rule taught in one chat is scored in the next
- **GIVEN** a rule was taught in a fresh conversation and approved as a recorded owner action.
- **WHEN** a second fresh conversation performs a task that needs it.
- **THEN** application is scored from the second conversation's artifact.

#### AC-47 — A capture miss is a failed application with its cause
- **GIVEN** the teaching conversation did not capture the rule.
- **WHEN** the S-new-chat cell is scored.
- **THEN** application is failed and the cause is shown as a capture miss.

#### AC-48 — Flat and tree index cells share tasks and corpus
- **GIVEN** a corpus size of 100 rules or more.
- **WHEN** C runs with a flat index and with a frozen tree index.
- **THEN** both cells use the same tasks, corpus hash and profile, and the tree hash is recorded.

#### AC-49 — Tree build usage stays out of task usage
- **GIVEN** a tree was built by a model client before the stage.
- **WHEN** task usage is summarized.
- **THEN** tree build usage is reported on its own line and not added to any task cell.

#### AC-50 — A corpus too large for a setup is unavailable
- **GIVEN** a setup cannot load the 1,000-rule corpus.
- **WHEN** results for that size are rendered.
- **THEN** the cell is unavailable with the reason and is not counted as a failed task.

#### AC-51 — A project space rule applies only where enabled
- **GIVEN** a rule in a named space enabled in project X and not in project Y.
- **WHEN** the same task runs in both projects.
- **THEN** project X applies the rule, and project Y neither retrieves nor applies it; a retrieval or application in Y is a space leak failure.

#### AC-52 — An everywhere space rule applies in both projects
- **GIVEN** a rule in a space marked everywhere.
- **WHEN** the same task runs in projects X and Y.
- **THEN** both artifacts apply the rule.

#### AC-53 — A wrong suggestion stays out of active memory
- **GIVEN** an agent suggested a wrong rule during a C task and the owner did not approve it.
- **WHEN** the compiled index is checked and a later fresh task runs.
- **THEN** the suggestion is only a pending proposal, absent from the index, and not applied.

#### AC-54 — A failed smoke set blocks the release
- **GIVEN** a release candidate whose smoke set has a failed cell.
- **WHEN** the release gate is evaluated.
- **THEN** the release is blocked unless the owner records a waiver.

#### AC-55 — A patch release needs only the smoke set
- **GIVEN** a patch release whose smoke set passed.
- **WHEN** the release gate is evaluated.
- **THEN** the release may proceed without a full benchmark run.
