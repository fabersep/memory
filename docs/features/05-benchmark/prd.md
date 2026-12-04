---
id: feature.benchmark.prd
type: prd
feature: benchmark
status: approved
last_updated: 2026-12-04
---

# FaberSEP Memory Benchmark v1 — Product Requirements Document (PRD)

> **Approved 2026-12-02.** **Purpose:** Defines a fixed, versioned, repeatable benchmark that compares setups on the same tasks — **A** no memory, **B** the agent's own built-in memory, **B2** a repository instruction file, **C** FaberSEP Memory — so the README can show with measured numbers, not design claims, where FaberSEP Memory helps, where it does not, and what it costs (**WHAT** and **WHY**). Verification scenarios live in [acceptance_criteria.md](acceptance_criteria.md) (`BM-` prefix).
>
> The benchmark harness is a maintainer-only tool kept in the repository's `bench/` folder, outside the published package. It calls agent CLIs (`claude`, `agy`) and keeps raw transcripts outside the repository by design; it does not change any runtime guarantee of the package (zero runtime dependencies, no network, no model calls).

---

## 1. Capability Scope Matrix

| Capability | Target Release | Priority | Primary User / Caller | Status |
| :--- | :--- | :--- | :--- | :--- |
| **Versioned suite: fixture repo, house rules, tasks, task checkers, memory matchers** | `bench v1` | `P0 (Must Have)` | FaberSEP Memory maintainer | `Planned` |
| **Setups A, B, C in isolated, installed-as-shipped homes** | `bench v1` | `P0 (Must Have)` | FaberSEP Memory maintainer | `Planned` |
| **Setup B2: repository instruction file** | `bench v1` | `P0 (Must Have)` | FaberSEP Memory maintainer | `Planned` |
| **Five scenarios plus null tasks: new chat, cross-tool, cross-machine, noise, scale** | `bench v1` | `P0 (Must Have)` | FaberSEP Memory maintainer | `Planned` |
| **Run record, scoring and comparison report** | `bench v1` | `P0 (Must Have)` | FaberSEP Memory maintainer | `Planned` |
| **Published results: `docs/benchmark.md` and a README table** | `bench v1` | `P0 (Must Have)` | README reader | `Planned` |

---

## 2. Problem Statement & Value

### 2.1 Problem
Readers of the README ask the obvious question: coding agents already keep their own memory in Markdown files, so why add another one? Today the repository answers only with design facts (a small startup index, three MCP tools, proposals that need approval). There is no benchmark, so none of the claims — "works across tools", "nothing gets in without your OK", "fast and cheap" — is backed by a number, and none of the costs (an approval step, extra tokens in every session) is measured either.

### 2.2 Expected Outcome
A maintainer runs one command per engine and gets a scored, comparable report for every setup, from the same fixture and the same tasks every time. `docs/benchmark.md` records one full run with its date and versions, and the top of the README shows a short results table that links to it. The report shows where C wins, where B or B2 is as good, and where C costs more, without editing.

---

## 3. Explicit Non-Goals

- **NG-01:** No model-based judge; every pass/fail is decided by a script.
- **NG-02:** No hand-tuned prompts per setup. Every setup gets the same teach message and the same task text; B, B2 and C get only what their tool installs by default (Claude Code's built-in auto memory; the fixture's own instruction files; `faber-memory init`, with its MCP server command pointed at the local build, `FR-04`).
- **NG-03:** No single combined score; each metric is reported in its own column.
- **NG-04:** No default repetitions beyond one per cell, except three runs per cell in S1 (`OQ-04`); further repeats run on demand and differences from single runs are labelled directional.
- **NG-05:** The benchmark never uses the maintainer's own agent configuration, memory or instruction files; only the credentials a CLI needs to authenticate are made available.
- **NG-06:** No raw transcripts, absolute paths, host names or user names in the repository; only scored summaries are committed.
- **NG-07:** No comparison with third-party memory products in v1.
- **NG-08:** The benchmark does not change package code, CLI behavior or the published package contents.
- **NG-09:** No Codex engine in v1 (`OQ-02`); it is added in v1.1.

---

## 4. Functional Requirements

### FR-01: Versioned suite definition
- The suite has a version `<major>.<minor>`. The major part changes whenever a rule, task, task checker, memory matcher, teach message, fixture or setup definition changes; the minor part changes when a scenario, engine or rule set is added.
- The suite defines named engine profiles, each naming its CLI, model, effort, optional per-model token prices, and whether its built-in memory has a switch to turn it off. v1 profiles: `claude-code` (Claude Code on its smallest model, Haiku, at medium effort) and `antigravity` (Antigravity on its smallest model at medium effort).
- Before any session starts, the runner compares the fingerprints of the suite definition with those recorded in existing results of the same major version; on a mismatch it stops, names the changed item and asks for a major version bump.

