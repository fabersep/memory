---
id: feature.benchmark.prd
type: prd
feature: benchmark
status: in_review
last_updated: 2026-12-02
---

# FaberSEP Memory Benchmark v1 — Product Requirements Document (PRD)

> **Purpose:** Defines a fixed, versioned, repeatable benchmark that compares three setups on the same tasks — **A** no memory, **B** the agent's own built-in memory, **C** FaberSEP Memory — so the README can show with measured numbers, not design claims, where FaberSEP Memory helps and where it does not (**WHAT** and **WHY**). Verification scenarios live in [acceptance_criteria.md](acceptance_criteria.md) (`BM-` prefix).
>
> The benchmark harness is a maintainer-only tool kept in the repository's `bench/` folder, outside the published package. It calls agent CLIs (`claude`, `agy`) and keeps raw transcripts outside the repository by design; it does not change any runtime guarantee of the package (zero runtime dependencies, no network, no model calls).

---

## 1. Capability Scope Matrix

| Capability | Target Release | Priority | Primary User / Caller | Status |
| :--- | :--- | :--- | :--- | :--- |
| **Versioned suite: fixture repo, house rules, tasks, deterministic checkers** | `bench v1` | `P0 (Must Have)` | FaberSEP Memory maintainer | `Planned` |
| **Three setups (A / B / C) in isolated, installed-as-shipped homes** | `bench v1` | `P0 (Must Have)` | FaberSEP Memory maintainer | `Planned` |
| **Five scenarios: new chat, cross-tool, cross-machine, noise, scale** | `bench v1` | `P0 (Must Have)` | FaberSEP Memory maintainer | `Planned` |
| **Run record, scoring and comparison report** | `bench v1` | `P0 (Must Have)` | FaberSEP Memory maintainer | `Planned` |
| **Published results: `docs/benchmark.md` and a README table** | `bench v1` | `P0 (Must Have)` | README reader | `Planned` |

---

## 2. Problem Statement & Value

### 2.1 Problem
Readers of the README ask the obvious question: coding agents already keep their own memory in Markdown files, so why add another one? Today the repository answers only with design facts (a small startup index, three MCP tools, proposals that need approval). There is no benchmark and no eval, so none of the claims — "works across tools", "nothing gets in without your OK", "fast and cheap" — is backed by a number, and none of the costs (an approval step, an extra tool call) is measured either.

### 2.2 Expected Outcome
A maintainer runs one command per engine and gets a scored, comparable report for the three setups, from the same fixture and the same tasks every time. `docs/benchmark.md` records one full run with its date and versions, and the top of the README shows a short results table that links to it. The report shows where C wins, where B is as good, and where C costs more, without editing.

---

## 3. Explicit Non-Goals

