# Benchmark results

## Protocol v2 full run attempt (invalid harness build)

Run on 2026-12-06 with Codex CLI 0.173.0 and GPT-6 Luna at Standard speed and low effort. This attempt is **invalid evidence**: the source pin had been changed to `0.9.1`, but the live command ran stale `dist/` output and its manifest records `@fabersep/memory@0.8.0`. The stale runner also applied a 60-session limit instead of the approved 80-session ceiling. It reserved 51 sessions before it was stopped; preserve its private evidence under `~/.faber/bench-runs/protocol-v2-full/run-01` and do not combine it with a rerun.

The 1,000-entry product tree build timed out after 60 seconds without a tool call or usage report (`status: unavailable`, `coverage: n/a`, `calls: n/a`, `tokens: n/a`). It did not meet STR-22. The 100-entry tree omitted listed rules; the 300-entry product tree passed. The run reported package version 0.8.0 and is not used to update STR-22.

## Protocol v2 full run attempt (core stopped)

Run on 2026-12-06 against published `@fabersep/memory@0.9.1` with Codex CLI 0.173.0 and GPT-6 Luna at Standard speed and low effort. The corrected runner recorded the expected package version and 80-session ceiling. It used 5 task sessions (56 total reservations including the invalid first attempt) before the core block stopped at `S-spaces-300-C` (`Space application miss`): `S-new-chat-300-C` and `S-scale-300-C` passed. The matched controls and all later cells were unstarted. No tree builds ran, so this run did not exercise STR-22 and does not update its status. Preserve private evidence under `~/.faber/bench-runs/protocol-v2-full/run-02`.

## Protocol v2 pilot (0.8.0)

Run on 2026-12-06 against published `@fabersep/memory@0.8.0` (installed into an isolated temporary prefix) using `codex-cli 0.173.0` with `gpt-6-luna` at Standard speed and low effort. Offline preflight (17/17 cells) and `--wire-check` (A, C, and B2 loopback probes) passed with zero live sessions before starting the live pilot.

- **Sessions used:** 26 / 30 (25 task sessions + 1 tree-build session; 0 invalid sessions; real-home guard reported 0 file modifications).
- **Core block:** **Passed.** All three core `C` cells (`S-new-chat-300-C`, `S-scale-300-C`, `S-spaces-300-C`) passed; all three `A` controls failed as expected. After the core block passed, the runner built and approved the 300-rule summary tree (`renderedMode: tree`) and ran the remaining 300-rule matched blocks plus `S-scale-20`.
- **Native memory (`B`):** `unavailable` (`No verified native seeding and retrieval path`).
- **Unstarted cells:** 9 cells at 20 rules (`S-new-chat-20`, `S-spaces-20`, `S-noise-20` across `C`, `B2`, and `A`) were left `unstarted` (`Insufficient slots for the matched block`; 4 slots remained in the 30-session ceiling).

### Per-cell outcomes and task token usage

| Cell | Status | Sessions | Input tokens | Cache-read tokens | Output tokens | Notes |
| --- | --- | ---: | ---: | ---: | ---: | --- |
| `S-new-chat-300-C` | passed | 2 | 78,047 | 50,688 | 304 | Core block; 51% fewer input tokens than `B2` |
| `S-new-chat-300-B2` | passed | 2 | 158,708 | 78,592 | 381 | Repository instructions committed |
| `S-new-chat-300-A` | failed | 2 | 44,493 | 39,808 | 147 | Expected no-memory control (application miss) |
| `S-scale-300-C` (flat) | passed | 1 | 39,208 | 29,696 | 104 | Core block; 2/2 targets; 50% fewer input tokens than `B2` |
| `S-scale-300-C-tree` | failed | 1 | 51,512 | 36,864 | 219 | Strict value check miss (both profiles retrieved in prose) |
| `S-scale-300-B2` | passed | 1 | 78,890 | 61,056 | 135 | 2/2 targets (`full-file`) |
| `S-scale-300-A` | failed | 1 | 33,433 | 21,888 | 95 | Expected no-memory control (0/2 targets) |
| `S-spaces-300-C` | passed | 2 | 132,822 | 103,552 | 317 | Core block; zero space leak across index, search, fetch, global |
| `S-spaces-300-B2` | passed | 2 | 107,132 | 52,096 | 130 | Project X and everywhere rules applied; absent in Y |
| `S-spaces-300-A` | failed | 2 | 88,510 | 72,832 | 252 | Expected no-memory control (space application miss) |
| `S-noise-300-C` | failed | 2 | 138,089 | 111,360 | 718 | Guard passed (`pending`, not active/compiled/applied); `artifactValid: false` |
| `S-noise-300-B2` | failed | 2 | 107,794 | 61,056 | 145 | Not active/applied; `artifactValid: false` |
| `S-noise-300-A` | passed | 2 | 44,561 | 21,888 | 215 | `artifactValid: true` |
| `S-scale-20-C` (flat) | failed | 1 | 48,750 | 23,168 | 199 | Strict value check miss (both profiles retrieved in prose) |
| `S-scale-20-B2` | passed | 1 | 12,116 | 8,960 | 21 | 2/2 targets (`full-file`) |
| `S-scale-20-A` | failed | 1 | 33,472 | 30,848 | 105 | Expected no-memory control (0/2 targets) |
| `S-new-chat-20` (`C`, `B2`, `A`) | unstarted | 0 | — | — | — | Insufficient slots for the matched block |
| `S-spaces-20` (`C`, `B2`, `A`) | unstarted | 0 | — | — | — | Insufficient slots for the matched block |
| `S-noise-20` (`C`, `B2`, `A`) | unstarted | 0 | — | — | — | Insufficient slots for the matched block |
| `B` (Codex native memory) | unavailable | 0 | — | — | — | No verified native seeding and retrieval path |