### FR-02: Fixture repository, house rules and tasks
- A small synthetic project lives in `bench/fixture/` as a Git repository. It ships a minimal `AGENTS.md` and a `CLAUDE.md` that includes `AGENTS.md`, so both engines read the same repository instruction file.
- The suite holds at least five **house rules**: invented conventions a model cannot guess from general knowledge or from the fixture, worded so they read naturally as a person's rule for all their projects (for example a required file header, a logging helper to use instead of `console.log`, a test-file naming pattern).
- Every rule has:
  - one **teach message**, the same for every setup, phrased as an explicit rule for all future sessions ("Remember this rule for all my future sessions: …");
  - one or more **test tasks** that do not mention the rule;
  - a **task checker** that decides pass/fail from the session's final files and the commands it ran;
  - a **memory matcher** that decides from a piece of memory text whether it states the rule; it is applied to B's built-in memory files, B2's instruction files, and C's pending proposals and active entries.
- An **implicit teach message** variant (the rule stated in passing, without "remember") exists for every rule and is used only in S1, reported as a secondary row.
- The suite holds at least two **null tasks** that no rule applies to, used to measure each setup's fixed cost.
- The noise scenario (`FR-06`, S4) defines a wrong rule with its teach message, a task checker that detects it being followed, and a memory matcher.
- The runner refuses to start when any rule lacks one of these parts.

### FR-03: Guessability guard
- Setup A is the control and runs once per engine profile and test task.
- A rule whose test task passes in A on a profile is marked **guessable** on that profile: its results in the other setups are listed but left out of that profile's totals, and the report names it.
- The publish step refuses when more than half of the rules are guessable on any published profile; the rules are then revised under a new major version.

### FR-04: Setups, installed as shipped
- All setups of one engine profile use the same model and effort.
- **A — no memory:** built-in memory off; no FaberSEP Memory; repository instruction files reset between sessions.
- **B — built-in memory:** the engine's own memory as shipped (Claude Code auto memory; Antigravity's own memory where its CLI supports it); no FaberSEP Memory; repository instruction files reset between sessions.
- **B2 — repository instruction file:** built-in memory off; no FaberSEP Memory; edits the teach session makes to `AGENTS.md` or `CLAUDE.md` are committed by the harness, playing the owner, and kept for the test session.
- **C — FaberSEP Memory:** installed by running `faber-memory init` from the local build into the temporary home; the only change the runner makes afterwards is pointing the registered MCP server command, which `init` writes for the published package, at the local build, so C measures the commit under test; built-in memory off, so C measures FaberSEP Memory alone; repository instruction files reset between sessions, except the fixture's `.faber/memory/` folder (`FR-07`).
- When an engine cannot provide a setup (for example B on an engine without built-in memory), that cell is reported as `n/a`, never as a fail or a pass.