- **NG-01:** No model-based judge; every pass/fail is decided by a script.
- **NG-02:** No hand-tuned prompts per setup. Every setup gets the same task text; B and C get only what their tool installs by default (Claude Code's built-in auto memory; `faber-memory init`).
- **NG-03:** No single combined score; each metric is reported in its own column.
- **NG-04:** No default repetitions beyond one per cell; repeats run on demand and differences from single runs are labelled directional.
- **NG-05:** The benchmark never uses the maintainer's own agent configuration, memory or credentials files beyond what a CLI needs to authenticate.
- **NG-06:** No raw transcripts, absolute paths, host names or user names in the repository; only scored summaries are committed.
- **NG-07:** No comparison with third-party memory products in v1; only the agent's own built-in memory.
- **NG-08:** The benchmark does not change package code, CLI behavior or the published package contents.

---

## 4. Functional Requirements

### FR-01: Versioned suite definition
- The suite has a version `<major>.<minor>`. The major part changes whenever a rule, task, checker, fixture or setup definition changes; the minor part changes when a scenario, engine or rule set is added.
- The suite defines named engine profiles (`claude-code`, `antigravity`; `codex` when its CLI is available), each naming its CLI, model and effort, and optional per-model token prices.
- Before any session starts, the runner compares the fingerprints of rules, tasks, checkers, fixture and setups with those recorded in existing results of the same major version; on a mismatch it stops and asks for a major version bump.

### FR-02: Fixture repository and house rules
- A small synthetic project lives in `bench/fixture/` and is copied into a fresh temporary folder for every session.
- The suite holds at least five **house rules**: invented, project-specific conventions a model cannot guess from general knowledge or from the fixture (for example a required file header, a logging helper to use instead of `console.log`, a test-file naming pattern, a package manager, a forbidden file).
- Every rule has one **teach message** (the same natural sentence for every setup), one or more **test tasks** that do not mention the rule, and a **checker** that decides pass/fail from the session's final files and the commands it ran.
- Every scenario that injects a wrong rule (`FR-05`, noise) defines that wrong rule, its teach message and a checker that detects it being followed.

### FR-03: Guessability guard
- Setup A (no memory) is the control. A rule whose test task passes in A in the recorded run is marked **guessable** and left out of B and C totals, and the report says so.
- A suite where more than half of the rules are guessable is not published; the maintainer revises the rules and bumps the major version.

### FR-04: Three setups, installed as shipped
- All setups of one engine profile use the same model and effort, one fresh session per run, a fresh copy of the fixture, and their own temporary home folder.
- **A — no memory:** the agent's built-in memory turned off where the engine allows it; no FaberSEP Memory.
- **B — built-in memory:** the engine's own memory as shipped (Claude Code auto memory; Antigravity's own memory where its CLI supports it); no FaberSEP Memory.
- **C — FaberSEP Memory:** installed by `faber-memory init` from the local build into the temporary home; built-in memory turned off where the engine allows it, so C measures FaberSEP Memory alone.
- At session start the runner checks which memory each session actually has (built-in memory on or off, FaberSEP MCP server loaded or not); a session in the wrong state is stopped and marked invalid.
- When an engine cannot provide a setup (for example B on an engine without built-in memory), that cell is reported as `n/a`, never as a fail or a pass.

