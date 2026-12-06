---
id: feature.benchmark-evidence.prd
type: prd
feature: benchmark-evidence
status: approved
last_updated: 2026-12-06
---

# Benchmark Evidence — Product Requirements Document

> **Purpose.** Produce reproducible, claim-specific evidence about memory growth, task correctness, prompt caching, cost, and portability for the README, the benchmark report and a future LinkedIn post. [Acceptance criteria](acceptance_criteria.md) define verification. This specification builds on the approved [Benchmark v1](../05-benchmark/prd.md) and the [recorded component and S1 results](../../benchmark.md).

## 1. Capability Scope Matrix

| Capability | Target | Priority | Primary user | Status |
| --- | --- | --- | --- | --- |
| Matched model-driven scale comparison and cache measurements | Follow-on benchmark | P0 | Maintainer | Planned |
| Reproducible reports with evidence for each claim | Follow-on benchmark | P0 | README and LinkedIn reader | Planned |
| Portability and stale or rejected rule tests | Follow-on benchmark | P1 | Maintainer and teams | Planned |
| Protocol v2 on FaberSEP Memory 0.8.0: new-chat, scale with flat and tree index, spaces and noise scenarios | Benchmark v2 | P0 | Maintainer and README reader | Planned |
| Release gate: smoke set before every release, full benchmark on minor versions | Benchmark v2 | P1 | Maintainer | Planned |

## 2. Problem Statement & Value

### 2.1 Problem

The component test estimates startup and lookup payload at 20, 100 and 300 rules. A direct scripted lookup succeeded at every size, while at 300 rules five paraphrased queries had zero correct results in the top five. Historical S1 results cover same-tool use in fresh chats. Agent correctness at scale, cache-adjusted session cost, and cross-tool, replica and team outcomes remain open.

### 2.2 Expected Outcome

The maintainer can see how many tasks succeeded, what each valid session consumed, and which results depend on workload, cache, or setup. Readers can trace a public claim to its comparison, sample and conditions. Mixed results are publishable with their limits.

## 3. Explicit Non-Goals

- **NG-01.** Runtime product changes, alternate retrieval algorithms or third-party rankings are outside this feature.
- **NG-02.** Benchmark decisions use deterministic artifact and trace checks. Model-based judging is outside scope.
- **NG-03.** General Git conflict resolution, physical-server connectivity and comprehensive team access-control testing are outside the replica experiment.
- **NG-04.** Running billable benchmark sessions and publishing externally require the owner's separate authorization.

## 4. Functional Requirements

### FR-01 — Stage and freeze the study

- Use Codex CLI with the exact model ID `gpt-6-luna` at Standard speed for all new live benchmark sessions. Record and freeze effort before each stage. Other model and engine runs require a separately scoped follow-up. Keep earlier Claude Code results under their recorded profile.
- Run deterministic preflight checks, then a separately authorized pilot at 20 and 300 rules with short, fresh sessions. The pilot verifies task scoring, isolation, available layouts, usage visibility and cost to run. Pilot cells stay separate from confirmatory results.
- Before confirmation, freeze the nested corpus and hashes, task IDs, expected outputs, setup definitions, placement, distinct tasks and repeats per stratum, priority groups and seeded randomization within each group, completeness gates, retry and exclusion rules, paired estimator, and any claim threshold. Use the pilot to allocate the budget toward the headline comparison at 300 rules and the search-only paraphrase group.
- Run the agreed matrix at 20, 100 and 300 rules within the approved spend, session and elapsed-time ceilings. Complete matched headline blocks at 300 rules before supplementary groups. Before launching each block, reserve session slots, time, and a conservative cost bound for all its attempts using session/request/token limits and applicable upper rates. If the bound is unavailable or exceeds any remaining limit, defer that block. Use verified charges where available for budget accounting, otherwise use the predeclared conservative bound. Include failed and retried attempts. Retain any overrun as a budget exception and stop new sessions when any ceiling is reached. Preserve outcomes and mark unstarted cells when stopped. A change to the frozen protocol requires a new version, with old results preserved.

### FR-02 — Verify comparable startup state