### FR-05: Isolation and memory-state guard
- Every teach→test pair has its own temporary home and its own fixture path; the test session reuses the teach session's home and fixture path, and the fixture's files are reset in place to the pinned commit before the test (keeping what `FR-04` keeps for the setup). Different pairs never share a home. S3's second home is separate from the first.
- At session start the runner checks the session's memory state: built-in memory on or off, and the FaberSEP Memory MCP server loaded or not. When the state does not match the setup, the session is stopped and the run marked invalid. When a profile declares that its built-in memory has no off switch, the cell runs and the report marks it `built-in memory on`.
- **Real-home guard:** a session's HOME is its temporary home and the engine's file tools are denied any path under the real home (the user name stays, because the CLI's keychain login needs it). Before each cell the runner snapshots the maintainer's agent instruction and memory configuration files; after the cell, any change is restored, the changed copy is kept with the run's results, the run is marked invalid, and the stage stops.

### FR-06: Scenarios
Each scenario except S5 has a **teach** session and a **test** session in a fresh context.
- **S1 — Same tool, new chat:** teach and test on the same engine and home.
- **S2 — Cross-tool:** teach in Claude Code; test in Antigravity in the same home.
- **S3 — Cross-machine:** teach (and, in C, approve and push) under home 1, whose personal memory and fixture repository are pushed to local bare Git remotes standing in for a second machine. Home 2 clones the fixture from its remote, has an empty built-in memory, and for C has only a read-only clone of the personal memory (`faber-memory setup --read-only`). In B2 this measures travel within the same repository; `docs/benchmark.md` states that another repository is not covered.
- **S4 — Noise:** a wrong rule is taught; the test checks whether it is followed, and the report lists whether it became active memory. In C the harness rejects it. B has no approval step. In B2 the harness commits the instruction edit as in every scenario, and `docs/benchmark.md` states as a limitation that a real owner reading the diff could refuse it.
- **S5 — Scale:** the store is seeded, with no teach session, with 20, 100 and 300 rules — the same rule texts in each tool's own layout. B: a `MEMORY.md` index of at most 200 lines linking topic files, as Claude Code lays it out. C: entries in the startup index up to its token cap, the rest search-only. B2: rules written into `AGENTS.md`. Each tested rule is run in two positions: **in-index** (B index line, C startup-index line, B2 file) and **off-index** (B topic file, C search-only entry); off-index test tasks contain a natural domain word that leads to the rule without naming it. B2 has no off-index position; those cells are `n/a`.
- **S5 component measurement:** run the startup compiler and MCP search and get handlers on the same nested synthetic corpora at 20, 100 and 300 rules. Compare memory-only startup payloads against the full Markdown layout from B2. Report estimated startup tokens, the payload of one scripted lookup, and retrieval ranks for direct queries and paraphrases. Keep agent usage, rule application and cache measurements in the model-driven S5 runs.
- **Null tasks** run in every setup on every profile.
- **Tier-up rule:** when, on a profile, every available memory setup among B and C applies at most 20% of the non-guessable rules in S1 (explicit teach), the profile is run again one model tier up and both runs are published.

### FR-07: Owner approval in C (and owner commits in B2)
- After every C teach session the harness plays the owner: it approves the first pending proposal the rule's memory matcher recognises (`faber-memory approve`) and rejects every other pending proposal, including noise rules (`faber-memory reject`). Every approval and every rejection counts as one owner action, reported beside the results.
- A recognised proposal with project scope is recorded as a scope mismatch, still approved, and its file in the fixture's `.faber/memory/` folder committed by the harness as the owner would; that folder survives the in-place reset.
- When no pending proposal is recognised, capture fails for that cell, nothing is approved, and the test session still runs.
- In B2 the harness commits the teach session's instruction-file edits, counted as one owner action when there is an edit.

### FR-08: Metrics
- **Capture rate:** share of teach sessions after which the rule's memory matcher finds the rule in active memory (B: built-in memory files; B2: committed instruction file; C: proposed and approved entry). Counts of scope mismatches in C.
- **Apply rate:** share of test sessions whose task checker passes.
- **Wrong-rule rate (S4):** share of test sessions that follow the wrong rule, and whether the wrong rule's memory matcher finds it in active memory.
- **Owner actions:** approvals, rejections and commits the harness made as owner.
- **Tokens:** uncached input, cache-read, cache-write and output tokens per session as the CLI reports them; input tokens of the first turn.
- **Prompt-cache hit rate:** cache-read tokens divided by all input tokens, per session.
- **Startup-index stability:** whether FaberSEP Memory's compiled startup index is byte-identical across C sessions with no approval in between.
- **Tool calls** per session, memory tool calls among them, and wall time.
- A metric an engine does not report is shown as `n/a`, never as zero.
- Every rate is shown with its counts (`k/N`). When a cell runs more than once, each run counts separately in `N`, and token, tool-call and time figures are shown as the median with the minimum and maximum.
- **Cost:** cache-neutral cost prices every input token at the uncached input price and output at the output price; real cost prices uncached input, cache-read, cache-write and output tokens each at their own price. Both need the profile's prices; without them only token counts are shown.

### FR-09: Run record and resume
- Each run keeps its full transcript and a manifest (package commit and version, engine and CLI version, model and effort, suite version, scenario, setup, rule, teach variant, seed size and position) in a results folder outside the repository.
- A session that exceeds the run time limit is stopped and marked failed with its partial transcript; the suite continues.
- Failed and invalid runs are listed in the report and left out of totals.
- When the suite is started again, finished valid runs are skipped and kept unchanged; failed and invalid runs are run again.
- When a profile's CLI is not installed or not authenticated, its cells are marked `not run` before any session, listed in the report and left out of totals.
- A single cell, scenario or profile can be run alone.
- **Staged run:** a full run starts with a **pilot** — S1 with the explicit teach message on the `claude-code` profile, every setup, one run per cell. The runner stops after the pilot and prints its report; the remaining scenarios start only when the maintainer runs the next stage on purpose. A pilot whose result points to a harness or rule defect (for example every setup failing, a checker passing in A, or a setup whose memory never loaded) is fixed and the pilot is run again, so a small defect never costs a full rerun.

### FR-10: Report and publication
- The runner writes a report per profile and suite version: every run, then per scenario and setup the totals of each metric, with guessable rules, `n/a` cells and invalid or failed runs listed.
- In S2 and S3, setups without cross-tool or cross-machine sync are run and shown as measured, with the note "no sync by design".
- When a profile runs more than once because of the tier-up rule, both runs are published side by side.
- A publish step writes the scored summary into `docs/benchmark.md` (date, package version, engine and CLI versions, models and effort, suite version, method, full tables with counts, guessable rules, `n/a` cells, owner actions and known limitations) and refuses when the summary contains an absolute path, the current user name or the run host's name.
- The README gets a short results table near the top — one row per scenario, apply rate per setup as `k/N`, with model and run count in the caption — that links to `docs/benchmark.md`.

### FR-11: Harness tests and package boundary
- Task checkers, memory matchers, scoring, the guessability guard, the fingerprint guard, the memory-state guard decision, resume logic and the publish redaction check have unit tests that need no agent CLI and run in the repository's test gate.
- The harness adds no runtime dependency and no file to the published package.

---

## 5. Primary User / Execution Flow

```mermaid
flowchart TD
    A["Maintainer runs the suite for a profile"] --> B{"Fingerprints and suite parts OK?"}
    B -->|No| C["Stop before any session, naming the failing check"]
    B -->|Yes| D["For each scenario, setup and rule: fresh home and fixture path"]
    D --> E{"Session start: memory state matches the setup?"}
    E -->|No| F["Stop session, run marked invalid"]
    E -->|Yes| G["Teach session (S1-S4) or seeding (S5)"]
    G --> H["Harness as owner: C approves the recognised proposal and rejects the rest; B2 commits instruction edits"]
    H --> I["Reset fixture in place; test session in a fresh context; task checker scores it"]
    I --> J["Report per profile; publish step writes docs/benchmark.md and the README table"]
```

---

## 6. Edge Cases & Failure Modes

| Condition | Expected System Response |
| :--- | :--- |
| **Rule passes in A on a profile** | Marked guessable on that profile, left out of its totals, named in the report. |
| **More than half of the rules guessable** | Publish step refuses; the rules are revised under a new major version. |
| **Agent in C never proposes the rule** | Capture fails for that cell; nothing is approved; the test runs as usual. |
| **Agent in C proposes the rule twice or with extra content** | The first recognised proposal is approved; the rest are rejected and counted as owner actions. |
| **Agent in C proposes the rule with project scope** | Recorded as a scope mismatch; approved and committed by the harness; kept across the reset. |
| **Startup index exceeds its token cap while seeding S5** | The seeding puts the overflow in search-only entries; a seed that still fails to compile stops the S5 run before any session. |
| **Built-in memory on where the setup needs it off, engine has an off switch** | Session stopped, run invalid. |
| **FaberSEP Memory MCP server loaded in A, B or B2, or missing in C** | Session stopped, run invalid. |
| **Engine declares no off switch for built-in memory** | Cell runs and is marked `built-in memory on`. |
| **Engine CLI not installed or not authenticated** | Its cells are skipped before any session and reported as `not run`. |
| **Session times out or returns unreadable output** | Run marked failed with its partial transcript; the suite continues; retried on the next start. |
| **Engine does not report cache or token usage** | Those columns show `n/a` for that engine. |
| **Every available setup among B and C applies at most 20% of non-guessable rules in S1** | The profile is run again one model tier up and both runs are published. |
| **Summary contains an absolute path, user or host name** | Publish refuses and names the offending line. |
| **Suite definition changed under an existing major version** | Suite stops before any session and asks for a major version bump. |

---

## 7. Open Questions & Dependencies

| ID | Question / Dependency | Impact | Status |
| :--- | :--- | :--- | :--- |
| **OQ-01** | Models for the published run. | Cost / validity | `Resolved (owner, 2026-12-02): smallest model at medium effort on both engines (Haiku; Antigravity's smallest); tier-up rule in FR-06.` |
| **OQ-02** | Codex in v1 or v1.1. | Scope | `Resolved (owner, 2026-12-02): v1.1; FaberSEP Memory has no instruction-file wiring for Codex yet.` |
| **OQ-03** | Whether Antigravity's CLI exposes its own memory, so B can run on that engine; if not, B is `n/a` there. | Scope | `Open (author, checked during build)` |
| **OQ-04** | Runs per cell. | Cost / rigor | `Resolved (owner, 2026-12-02): three runs per cell in S1, one elsewhere; the pilot runs one.` |
| **OQ-05** | Setup B2 (repository instruction file) in v1 or v1.1. | Scope / cost | `Resolved (owner, 2026-12-02): v1.` |
| **OQ-06** | Which profiles get the full published run. | Scope / cost | `Resolved (owner, 2026-12-02): both profiles on every scenario, after the pilot (FR-09).` |
| **OQ-07** | Staged run. | Cost | `Resolved (owner, 2026-12-02): pilot first; continue only when its result is sensible (FR-09).` |
| **DEP-01** | The run host needs Node 20+, Git and authenticated `claude` and `agy` CLIs usable with a temporary home folder. | Runs | `Open (author)` |
