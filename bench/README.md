# Benchmark harness

Maintainer-only tool for feature [05-benchmark](../docs/features/05-benchmark/prd.md). It is not part of the published package.

It compares four setups on the same tasks: **A** no memory, **B** the engine's built-in memory, **B2** a repository instruction file (`AGENTS.md` / `CLAUDE.md`), **C** FaberSEP Memory (this repository's local build). Every pass/fail is decided by a script (`checks.ts`); no model judges.

## Run

```bash
npm run build
node dist/bench/run.js                 # the pilot stage: S1, explicit teach, claude-code, every setup
node dist/bench/run.js --only C/R1     # one cell
node dist/bench/run.js --dry           # list the cells that would run
```

- Results go outside the repository: `--results <dir>`, `FABER_BENCH_RESULTS`, or `~/.faber/bench/memory` by default. Raw transcripts stay there and are never committed.
- Every session runs in its own temporary home with a fresh copy of `bench/fixture/`; the maintainer's own agent configuration is never used. On macOS the login keychain is linked so the CLI can authenticate; on Linux `~/.claude/.credentials.json` is linked.
- Real-home guard: sessions are denied file-tool writes under the real home (`USER` stays for the keychain login); the runner snapshots the real agent instruction files before every cell and, if a cell changed one, restores it, keeps the changed copy under the run's `real-home-after/`, marks the run invalid and stops.
- Finished valid runs are kept; starting again reruns only failed and invalid runs.
- Changing a rule, task, checker, matcher, setup, profile or the fixture under the same major version stops the run; bump `SUITE_VERSION`.
- The runner stops after each stage. Read the report before starting the next stage, so a harness or rule defect is fixed after a small pilot instead of a full run.

## Files

| File | What it holds |
| :--- | :--- |
| `suite.ts` | Suite version, profiles, setups, house rules, stages, fingerprints |
| `checks.ts` | Task checkers and memory matchers |
| `score.ts` | Metrics, memory-state guard, totals, report, privacy check |
| `run.ts` | Runner: homes, fixture, sessions, owner steps, resume |
| `guard.ts` | Real-home guard: snapshot, restore, deny rules |
| `fixture/` | The small project every session works on |

## Measure memory payload as the rule store grows

```bash
npm run build
node dist/bench/scale.js
```

The component benchmark compiles temporary Git stores at 20, 100 and 300 rules, calls the production MCP handlers and prints a Markdown table. It compares full-file startup payload with FaberSEP's index and tool overhead, and reports search ranks and estimated payload for one lookup. It runs without a model account. See the [recorded results](../docs/benchmark.md).

## Check the Codex scale pilot offline

```bash
npm run build
node dist/bench/codex-pilot.js
node dist/bench/codex-pilot.js --wire-check
```

The preflight builds isolated Codex homes and workspaces for A, B2 and C at 20 and 300 rules. It checks task scoring, rule placement, available CLI configuration, retrieval from the synthetic FaberSEP store, and startup payload estimates. The optional wire check captures Codex's first prepared request on a loopback-only endpoint. It records the model and effort, verifies instruction placement and records whether the request exposes the FaberSEP tools. Neither command contacts a model provider.

The B layout is unavailable until its native memory can be seeded and verified. Follow the [benchmark evidence requirements](../docs/features/08-benchmark-evidence/prd.md) for the live pilot and report pilot results separately from confirmation.

For an authorized pilot on an existing ChatGPT subscription with paid credits and automatic reload disabled, run:

```bash
node dist/bench/codex-pilot.js --live-included --confirm-no-paid-credits-or-auto-reload
```

The runner uses 18 reserved session slots and a 15-minute deadline, counts interrupted attempts against the reservation, limits each session to 45 seconds, and stops on provider limits. It starts with complete task comparisons at 300 rules. It stages the CLI's file-based ChatGPT login inside each temporary Codex home and restricts agent filesystem access to the synthetic workspace, store, and required runtime files. Raw events and artifacts stay in the private results directory printed by the runner.