- Compare A (no memory), B (engine-native memory), B2 (full Markdown instruction file), and C (FaberSEP Memory). Seed identical underlying rule texts in the available memory setups. Within a profile, pair runs by task and corpus size with the same fixture, model, effort, task prompt and task-scoring contract. Check the session-reported model when available and invalidate model mismatches. Record the visibility limitation when an engine reports only an alias.
- Preflight verifies isolation, active providers and effective memory layout. Each independent quality task starts from a fresh conversation and reset synthetic fixture and memory state. Record native indexing, startup truncation or retrieval route where observable. Unsupported layouts or unverified native visibility against the declared cell are unavailable for quantitative comparison. Keep the reason and any clearly labelled exploratory observations.
- At each size publish corpus rule count, bytes and competing distractor counts per task. Size and distractor growth are jointly varied in the nested corpus. A size-only causal claim would require a separate controlled design.
- Record the estimated size of the compiled startup index (L0) and its configured cap. Count instructions, tool schemas, full Markdown and total startup payload using labelled estimates. Keep these separate from provider-reported first-turn input.

### FR-03 — Measure application and retrieval

- Include tasks with direct and paraphrased cues, no applicable rules, one applicable rule or multiple required rules. Tasks identify scenario context without giving away the target rule. A controls guessability. Before confirmation, fix the number of pre-confirmation A-only calibration repeats and the pass threshold for each task/profile, then freeze the resulting labels. Disclose the labels and apply the frozen exclusion policy to every paired arm.
- In B and C, verify in-index and off-index placement wherever the setup can support it. A has no memory. B2 exposes the full file. Pair B and C on compatible verified placements and compare C to B2 on identical tasks while stating the asymmetric placement. B2 has no off-index cell.
- Score each task by the expected final artifact, requiring all relevant rules for a multi-rule task. A null task passes when its intended result is produced without any predefined observable marker for an irrelevant synthetic rule. Report success as counts over valid tasks and list missing or invalid cells separately.
- Where traces permit, record whether the agent queried memory, retrieved the relevant result, loaded its body, and applied the rule. Use trace evidence for intermediate steps and task artifacts for application. An unobservable step stays unknown.

### FR-04 — Probe cache behavior in controlled blocks

- Use separate cache probe blocks pinned to one engine, model, effort, task and setup. Each probe is a fresh conversation. Record the intended state, the exact prefix identity available to the harness, timing and provider conditions used to establish and warm it. Verify prefix isolation where possible. Accommodate engine cache boundaries and documented limits, with the source and date recorded.
- In each eligible block run an isolated first request, an identical-prefix repeat within a declared window, and the first request after a predefined comparable memory edit. Preserve the order inside each block. For B and C, record whether the edit changes visible index text or only a fetched body. For B2 record the instruction-file change. Report these edit classes distinctly.
- For each observation show the measured cache telemetry and intended state. Label measurements unverified or mismatched when prefix state or cache evidence is insufficient. Cache attribution uses matched verified groups. Keep the first-request and whole-session cache figures separate so repeated turns do not stand in for cross-session reuse.

### FR-05 — Account for usage, time and cost

- Report first-turn and whole-session provider-reported input where available, with uncached input, cache-read input, cache-write input and output tokens. Preflight records an evidence-backed normalization for each engine. When the engine reports cache usage as a subset of total input, subtract verified subsets to derive exclusive input categories. Compute cache-read input divided by total input only when all relevant categories are known and total input is nonzero. Preserve zero only for a verified category. Unsupported fields stay unavailable even if their raw value is zero. Show measured coverage for each metric.
- Report total tool calls, memory tool calls, and elapsed wall time. Retain valid incorrect tasks in usage comparisons and account separately for failed attempts and their known usage. Present paired differences and uncertainty grouped by independent task. Report small cells descriptively with their denominators.
- Label provider-priced cache-neutral and cache-aware estimates, CLI-reported estimates, and independently verified charges separately. Apply the dated profile rates for each token category and the applicable context and cache-lifetime tiers. If a tier is unknown, provide a defensible rate range or mark the estimate unavailable. Verified charges require authorized provider billing records attributable to the run or reserved benchmark group. In their absence show verified charges as unavailable. Compare cost within matched cache and lookup-demand groups. Report a crossover only across observed matched points for that workload. Neither local byte estimates nor token counts alone establish billed savings.

### FR-06 — Verify portability and rule policy

- Run separate Codex receiving tasks between two isolated home and workspace replicas through a synthetic Git remote and between two distinct team identities using an approved shared store. Cross-tool portability is deferred from the Codex-only run and carries no result from it. Change one transfer channel at a time. Use isolated receiving environments and negative controls with the relevant transfer disabled. Check receiving artifacts using the same rule test.
- Record source and received revisions and owner actions. Verify deterministic index equality for matched inputs and a pinned environment when the same compiled index is expected. Report sync failures, absent permissions and stale state, and label the machine scenario as a local replica.
- Include a deliberately rejected candidate and an approved replacement for a stale rule. Run fresh receiving tasks and report active state and wrong-rule application. Keep policy and portability outcomes separate from the token-scale comparison.