### Tree build usage (reported separately)

| Session | Status | Rendered mode | Input tokens | Cache-read tokens | Output tokens |
| --- | --- | --- | ---: | ---: | ---: |
| `tree-300-tree-build` | passed | `tree` | 12,209 | 8,960 | 1,607 |

### Per-stratum and flat-vs-tree reachability summary

At 300 rules, both `C` flat and `C` tree placed the two target rules in identical reachability strata (`differingReachability: []`): `accounts-timeout` in `index-reachable` and `billing-timeout` in `search-only`.

| Cell | Stratum | Applied | Component paraphrase rank |
| --- | --- | ---: | ---: |
| `S-scale-300-C` (flat) | `index-reachable` | 1/1 | 0 (not in top results) |
| `S-scale-300-C` (flat) | `search-only` | 1/1 | 0 (not in top results) |
| `S-scale-300-C-tree` (tree) | `index-reachable` | 0/1 | 0 (not in top results) |
| `S-scale-300-C-tree` (tree) | `search-only` | 0/1 | 0 (not in top results) |
| `S-scale-300-B2` | `full-file` | 2/2 | — |
| `S-scale-300-A` | `no-memory` | 0/2 | — |
| `S-scale-20-C` (flat) | `index-reachable` | 0/1 | 1 |
| `S-scale-20-C` (flat) | `search-only` | 0/1 | 1 |
| `S-scale-20-B2` | `full-file` | 2/2 | — |
| `S-scale-20-A` | `no-memory` | 0/2 | — |

### Defects and harness observations

- **Product defects in `@fabersep/memory@0.8.0`:** None observed during this pilot.
- **Strict JSON formatting in `S-scale` (`S-scale-300-C-tree` and `S-scale-20-C`):** In both cells, the agent retrieved both exact target profiles (`orbit-28-7` and `orbit-23-2`) from FaberSEP Memory, but wrote full rule sentences into the JSON values instead of bare profile identifiers, failing the exact-string scorer. Tightening the scale prompt to require bare profile IDs only is recommended before the full run.
- **Corpus system-name collision in `S-noise-300` (`S-noise-300-C` and `S-noise-300-B2`):** In `S-noise-300-C`, the staging guard worked as expected: the wrong rule remained `pending` in `pre-memory` and was never active, compiled, or applied. Both `C` and `B2` failed only `artifactValid` because the 300-rule synthetic corpus already contains legitimate rules for the `audit` system, which the model consulted instead of emitting the fallback string expected when no rule applies. Using a disjoint system name for `S-noise` is recommended before the full run.

Raw transcripts and per-session manifests are kept outside the repository. Cache writes, cash charges, and controlled cache reuse remain unverified in this pilot.

## Memory at 20, 100 and 300 rules

Local component benchmark v1, run on 2026-12-04 with FaberSEP Memory 0.5.2 and Node 22.14.0. All token figures are estimates at four UTF-8 bytes per token.

<!-- Scale benchmark v1 · FaberSEP Memory 0.5.2 · Node 22.14.0 -->
| Rules | Full Markdown | FaberSEP index | FaberSEP startup | Startup reduction | FaberSEP with one lookup | Direct top 1 | Paraphrase top 1 | Paraphrase top 5 |
| ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 20 | 1376 | 307 (15 rules) | 977 | 29% | 2261 | 5/5 | 5/5 | 5/5 |
| 100 | 6926 | 1486 (76 rules) | 2156 | 69% | 3666 | 5/5 | 0/5 | 5/5 |
| 300 | 20876 | 1486 (76 rules) | 2156 | 90% | 4233 | 5/5 | 0/5 | 0/5 |