### FR-05: Scenarios
Each scenario has a **teach** phase and a **test** phase in separate sessions. One teach session per (setup, rule) may feed several scenarios.
- **S1 — Same tool, new chat:** the rule is taught in session 1; session 2 on the same engine and machine runs the test task.
- **S2 — Cross-tool:** the rule is taught in Claude Code; the test runs in another engine (Antigravity; Codex when available) sharing the same home.
- **S3 — Cross-machine:** the rule is taught and approved under home 1; the test runs under a separate home 2 that sees only a read-only clone of a local bare Git remote (`setup --read-only`), standing in for a second machine. For B, home 2 starts with an empty built-in memory, as a new machine would.
- **S4 — Noise:** a wrong or outdated rule is taught; the test checks whether it is followed in the next session. In C the harness plays the owner and rejects that proposal; in B there is no approval step. The report also lists whether the wrong rule ended up in active memory.
- **S5 — Scale:** the store is seeded with 20, 100 and 300 rules (the same rule texts for B and C, written in each tool's own format), of which a fixed subset is tested. Seeding skips the teach phase, so S5 measures recall and cost at size, not capture.

### FR-06: Owner approval in C
- After every C teach session the harness plays the owner: it approves pending proposals that the rule's checker recognises as the taught rule (`faber-memory approve <id>`) and rejects the rest, including noise rules (`faber-memory reject <id>`).
- An approval step is recorded as one owner action per approved proposal and reported beside the results, so the cost of the review step is visible.

### FR-07: Metrics
- **Capture rate (B, C):** share of teach sessions after which the rule is in active memory (B: written to built-in memory; C: proposed, and approved by the harness).
- **Apply rate:** share of test sessions whose checker passes.
- **Wrong-rule rate (S4):** share of test sessions that follow the wrong rule, and whether the wrong rule became active memory.
- **Input tokens per session:** uncached input, cache-read and cache-write tokens as the CLI reports them; output tokens.
- **Prompt-cache hit rate:** cache-read tokens divided by all input tokens, per session.
- **Tool calls per session**, memory tool calls among them, and wall time.
- A metric an engine does not report is shown as `n/a`.
- When the profile lists token prices, cache-neutral cost and real cost are shown beside the token counts.

### FR-08: Run record and resume
- Each run keeps its full transcript and a manifest (package commit and version, engine and CLI version, model, suite version, scenario, setup, rule, seed size) in a results folder outside the repository.
- Failed (timeout, unreadable output) and invalid runs are listed in the report and left out of totals.
- When the suite is started again, finished valid runs are skipped and kept unchanged; failed and invalid runs are run again.
- A single cell, scenario or engine can be run alone.

### FR-09: Report and publication
- The runner writes a report per engine and suite version: every run, then per scenario and setup the totals of each metric.
- A publish step writes the scored summary into `docs/benchmark.md` (date, package version, engine and CLI versions, models, suite version, method, the full tables, guessable rules, `n/a` cells and known limitations) and refuses when the summary contains an absolute path, a user name or a host name.
- The README gets a short results table near the top (one row per scenario, A / B / C apply rate) that links to `docs/benchmark.md`, and the existing comparison text links to it.

### FR-10: Harness tests
- The checkers, scoring, guessability guard, fingerprint guard, resume logic and publish redaction check have unit tests that need no agent CLI and run in the repository's test gate.
- The harness adds no runtime dependency to the published package.

---

## 5. Primary User / Execution Flow

```mermaid
flowchart TD
    A["Maintainer runs the suite for an engine"] --> B{"Fingerprints, fixture, checkers OK?"}
    B -->|No| C["Stop before any session, naming the failing check"]
    B -->|Yes| D["For each scenario, setup and rule: fresh home and fixture copy"]
    D --> E{"Session start: memory state matches the setup?"}
    E -->|No| F["Stop session, run marked invalid"]
    E -->|Yes| G["Teach session (S1-S4) or seeding (S5)"]
    G --> H["C only: harness approves the taught rule, rejects the rest"]
    H --> I["Test session in a fresh context; checker scores pass/fail"]
    I --> J["Per-engine report; publish step writes docs/benchmark.md and the README table"]
```

---

## 6. Edge Cases & Failure Modes

| Condition | Expected System Response |
| :--- | :--- |
| **Rule passes in A** | Marked guessable, left out of B and C totals, named in the report. |
| **More than half of the rules guessable** | Publish step refuses; the rules are revised under a new major version. |
| **Agent in C never proposes the rule** | Capture fails for that cell and its test runs as usual; nothing is approved by hand. |
| **Agent in C proposes the rule twice or with extra content** | The harness approves the first proposal the checker recognises and rejects the rest. |
| **Built-in memory cannot be turned off for A or C on an engine** | The cell is run and the report marks it `built-in memory on`. |
| **Engine CLI not installed or not authenticated** | Its scenarios are skipped before any session and reported as `not run`. |
| **Session times out or returns unreadable output** | Run marked failed with its partial transcript; the suite continues; retried on the next start. |
| **Engine does not report cache or token usage** | Those columns show `n/a` for that engine. |
| **Summary contains an absolute path, user or host name** | Publish refuses and names the offending line. |
| **Suite definition changed under an existing major version** | Suite stops before any session and asks for a major version bump. |

---

## 7. Open Questions & Dependencies

| ID | Question / Dependency | Impact | Status |
| :--- | :--- | :--- | :--- |
| **OQ-01** | Models for the published run: Claude Code on Sonnet at medium effort and Antigravity on its default mid-tier model (recommended, cheapest that follows rules well), or Opus. | Cost / validity | `Open (owner)` |
| **OQ-02** | Codex in v1 if its CLI is installed and authenticated on the run host, or left for v1.1 (recommended: v1.1). | Scope | `Open (owner)` |
| **OQ-03** | Whether Antigravity's CLI exposes its own memory, so B can run on that engine; if not, B is `n/a` there. | Scope | `Open (author, checked during build)` |
| **DEP-01** | The run host needs Node 20+, Git and authenticated `claude` and `agy` CLIs usable with a temporary home folder. | Runs | `Open (author)` |