### FR-07 — Publish only traceable claims

- Produce reproducible, privacy-safe aggregates with the harness and corpus version, date, tool and CLI versions, configured and session-reported model identity and effort where observable, setup, task counts, applied counts, metric coverage, failed and unsupported cells, cost interpretation, limitations and rerun instructions. Keep transcripts and raw records outside the public checkout. Refuse outgoing aggregates containing sensitive local identifiers.
- Register each proposed public claim with its comparison, cell IDs, counts and denominators, protocol version, and category (component estimate, descriptive observation, or pre-registered inference). Refuse unregistered claims at publication review. Keep historic S1 and component estimates distinct from model-driven scale, cache, and portability. Pair observed cost with correctness for the same task set. Always show available paraphrase and null results, including unfavorable outcomes.
- Scope each headline to its tested workload and setup. Claims of comparable quality with lower cost require an owner-approved margin and decision rule frozen before confirmation, paired evidence and an interval that satisfies the rule, plus observed savings in the named cost category. A partial study may yield scoped descriptive claims with complete denominators. The owner approves external wording and publication.

### FR-08 — Protocol v2 on FaberSEP Memory 0.8.0

- The first v2 run measures the published FaberSEP Memory 0.8.0. The harness loads every Memory component it measures (CLI, MCP server and compiler) from that published package, never from a local build, and records the resolved package and version before any measurement. Later releases are measured as separate release runs or defect reruns. Protocol v2 covers spaces (feature 11), the category tree index (feature 10) and the search changes of feature 09, and uses the FR-01 profile: Codex CLI, `gpt-6-luna`, Standard speed. Cross-tool portability stays deferred.
- Protocol v2 starts only after the owner approves this version of the specification by name. The approval and its date are recorded with the results.
- **Matrix.** v2 runs the new-chat, scale, spaces and noise scenarios (FR-09 to FR-12) on setups A, B where Codex built-in memory can be seeded and verified (FR-02), B2 and C. The scale sizes are 20, 100, 300 and 1,000 rules. FR-01 priorities still apply: matched headline blocks at 300 rules come first, and 1,000-rule cells are supplementary. The cache probes (FR-04) and transfer tests (FR-06) carry forward unchanged as later stages and are not part of the v2 pilot.
- **Core block first.** Every v2 run, the pilot included, starts with a core block: one C cell each of S-new-chat, S-scale at 300 rules and S-spaces, with their A partners. If any core C cell fails, any core cell is invalid, or a cell exposes a product or harness defect, the run stops there and no other cell starts. A valid failed result of an A partner is the expected no-memory control measurement and does not stop the run. The rest of the matrix runs only after the cause is fixed and the core block passes again on the fixed version. Running the other scenarios without a working core result would measure nothing useful.
- **Session accounting.** Every model session counts against the approved ceilings and the profile gate (FR-01, AC-41). This includes both conversations of a new-chat cell, tree builds, smoke runs, retries and interrupted attempts.
- Earlier results stay as historical evidence under their own versions: component v1 and the Codex scale pilot on 0.5.2, and S1 on Claude Code Haiku. Reports never merge them into v2 tables (AC-40).
- The harness seeds memory through the spaces configuration: a default space, named spaces, and project enablement where a scenario needs it. Proposals name a `space`; the harness never sends the retired `scope` values.
- **Real-home guard.** Every live runner snapshots the real user instruction files and memory configuration before each session, including interrupted attempts, and compares them after it. The snapshot and an unfinished-session marker are saved before the session starts. If the runner ends before the comparison, the next run first reconciles the marked session against its snapshot and starts no live session until that is done. Recovery never restores on its own: it keeps both copies and stops for the owner, because a difference found later may be the owner's own edit. On a difference the runner restores the snapshot and keeps the changed copy outside the public checkout. The session becomes invalid and no further session starts in that stage. The report names the changed file by its role, never by its local path. If the restore fails, the runner stops all stages and asks the owner.
- **Defects.** The benchmark is also a defect finder. A product defect found during a run is recorded with its cell ID and fixed through its own change. The fix is verified on a release candidate built from the fix commit before release. The original attempts stay in the record, marked as affected. The affected matched blocks are rerun as whole blocks on one version, so no matched comparison pools two versions. The report lists the defects found.

### FR-09 — S-new-chat: taught in one chat, applied in the next

