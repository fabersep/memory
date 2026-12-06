# Benchmark results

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

## Protocol v2 pilot (0.8.0)

The first v2 attempt was prepared on 2026-12-06 with Codex CLI 0.173.0, `gpt-6-luna` at Standard speed and low effort, and the published `@fabersep/memory@0.8.0` package. The harness recorded protocol approval dated 2026-12-05. Package provenance, version and component loading passed. The deterministic offline scenario preflight passed 17/17 cells with zero model sessions.

The required offline wire check failed before the live pilot began. On the A setup, the harness treated an empty Markdown string as present because an empty string always matches `request.includes("")`; it reported `Codex offline request layout mismatch for A`. The pilot stopped as required. No live sessions ran, no model tokens were used, no tree was built with a model, and no task or scale reachability result was measured. A defect was opened for the harness. No product defect was observed.

| Live pilot cells | Outcome |
| --- | --- |
| S-new-chat, S-scale flat, S-spaces at 300 rules, C and A core cells | Unstarted: wire check failed before measurement |
| S-new-chat, S-spaces and S-noise at 300 rules, B2; S-scale flat at 300 rules, B2; S-scale tree at 300 rules, C | Unstarted: wire check failed before measurement |
| S-noise at 300 rules, C, B2 and A | Unstarted: wire check failed before measurement |
| S-scale, S-new-chat, S-spaces and S-noise at 20 rules, C, B2 and A | Unstarted: wire check failed before measurement |

All live cells are unstarted; there are no failed, invalid or unavailable live cells. Scale strata and flat-versus-tree reachability are unmeasured. Task usage and tree-build usage are both zero sessions. Codex built-in memory was unavailable because native seeding and retrieval could not be verified.

## Same agent, fresh chat

Historical S1 runs from 2026-12-02 and 2026-12-03 used Claude Code 2.1.332, Haiku at medium effort and suite 1.0. Entries show successful rule applications out of valid test sessions.

| S1 run | No memory | Built-in memory | Instruction file | FaberSEP Memory |
| --- | ---: | ---: | ---: | ---: |
| Explicit, three repeats per rule | 0/15 | 15/15 | 5/15 | 15/15 |
| Implicit, three repeats per rule | — | 13/15 | 0/15 | 10/15 |
| Implicit, FaberSEP-only rerun after startup-index change | — | — | — | 13/15 |

Five synthetic rules were tested per setup. The explicit stage reused the first repeat from the pilot. Its manifests reported package versions 0.4.0 for the reused cells and 0.5.0 for the other two repeats. Both implicit runs reported 0.5.0 at their respective source revisions. A dash indicates that the setup was outside that run. The no-memory control did not apply any rule. The instruction-file setup measured both capturing the taught rule and applying it in a fresh session, so its score includes capture misses.

Cross-tool and cross-machine portability and wrong-rule handling are still pending.