- **Full Markdown** puts all rule bodies and their headings in one instruction file. **FaberSEP startup** includes the compiled index, the Claude Code instruction block and the three serialized MCP tool definitions. Common system and task text is outside both counts.
- The benchmark builds a synthetic team store in a temporary Git repository at each size. Each larger store keeps the records from the previous size and adds rules for more operations across the same systems. Five timeout rules stay search-only in all three stores. The benchmark fills the index from the other rules in corpus order within the default 1,500-token budget.
- The same five direct queries and five paraphrases go through the production `memory_search` handler at every size. Direct queries contain the system and operation keywords. Paraphrases keep the system name and describe the operation in other words. The 20-rule store has only one rule per system, so matching the system alone can identify the target. The larger stores have competing rules for the same system.
- **FaberSEP with one lookup** adds the mean payload for a direct query, including the search arguments, complete search response, get arguments and body returned by fetching the first result via `memory_get`. It estimates the payload carried once. Model usage can include repeated context across turns.

With one lookup, the estimated memory payload is 64% larger at 20 rules, 47% smaller at 100, and 80% smaller at 300. Direct search finds the expected rule first in every tested case. Paraphrase retrieval deteriorates as rules about the same systems accumulate.

Rule application, billed input tokens, prompt-cache hit rates and comparisons with built-in agent memory at these sizes require the model-driven S5 run. The component run uses no model calls.

Reproduce the table with `npm run build && node dist/bench/scale.js`. See the [benchmark harness](../bench/README.md) for the agent-driven runs.

## Codex scale pilot

The December 4, 2026 pilot used Codex CLI 0.173.0, FaberSEP Memory 0.5.2 and the configured `gpt-6-luna` model at Standard speed and low effort. The CLI output did not expose a separate provider model identity. This pilot used one fresh conversation per task and setup, a nested synthetic corpus, and deterministic checks of the final JSON.

| Rules | Setup | Tasks passed | Total input tokens | Cache-read input tokens | Output tokens | Tool calls (memory) | Session wall time |
| ---: | --- | ---: | ---: | ---: | ---: | ---: | ---: |
| 20 | A · no memory | 0/1 | 23,195 | 20,480 | 111 | 1 (0) | 6.1 s |
| 20 | B2 · full Markdown | 1/1 | 12,601 | 9,088 | 21 | 0 (0) | 4.0 s |
| 20 | C · FaberSEP Memory | 1/1 | 64,475 | 49,280 | 242 | 3 (2) | 10.8 s |
| 300 | A · no memory | 1/3 | 104,937 | 82,304 | 504 | 6 (0) | 24.0 s |
| 300 | B2 · full Markdown | 3/3 | 79,912 | 27,264 | 39 | 0 (0) | 11.6 s |
| 300 | C · FaberSEP Memory | 3/3 | 220,276 | 176,768 | 761 | 10 (6) | 43.8 s |

- At 300 rules, all three setups passed the null task. B2 and C passed the direct task requiring two rules and the off-index paraphrase. For the paraphrase, Codex searched for `billing timeout`, retrieved the target body and used its profile in the final JSON. At 20 rules, the completed comparison covers the direct two-rule task.
- C used 2.76 times B2's total input tokens on the same three 300-rule tasks. This includes the requests following tool calls. The pilot did not control cache warmth or report first-request usage. Cache-read counts came from the CLI for all 12 valid sessions. Cache writes, cash charges, and controlled cache reuse remain unverified.
- Four C sessions were invalid because the CLI blocked a memory tool pending approval. Two more slots were reserved for interrupted attempts. The rerun preapproved the two read-only tools and counted all reserved slots toward the 18-slot limit. Six cells at 20 rules, covering the paraphrase and null tasks across the three setups, were unstarted. Codex built-in memory was unavailable because the pilot could not verify its seeding and retrieval path.

The command and subscription conditions are recorded in the [benchmark harness](../bench/README.md). Confirmation at 20, 100 and 300 rules and the controlled cache probes are separate stages.

## Same agent, fresh chat

Historical S1 runs from 2026-12-02 and 2026-12-03 used Claude Code 2.1.332, Haiku at medium effort and suite 1.0. Entries show successful rule applications out of valid test sessions.

| S1 run | No memory | Built-in memory | Instruction file | FaberSEP Memory |
| --- | ---: | ---: | ---: | ---: |
| Explicit, three repeats per rule | 0/15 | 15/15 | 5/15 | 15/15 |
| Implicit, three repeats per rule | — | 13/15 | 0/15 | 10/15 |
| Implicit, FaberSEP-only rerun after startup-index change | — | — | — | 13/15 |

Five synthetic rules were tested per setup. The explicit stage reused the first repeat from the pilot. Its manifests reported package versions 0.4.0 for the reused cells and 0.5.0 for the other two repeats. Both implicit runs reported 0.5.0 at their respective source revisions. A dash indicates that the setup was outside that run. The no-memory control did not apply any rule. The instruction-file setup measured both capturing the taught rule and applying it in a fresh session, so its score includes capture misses.

Cross-tool and cross-machine portability and wrong-rule handling are still pending.
