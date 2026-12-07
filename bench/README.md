# Benchmark harness

The [Benchmark Evidence protocol](../docs/features/08-benchmark-evidence/prd.md) compares A (no memory), B (Codex built-in memory), B2 (repository instructions), and C (FaberSEP Memory). Codex native memory is reported as unavailable until its seeding and retrieval can be verified.

## Offline preflight

```bash
npm run build
prefix="$(mktemp -d)"
npm install --prefix "$prefix" --ignore-scripts --no-save --package-lock=false @fabersep/memory@0.10.0
node dist/bench/codex-pilot.js --package-prefix "$prefix"
```

This verifies package provenance (default `0.10.0`, or pass `--version <semver>` for another published release), deterministic scenario scoring, owner approval of synthetic proposals, and project space controls. It calls the installed package and Codex CLI configuration inspection commands without a model session. The optional `--wire-check` captures a prepared request on a loopback endpoint without forwarding it.

## Authorized protocol v2 pilot and full run

After the harness change is merged, use the pinned installation with `--live` for the 30-session pilot or `--full --live` for the 80-session full matrix (20, 100, 300, and supplementary 1,000 rules, with separate trees at 100, 300, and 1,000 rules). At 20 rules, all 20 entries use the default `l0: line` (no artificially forced `l0: none` targets) so progressive L0 expansion is measured directly against B2; 100, 300, and 1,000 rules keep five `l0: none` search-only targets. To rerun only specific affected cells or blocks without repeating already-passing cells, pass `--only <selector,...>` (repeatable; accepts exact cell IDs such as `S-scale-300-C-tree`, scenario-size blocks such as `S-scale-20` or `S-scale-1000`, scenario names, sizes, or `tree`). For example, `--full --only S-scale-20,S-scale-100-C-tree,S-scale-300-C-tree,S-scale-1000` runs the 20-rule scale block, the 100/300/1,000 tree builds with `C-tree`, and the 1,000-rule scale block while skipping 300-rule flat cells. The runner uses a fresh Codex conversation for each session with GPT-6 Luna at Standard speed and low effort. The core block starts with C's new-chat, 300-rule flat scale and spaces cells, followed by their A controls. A core C cell that does not pass, any invalid session, or a defect stops the run; a valid failed A control is the expected no-memory measurement and does not. After the core passes, the runner builds and approves each required tree and runs further matched blocks. The 300-rule blocks take priority, followed by the 100-rule scale comparison (in `--full`), the 20-rule blocks, and the supplementary 1,000-rule scale comparison (in `--full`). A matched block starts only if its sessions fit within the stage ceiling (`30` for pilot, `80` for full). Teaching, follow-up, build, and interrupted sessions each use one slot. Trees are built through the product pipeline (`faber-memory tree build` with a 60-second Codex session per model call): every model call is one session, a block that needs a tree reserves its grouping batches plus one merge and two spare slots, and the run records each tree build's calls, token totals (input, cache-read, uncached input, output), coverage and wall time in `summary.json`. `usage.md` lists every task session's tokens, with uncached input tokens shown as `n/a` when Codex did not report them.

Private outputs are stored in the user's private benchmark directory. Each stage's `sessions/` folder holds the append-only session reservations shared by every invocation of that stage. Each invocation writes its manifest, raw events and artifacts, per-cell scores and summary to a new `run-<n>/` directory, so a rerun after a fix never overwrites an earlier attempt. Record matched correctness and token usage together when publishing. Treat an unavailable tree partner as unpaired, and report differing reachability strata separately. Keep tree-build usage separate from task usage.

The guard saves its snapshot and unfinished-session marker before each session. It restores a change detected during a session and stops the stage, preserving the changed content as private evidence. If a run is interrupted, startup reconciliation records both copies and stops for the owner. The owner can inspect the private recovery directory and clear the marker after review. The previous run directory and reservations must be preserved. An affected matched block is rerun on the fixed version under the same authorization and its remaining session allowance.

## Historical harness

`node dist/bench/run.js --dry` lists the archived S1 suite. `node dist/bench/scale.js` runs the local-build component measurements without agent sessions. The historical measurements and any v2 results are reported in [Benchmark results](../docs/benchmark.md).