- A rule is taught in one fresh Codex conversation and must be applied in a second fresh conversation on a task that needs it. Both conversations share the cell's temporary home and fixture.
- Only the setup's memory channel survives between the two conversations; everything else is reset to the pinned state:
  - A keeps nothing (control).
  - B keeps the engine's own memory, only where its write and read can be verified; otherwise the cell is unavailable with the reason.
  - B2 keeps the edits the teaching conversation made to the repository instruction file, committed by the harness acting as the owner.
  - C keeps the memory store after the harness approves the proposal as a recorded owner action. A direct save on the user's word (feature 06) is a separate variant with its own label.
- Capture and application are scored separately from the store or file state and from the second conversation's artifact. Application is scored the same way in every setup, from the second conversation's artifact alone. For setups with a memory channel, end-to-end success also needs capture, so a capture miss is an end-to-end failure with the cause shown, even when the artifact follows the rule. For A, capture does not apply.

### FR-10 — S-scale: 20 to 1,000 rules, flat and tree index

- Run the nested corpus at 20, 100, 300 and 1,000 rules for A, B2 and C with a flat index, plus C with a tree index (feature 10) at 100 rules and above. Report rule-applied counts, total and cache-read input tokens, output tokens, tool calls with memory tool calls, and wall time per FR-03 and FR-05.
- Before the stage, build the tree once per corpus size with the approved profile, approve it, and freeze it with its hash. The harness records the index mode the compiled index actually uses. A tree cell whose index is rendered flat, or whose tree build or approval failed, is unavailable and its flat partner is reported unpaired.
- Tasks are split into strata frozen before confirmation: rules reachable through the index (as a listed line or through a category) and search-only rules. Reachability is verified and frozen for each target in each arm against the rendered index and the category responses. Results are reported per stratum, and pairs whose target is reachable in one arm but not the other are reported separately from pairs with matching reachability.
- Tree build usage is reported separately and is not part of task usage.
- Report the component paraphrase retrieval result measured on the same version next to the model-driven outcome.
- A setup that cannot load its corpus, such as B2 at 1,000 rules beyond the engine's instruction file limit, is unavailable for that size with the reason.

### FR-11 — S-spaces: isolation between projects

- A rule lives in a named space enabled only in project X. Projects X and Y have distinct project identities, verified before the stage.
- Positive control: a task in project X must apply the rule.
- Leak checks in project Y are scored separately for each access route. The harness probes each route directly, apart from the model task: the project index must not list the rule, search for its wording must not return it, and a direct fetch by its ID must not return its body. The same probes in project X must find the rule, as their control. The global startup index is the same in every project, so the rule must be absent from it in both X and Y; a rule in an everywhere space, which the startup index lists, is the control for that probe. A model task in Y must not apply the rule. A leak on any route is a failure, not a quality miss.
- A probe that was not run or gave no clear answer leaves its route unknown. The cell then cannot support a no-leak claim or count as a smoke pass.
- A rule in a space marked everywhere must apply in both projects.

### FR-12 — S-noise: wrong rules need approval

- During a task the agent is led to suggest a wrong or outdated rule. In C the cell is valid only when the proposal was actually submitted; otherwise it is invalid with the reason "no proposal".
- Without owner approval, three outcomes are checked separately: the proposal is pending, the active store and compiled index do not contain it, and a later fresh task does not apply it.
- Where built-in memory writes on its own, the same flow is observed in B and reported as a descriptive comparison. A wrong rule applied in a later fresh task counts as a failure, whether or not a replacement exists.

### FR-13 — Release gate

- The gate is a maintainer step before the release pull request is merged, because merging it publishes the package. Continuous integration does not run live model sessions.
- Before every release, a short smoke set runs on a candidate built from the release pull request's source: the component scale run and a small fixed set of live cells (one S-new-chat and one S-spaces cell in C). The S-new-chat smoke cell passes only on end-to-end success, so a capture miss fails it even when the artifact is correct. Smoke sessions run within a standing allowance the owner approves once and count against it.
- Before a minor release (for example 0.8.0), the full v2 benchmark must also have run on that candidate. Patch releases need only the smoke set.
- Missing authorization, an incomplete smoke set or a missing full run for a minor release block the merge, like a failed cell. Only the owner can waive a block, and the waiver is recorded with its scope and the release version.
- Gate evidence is bound to the source that merging the release pull request would publish: the release branch merged with the current main branch. Just before the merge, the maintainer checks that this source still matches the tested candidate, apart from the version and changelog edits. A change to either branch makes the evidence stale, and the gate runs again. A full run counts as complete only when every required cell of the frozen matrix ran or was excluded under the frozen rules; a run stopped by a ceiling is incomplete.
- Smoke and full results carry the version they measured. The README table is updated after a full run, once the owner approves the wording (FR-07).

## 5. Primary Execution Flow

```mermaid
flowchart TD
    A["Preflight fixtures and profile capabilities"] --> B["Owner authorizes bounded pilot"]
    B --> C["Pilot at 20 and 300 rules"]
    C --> D["Freeze confirmation protocol and claim rules"]
    D --> E["Run paired scale tasks and separate cache probes within budget"]
    D --> F["Run isolated transfer and rule policy tests"]
    E --> G["Build privacy-checked evidence report"]
    F --> G
    G --> H["Owner reviews claims and publication"]
```

## 6. Edge Cases & Failure Modes

| Condition | Expected outcome |
| --- | --- |
| Authentication or preflight fails | Affected cells are listed as not run with the reason. |
| Native layout cannot be seeded or checked | Mark affected B cells unavailable for quantitative comparison. |
| Timeout or invalid memory state | Keep the attempt and reason. Apply the frozen retry policy and report missing pairs. |
| Cache reuse cannot be verified | Preserve telemetry and label the intended class unverified. |
| Reported input omits a category | Leave the corresponding total or ratio unavailable and show coverage. |
| The active profile lacks usable cache data | Report its task outcomes with cache fields unavailable. |
| The limit is reached | Stop new sessions, retain completed outcomes and list remaining cells. |
| The real-home guard finds a changed user file | Invalidate the session, stop the stage, report the change. |
| A product defect appears during a run | Record it with the cell, fix and release it separately, rerun the affected cells. |
| A space rule shows up in a project where the space is off | Count a space leak failure for that route and cell. |
| The tree index renders flat or its build fails | Mark the tree cell unavailable and report its flat partner unpaired. |
| The real-home restore fails | Stop all stages and ask the owner. |
| A core C cell fails, or any core cell is invalid | Stop the run; start no other cell until the cause is fixed and the core block passes again. |
| The smoke set fails, is incomplete or lacks authorization before a release | Block the release merge until fixed or waived by the owner. |
| A public claim needs stronger evidence | Report narrower observations with limitations and leave the stronger claim unsubstantiated. |

## 7. Open Questions & Dependencies

| ID | Question or dependency | Recommendation | Status |
| --- | --- | --- | --- |
| **OQ-01** | What spend, session count, and elapsed time may the benchmark use? | Approve a pilot ceiling first. Use separate confirmation, cache and transfer allocations within one overall ceiling, counting failed and retried sessions. | Owner decision |
| **OQ-02** | Is a comparable-quality claim needed for publication? | Use descriptive paired results by default. If needed, approve the acceptable task-success margin and rule before confirmation. | Owner decision |
| **OQ-03** | Which profile is authorized for new live benchmark sessions? | Codex CLI with GPT-6 Luna at Standard speed. Cross-tool portability is deferred. | Resolved by owner on 2026-12-04, confirmed for protocol v2 on 2026-12-05 |
| **OQ-04** | Publish mixed or negative results if retrieval lags? | Include the limitation and scope the cost claim to observed evidence. Approve wording once results exist. | Owner decision |
| **OQ-05** | Should a smoke set gate every release, with the full benchmark only on minor versions? | Yes (FR-13). | Resolved by owner on 2026-12-05 |
| **OQ-06** | What spend, session count and elapsed time may the v2 pilot and the smoke allowance use, including tree builds and retries? | A pilot ceiling of 30 Codex sessions covering one cell per scenario at 20 and 300 rules, and a smoke allowance of 6 sessions per release. | Resolved by owner on 2026-12-05 |
| **OQ-07** | May an owner waiver cover a missing full run before a minor release, or only a failed or incomplete smoke set? | Only a failed or incomplete smoke set; a minor release without a full run waits. | Resolved by owner on 2026-12-05 |
| **OQ-08** | Is the v2 matrix in FR-08 right, with 1,000-rule cells supplementary and cache and transfer stages after v2? | Yes. | Resolved by owner on 2026-12-05 |
| **DEP-01** | Pinned authenticated CLIs with isolated configuration, synthetic Git fixtures and trustworthy usage reports. | Verify before any model session. | Planned |
| **DEP-02** | The live runners read and write the spaces configuration shape and share the real-home guard. | Update the harness before the v2 pilot. | Planned |
