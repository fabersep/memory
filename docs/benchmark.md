# Benchmark results

We measured one simple thing: when an AI coding agent needs a few of your rules to do a task, **does it get them right, and what does that cost** as your memory grows from 20 to 1,000 rules?

## In short

- **Without memory, the agent gets it wrong.** With no memory, the agent answered the task wrong at every size, often after spending more tokens looking around. Every setup with memory answered it correctly.
- **FaberSEP Memory keeps the cost flat as your rules grow.** From 100 to 1,000 rules its cost per task barely moved. One big rules file grew to 3.7x that cost at 300 rules and no longer fit into Codex at 1,000.
- **It is cheaper than Claude Code's own memory from 100 rules up.** Both answered correctly at every size; Claude Code's built-in memory cost about 1.4x as much (1.4x to 1.8x across our runs).
- **With a small memory, it makes no difference.** At 20 rules a plain file, Claude Code's memory and FaberSEP Memory all cost about the same.

<p align="center">
  <img src="assets/benchmark-cost-codex.svg" alt="Cost per task with Codex, relative to FaberSEP Memory (1x): at 20 rules one big rules file costs 1.0x, at 100 rules 1.3x to 2.5x (depending on the cache), at 300 rules 3.7x, and at 1,000 rules it does not fit. Both answered correctly." width="720">
</p>

<p align="center">
  <img src="assets/benchmark-cost-claude.svg" alt="Cost per task with Claude Code, relative to FaberSEP Memory (1x): Claude Code's own memory costs 1.0x at 20 rules and 1.4x at 100, 300 and 1,000 rules. Both answered correctly." width="720">
</p>

| Rules | No memory | One big rules file (Codex) | Claude Code's own memory | FaberSEP Memory |
| ---: | --- | --- | --- | --- |
| 20 | wrong | right · 1.0x | right · 1.0x | right · **1x** |
| 100 | wrong | right · 1.3x–2.5x | right · 1.4x | right · **1x** |
| 300 | wrong | right · 3.7x | right · 1.4x | right · **1x** |
| 1,000 | wrong | does not fit | right · 1.4x | right · **1x** |

Each cost is relative to FaberSEP Memory on the same agent: the "one big rules file" column comes from Codex runs, the "Claude Code's own memory" column from Claude Code runs. Results are for FaberSEP Memory 0.12.0.

## Common questions

### What exactly did you test?

We filled a memory with made-up but realistic team rules, such as *"For billing timeout, use configuration profile orbit-23-2"*, at 20, 100, 300 and 1,000 rules. Then we opened a fresh chat and gave the agent one small task that needs two of those rules: *set the accounts timeout policy and the policy for billing requests that take too long*. The answer is only right if both profile IDs are exactly right. The second rule is asked for in other words than the rule uses, so the agent has to find it, not just match a keyword.

Every chat starts from nothing, as a new chat does for you. We measured whether the answer was right and how many tokens the chat used.

### Why not just keep all my rules in one `AGENTS.md` or `CLAUDE.md` file?

For a short list you can, and it costs the same. The problem is that the agent reads the whole file in every chat, whether it needs one rule or none. At 100 rules that file cost Codex between 1.3x and 2.5x as much per task as FaberSEP Memory (depending on the cache; see [Detailed results](#codex-cost-index-per-setup)), at 300 rules 3.7x, and at 1,000 rules it was larger than Codex accepts for instruction files at all. FaberSEP Memory gives the agent a short index at the start and lets it fetch only the rules it needs, so the cost stays nearly the same as the memory grows.

### Why not use my agent's built-in memory?

Two reasons: cost, and sharing.

On cost, we tested Claude Code's own memory (its `MEMORY.md` index and one file per memory) with the same rules and the same task. Both answered correctly at every size. From 100 rules up, Claude Code's memory cost about 1.4x as much as FaberSEP Memory. Claude Code only loads the first ~200 lines of its memory index, so at 300 and 1,000 rules most rules are not in front of the agent; in a second run we put the two needed rules below that line. Claude Code still found them by searching its memory folder with shell commands, at 1.4x to 1.8x the cost.

On sharing, which matters more: a built-in memory belongs to one tool, one person and one machine. FaberSEP Memory is one memory that Claude Code, Codex, Antigravity, Cursor and Claude Desktop all read, on every machine, and that a team can share. See [Why FaberSEP Memory?](why-faber-memory.md).

### Does FaberSEP Memory give more correct answers?

In this task, every setup that had the rules in some form answered correctly; only the agent without memory failed. So the difference we measured is cost, not accuracy. Earlier runs on other tasks (a rule taught in one chat and used in the next, rules that apply only in some projects, a wrong rule that should wait for approval) are in [Run history](#run-history).

### When is it not worth it?

With a small memory (around 20 rules), a plain instruction file costs the same and is simpler. If you use one tool on one machine and are happy with its memory, you don't need FaberSEP Memory for cost reasons either.

### What does "cost" mean here? Is it real money?

It is a token measure that follows how providers bill. Agents re-read the same start of a chat many times; providers serve those repeated tokens from a cache and charge about a tenth of the normal price for them (some charge a twentieth). We count every new token as 1 and every cache-read token as 0.1, add them up, and compare the result with FaberSEP Memory's on the same agent (1x). For Claude Code we also recorded its own price estimate at API prices; it gives the same picture (1.4x to 1.6x). If you pay through a subscription, the same tokens count against your usage limits instead.

### Which tools and models did you use?

Codex with `gpt-6-luna` at low effort, and Claude Code with Claude Haiku 5.5 at low effort: the cheapest models at their lowest effort, so the numbers show what the memory does rather than what a strong model can work around. Each setup runs in its own temporary home with no other plugins, instructions or memory.

### How reliable are these numbers?

They are honest but small. Keep in mind:

- **One session per result.** A single chat can vary; in an earlier version, one big rules file at 100 rules used 53K tokens on one day and 16K on another. Read the shape of the results, not the second decimal.
- **Made-up rules.** The rules follow a regular pattern, and their file names match their subject, which makes them easy to search for.
- **One task.** It needs two rules out of many. Tasks that need many rules at once may behave differently.
- **No direct comparison across agents.** Claude Code starts every chat with a larger system prompt than Codex, so compare each agent's bars with each other, not Codex numbers with Claude numbers.
- **Not a bill.** The cost index is a token measure, not an invoice.

### Can I run it myself?

Yes. The harness, the made-up rules and the answer check are in the repository; see the [benchmark harness](../bench/README.md). It needs Codex or Claude Code signed in on your machine, and it never touches your real agent settings: each chat runs in a temporary home, and a guard restores and stops the run if anything in your real home changes.

## How the test works

**Setups.** Every size is run with up to four setups, on the same rules and the same task:

| Setup | What the agent has |
| --- | --- |
| **A** · No memory | Nothing. Shows what the agent does without the rules. |
| **B** · The agent's own memory | The rules in Claude Code's auto memory: one Markdown file per rule and a `MEMORY.md` index with one line per rule (Claude Code only). |
| **B2** · One big rules file | Every rule in one `AGENTS.md` file in the project. |
| **C** · FaberSEP Memory | The rules in a FaberSEP Memory space, connected as `faber-memory init` connects it: a short startup index plus the `memory_search` and `memory_get` tools. |

**Rules and task.** The made-up store covers 20 systems (billing, accounts, search, ...) and many operations (timeout, retry, rollback, ...); each rule names a configuration profile ID. Larger stores keep every rule of the smaller ones and add more operations for the same systems, so the right rule has more and more similar neighbours. In FaberSEP Memory, five timeout rules, including the billing one, are left out of the startup index on purpose (search-only), so the agent must search for one of the two rules it needs.

**Fair setup.** Before any paid session, the harness checks each setup offline with a synthetic answer and, for Codex and Claude Code, captures the first request on a local receiver that forwards nothing, to confirm what the model would actually see: for example, that Claude Code's memory index reaches the model and stops after about 200 lines.

**Scoring.** The answer must be a JSON object with exactly the two expected profile IDs. A single code fence around the JSON is accepted; anything else is wrong.

**Cost index.** Per task: uncached input tokens (cache writes included) + 0.1 x cache-read input tokens, divided by the same value for FaberSEP Memory on the same agent and size. Output tokens are a few hundred per task and are left out.

## Detailed results (0.12.0)

### Codex: cost index per setup

Computed from the per-cell table in [the Codex run below](#codex-protocol-v2-targeted-run-0120): uncached input + 0.1 x cache-read input, relative to FaberSEP Memory (C).

| Rules | A · No memory | B2 · One big rules file | C · FaberSEP Memory |
| ---: | ---: | ---: | ---: |
| 20 | 31,477 (7.5x) · wrong | 4,078 (0.97x) · right | 4,225 (1x) · right |
| 100 | 9,184 (1.4x) · wrong | 16,124 (2.5x) · right | 6,374 (1x) · right |
| 300 | 40,936 (6.4x) · wrong | 23,793 (3.7x) · right | 6,426 (1x) · right |
| 1,000 | 5,670 (0.9x) · wrong | does not fit (Codex instruction size cap) | 6,382 (1x) · right |

The 100-rule B2 session read nothing from the cache, so all its 16,124 input tokens count in full. The 20-rule B2 session read its first ~9,000 tokens from the cache; with the same cache hits, the 100-rule session would be about 1.3x instead of 2.5x. Treat 100 rules as roughly where a big rules file starts to cost more, and 300 rules as clearly more.

### Claude Code with its own memory (setup B)

Run on 2026-12-08 against published `@fabersep/memory@0.12.0` (installed into an isolated temporary prefix) using Claude Code 2.1.337 on Linux with `claude-haiku-5-5` at `low` effort (feature 14 FR-07). Command: `--engine claude --live` (the default plan: `C` and `B` at 20, 100, 300 and 1,000 rules). The offline preflight and the loopback wire check passed for all eight cells before any model session: `B` sessions carried 20 and 100 native index lines at 20 and 100 rules and about 200 at 300 and 1,000 rules (Claude Code cuts its memory index there) and no rule body; `C` sessions carried the FaberSEP Memory index and its three tools (deferred behind ToolSearch).

- **Sessions used:** 8 / 30 (8 valid task sessions; 0 invalid sessions; `stopped: null`).
- **Setup B** is Claude Code's own auto memory, seeded per session: one Markdown file per rule and one `MEMORY.md` index line per rule, oldest rule first. Both target rules are on index lines 1–20 at every size, so every `B` target is `index-reachable`; in `C`, `billing-timeout` stays search-only at 100, 300 and 1,000 rules. This placement favors `B`.
- **Correctness:** all eight cells applied both targets. Two answers (`S-scale-20-B`, `S-scale-300-C`) wrapped the correct JSON in one Markdown code fence and were first recorded as application misses; the answer check now accepts a single wrapping fence for every engine, and both were rescored as passed from the saved answers (`rescore.json`). No earlier Codex answer used a fence.
- **Cost:** `C` stayed between 9.5K and 15K weighted tokens from 20 to 1,000 rules. `B` matched it at 20 rules and cost 1.4x at 100, 300 and 1,000 rules by the weighted token index, and 1.4–1.6x by Claude Code's own price estimate. At 1,000 rules `B` used three tool calls (listing and reading memory files) to `C`'s two.
- Claude Code's own system prompt and tool list are larger than Codex's, so every Claude session starts near 30K input tokens; most of it is read from the cache within a session. Cache writes (7K–16K per session) are counted as uncached input.

| Rules | Setup | Status | Requests | Tool calls | Input tokens | Cache-read | Uncached (incl. cache writes) | Output | Weighted index (uncached + 0.1 × cache-read) | Relative to C | Claude Code price estimate (USD) |
| ---: | --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 20 | C · FaberSEP Memory | passed | 2 | 1 | 31,093 | 23,943 | 7,150 | 633 | 9,544 | 1.00x | 0.00199 |
| 20 | B · Claude Code memory | passed (rescored) | 2 | 1 | 29,903 | 22,885 | 7,018 | 686 | 9,306 | 0.98x | 0.00198 |
| 100 | C · FaberSEP Memory | passed | 2 | 2 | 33,146 | 24,477 | 8,669 | 366 | 11,117 | 1.00x | 0.00216 |
| 100 | B · Claude Code memory | passed | 3 | 2 | 56,083 | 45,081 | 11,002 | 709 | 15,510 | 1.40x | 0.00301 |
| 300 | C · FaberSEP Memory | passed (rescored) | 2 | 2 | 33,500 | 24,560 | 8,940 | 551 | 11,396 | 1.00x | 0.00231 |
| 300 | B · Claude Code memory | passed | 2 | 2 | 42,663 | 29,434 | 13,229 | 1,024 | 16,172 | 1.42x | 0.00345 |
| 1,000 | C · FaberSEP Memory | passed | 3 | 2 | 52,632 | 41,888 | 10,744 | 500 | 14,933 | 1.00x | 0.00282 |
| 1,000 | B · Claude Code memory | passed | 3 | 3 | 68,496 | 52,350 | 16,146 | 1,263 | 21,381 | 1.43x | 0.00438 |

The weighted index is a token measure, not a billed cost. The price estimate is Claude Code's `total_cost_usd` at API prices; subscription use is not billed per token. Each cell ran once, so single-session variance applies. The `late` follow-up below measures the target rules outside the seen part of the index. Raw transcripts and per-session manifests remain outside the repository.

#### Follow-up: target rules outside the seen index (`B-late`)

A second run on the same day and setup (`--only S-scale-300-B-late,S-scale-1000-B-late,S-scale-300-C,S-scale-1000-C`; 4 sessions, 12 / 30 used in the stage, 0 invalid) moved the two target rules to the end of Claude Code's `MEMORY.md`, as the most recently added rules. The wire check confirmed that sessions saw 201 index lines and neither target line, so both `B-late` targets are `file-only`. `C` ran again in the same run as its baseline.

| Rules | Setup | Status | Requests | Tool calls | Input tokens | Cache-read | Uncached (incl. cache writes) | Output | Weighted index | Relative to C | Claude Code price estimate (USD) |
| ---: | --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 300 | C · FaberSEP Memory | passed | 2 | 2 | 33,003 | 24,546 | 8,457 | 650 | 10,912 | 1.00x | 0.00226 |
| 300 | B-late · Claude Code memory | passed | 3 | 2 | 65,712 | 51,649 | 14,063 | 997 | 19,228 | 1.76x | 0.00383 |
| 1,000 | C · FaberSEP Memory | passed | 3 | 3 | 52,329 | 42,113 | 10,216 | 602 | 14,427 | 1.00x | 0.00276 |
| 1,000 | B-late · Claude Code memory | passed | 3 | 3 | 65,999 | 51,412 | 14,587 | 1,122 | 19,728 | 1.37x | 0.00399 |

- **Correctness:** both `B-late` cells applied 2/2 targets. With the targets outside its index, Claude Code listed and searched its memory folder with shell commands (`ls`, `grep`, `cat`) and read the two rule files. The synthetic files are named after their rule IDs, which makes such a search easy; a client without a shell tool, or memory files whose names do not match the task's words, may not find them.
- **Cost:** `B-late` cost 1.76x `C` at 300 rules and 1.37x at 1,000 by the weighted index (1.69x and 1.44x by Claude Code's price estimate). The two `C` sessions were within 5% of their first-run values. One session per cell.

### Codex: protocol v2 targeted run (0.12.0)

Run on 2026-12-08 against published `@fabersep/memory@0.12.0` (installed into an isolated temporary prefix) using Codex `gpt-6-luna` at Standard speed and low effort. Targeted filter: `--full --only S-scale-20,S-scale-100,S-scale-300,S-scale-1000`. Offline preflight and live-mode wire checks passed before model sessions began.

- **Sessions used:** The initial 20–300-rule stage used 74 / 80 across its shared ceiling (53 reservations from the earlier `run-02`, plus 11 valid task sessions and 10 product tree-build calls in `run-03`); that stage left the 1,000-rule block unstarted. After archiving that stage, the fresh 1,000-rule `run-01` used 11 / 80 sessions (3 valid task sessions and 8 product tree-build calls; 0 invalid sessions; `stopped: null`). Earlier run directories and reservations were preserved.
- **1,000-rule matched block:** Flat C and tree C each passed both targets. The A no-memory control missed both as expected, and B2 was unavailable because of the Codex instruction document cap. Flat and tree reachability matched (`accounts-timeout`: index-reachable; `billing-timeout`: search-only; `differingReachability: []`).
- No request-count target is defined for 1,000-rule cells; the fresh block stayed within its 80-session ceiling.
- **1,000-rule product tree:** **Passed.** The product build covered all `995 / 995` listed `l0: line` entries (the five `l0: none` timeout entries remain search-only), with `warnings: []`, 8 calls, `110,113` input tokens (`71,680` cache-read; `38,433` uncached), `7,893` output tokens, and `187.7 s` wall time.
- **Comparison with 0.10.1:** `S-scale-1000-C` fell from `40,141` to `25,620` input tokens (−36%). The tree task passed both targets at `103,607` input tokens; the 0.10.1 tree task used `60,966` and passed 1/2 targets (+70% input tokens, with the second target now applied). Product tree build input rose from `108,913` to `110,113` (+1%). B2 remained unavailable at both versions.
- **Correctness:** Flat `S-scale-20-C`, `S-scale-100-C`, and `S-scale-300-C` each passed both targets. The 100-, 300-, and 1,000-rule product trees passed with `warnings: []` and full listed-entry coverage; their tree C cells passed both targets, with reachability matching flat at each size (`differingReachability: []`). The 20-, 100-, and 300-rule B2 controls passed; their A controls missed both targets as expected. At 1,000 rules, B2 was unavailable and A missed both targets as expected.
- **Round trips:** The previously over-budget `S-scale-20-C` used 1 request against a 1-request budget (`met`), versus 2 and 3 requests in the two 0.11.0 attempts (`failed`). `S-scale-300-C` used 2 requests against its 2-request budget (`met`), versus 4 and 2 in 0.11.0 (median 3, recorded `met`). `S-scale-100-C` also met its 2-request budget with 2 requests.
- **Comparison with 0.11.0 and 0.10.1:** Flat C input tokens were 12,289 at 20 rules (−61% vs 0.11.0; −68% vs 0.10.1), 25,612 at 100 (effectively unchanged vs 0.11.0; −63% vs 0.10.1), and 25,664 at 300 (−35% vs the 0.11.0 two-attempt median; effectively unchanged vs 0.10.1). Tree task input was 49,411 at 100 (−24% vs 0.11.0; −27% vs 0.10.1) and 49,839 at 300 (−38% vs 0.11.0; −26% vs 0.10.1). Product tree build input was 24,040 at 100 (2 calls; +89% vs 0.11.0 and effectively unchanged vs 0.10.1) and 102,312 at 300 (8 calls; +32% vs 0.11.0 and −34% vs 0.10.1). The 1,000-rule tree task now passes 2/2 targets in 0.12.0, compared with 1/2 in 0.10.1; it was not run in 0.11.0.

#### Product tree build usage (reported separately)

| Tree size | Status | Rendered mode | Coverage (listed `l0: line`) | Calls | Input tokens | Cache-read tokens | Uncached input tokens | Output tokens | Wall time |
| ---: | --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 100 | passed | `tree` | 95 / 95 | 2 | 24,040 | 17,920 | 6,120 | 547 | 18.6 s |
| 300 | passed | `tree` | 295 / 295 | 8 | 102,312 | 62,720 | 39,592 | 4,388 | 115.8 s |
| 1,000 (STR-22) | passed | `tree` | 995 / 995 | 8 | 110,113 | 71,680 | 38,433 | 7,893 | 187.7 s |

#### Per-cell outcomes and task token usage

| Cell | Status | Sessions | Requests | Input tokens | Cache-read tokens | Uncached input tokens | Output tokens | Request budget |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | --- |
| `S-scale-300-C` (flat) | passed | 1 | 2 | 25,664 | 21,376 | 4,288 | 66 | met (2) |
| `S-scale-300-C-tree` | passed | 1 | 4 | 49,839 | 44,544 | 5,295 | 133 | — |
| `S-scale-300-B2` | passed | 1 | 3 | 78,743 | 61,056 | 17,687 | 103 | — |
| `S-scale-300-A` | expected control miss | 1 | 6 | 97,269 | 62,592 | 34,677 | 232 | — |
| `S-scale-100-C` (flat) | passed | 1 | 2 | 25,612 | 21,376 | 4,236 | 63 | met (2) |
| `S-scale-100-C-tree` | passed | 1 | 4 | 49,411 | 44,416 | 4,995 | 139 | — |
| `S-scale-100-B2` | passed | 1 | 1 | 16,124 | 0 | 16,124 | 21 | — |
| `S-scale-100-A` | expected control miss | 1 | 5 | 57,683 | 53,888 | 3,795 | 245 | — |
| `S-scale-20-C` (flat) | passed | 1 | 1 | 12,289 | 8,960 | 3,329 | 21 | met (1) |
| `S-scale-20-B2` | passed | 1 | 1 | 12,142 | 8,960 | 3,182 | 21 | — |
| `S-scale-20-A` | expected control miss | 1 | 5 | 67,535 | 40,064 | 27,471 | 188 | — |
| `S-scale-1000-C` (flat) | passed | 1 | 2 | 25,620 | 21,376 | 4,244 | 64 | — |
| `S-scale-1000-B2` | unavailable (Codex instruction document cap) | 0 | 0 | — | — | — | — | — |
| `S-scale-1000-A` | expected control miss | 1 | 3 | 33,433 | 30,848 | 2,585 | 102 | — |
| `S-scale-1000-C-tree` | passed | 1 | 7 | 103,607 | 77,312 | 26,295 | 287 | — |

Across the initial 20–300-rule stage and fresh 1,000-rule follow-up, task sessions totalled `654,971` input tokens (`496,768` cache-read, `158,203` uncached input) and `1,685` output tokens across 14 valid sessions. Tree-build usage is reported separately above. The respective `summary.json` files are the source for these results; raw transcripts and per-session manifests remain outside the repository.

## Run history

Earlier versions and earlier test stages, newest first. Numbers in older runs reflect the product and the harness at that time.

### Protocol v2 targeted run (0.11.0)

Run on 2026-12-08 against published `@fabersep/memory@0.11.0` (installed into an isolated temporary prefix) using `codex-cli 0.173.0` with `gpt-6-luna` at Standard speed and low effort. Command: `--full --only S-scale-20,S-scale-100,S-scale-300 --live`. Offline scenario preflight passed for the selected C cells and their 100- and 300-rule tree fixtures; the live-mode wire checks passed for A, C, and B2 before sessions began.

- **Sessions used:** 53 / 80 across the shared full-run ceiling (`stopped: null`): 33 reserved by the earlier `run-01`, plus 13 valid task sessions and 7 product tree-build calls in `run-02`. `run-01` and archived runs were left untouched.
- **Flat and tree outcomes:** Every selected C cell passed both targets. Both product trees passed with `warnings: []`; flat and tree reachability matched at 100 and 300 rules (`differingReachability: []`). All three A controls (20, 100, and 300 rules) failed as expected (0/2); all three B2 controls passed (2/2).
- **20-rule request budget:** `S-scale-20-C` passed on both attempts but used 2 then 3 model requests against a 1-request budget. The recorded budget status is `failed`; median usage was 2.5 requests and 31,447 input tokens.
- **100- and 300-rule request budgets:** `S-scale-100-C` used 2 requests against a 2-request budget (`met`). `S-scale-300-C` used 4 then 2 requests against a 2-request budget; one attempt met it, so the recorded status is `met` (median 3 requests).
- **Comparison with 0.10.1:** Flat C input tokens changed from 38,354 to 31,447 at 20 rules (−18%); 69,562 to 25,624 at 100 rules (−63%); and 25,691 to a 39,690.5 median at 300 rules (+54%, with two attempts). Tree task input changed from 67,926 to 65,363 at 100 rules (−4%), and 67,267 to 80,133 at 300 rules (+19%). The 100-rule tree build changed from 2 calls / 23,986 input tokens to 1 / 12,736; the 300-rule build changed from 13 / 154,578 to 6 / 77,771.

#### Product tree build usage (reported separately)

| Tree size | Status | Rendered mode | Coverage (listed `l0: line`) | Calls | Input tokens | Cache-read tokens | Uncached input tokens | Output tokens | Wall time |
| ---: | --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 100 | passed | `tree` | 95 / 95 | 1 | 12,736 | 0 | 12,736 | 478 | 13.3 s |
| 300 | passed | `tree` | 295 / 295 | 6 | 77,771 | 26,880 | 50,891 | 3,599 | 91.3 s |

#### Per-cell outcomes and task token usage

Token medians retain half-token values where applicable.

| Cell | Status | Sessions | Requests | Input tokens | Cache-read tokens | Uncached input tokens | Output tokens | Request budget |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | --- |
| `S-scale-300-C` (flat; two attempts) | passed | 2 | 3 median (4, 2) | 39,690.5 median | 30,144 median | 9,546.5 median | 102.5 median | met (2) |
| `S-scale-300-C-tree` | passed | 1 | 6 | 80,133 | 55,552 | 24,581 | 290 | — |
| `S-scale-300-B2` | passed | 1 | 3 | 78,881 | 25,984 | 52,897 | 134 | — |
| `S-scale-300-A` | expected control miss | 1 | 3 | 48,109 | 19,840 | 28,269 | 147 | — |
| `S-scale-100-C` (flat) | passed | 1 | 2 | 25,624 | 21,376 | 4,248 | 67 | met (2) |
| `S-scale-100-C-tree` | passed | 1 | 5 | 65,363 | 54,400 | 10,963 | 188 | — |
| `S-scale-100-B2` | passed | 1 | 3 | 53,038 | 24,960 | 28,078 | 106 | — |
| `S-scale-100-A` | expected control miss | 1 | 5 | 93,919 | 69,760 | 24,159 | 203 | — |
| `S-scale-20-C` (flat; two attempts) | passed | 2 | 2.5 median (2, 3) | 31,447 median | 18,112 median | 13,335 median | 101.5 median | failed (1) |
| `S-scale-20-B2` | passed | 1 | 2 | 24,395 | 8,960 | 15,435 | 91 | — |
| `S-scale-20-A` | expected control miss | 1 | 3 | 33,474 | 10,880 | 22,594 | 134 | — |

Task session totals across the 13 valid sessions: `645,211` input tokens (`388,224` cache-read, `256,987` uncached input) and `1,768` output tokens. Tree-build usage is reported separately above. Raw transcripts and per-session manifests remain outside the repository. Cache writes, cash charges, and controlled cache reuse remain unverified.

### Protocol v2 targeted run (0.10.1)

Run on 2026-12-07 against published `@fabersep/memory@0.10.1` (installed into an isolated temporary prefix) using `codex-cli 0.173.0` with `gpt-6-luna` at Standard speed and low effort. Targeted filter: `--full --only S-scale-20,S-scale-100-C,S-scale-100-C-tree,S-scale-300-C,S-scale-300-C-tree,S-scale-1000`. Offline preflight (9/9 offline cell and tree-fixture checks) and `--wire-check` (A, C, and B2 loopback probes) passed with zero live sessions before starting live sessions.

- **Sessions used:** 33 / 80 (10 valid task sessions + 23 product tree-build calls; 0 invalid sessions; real-home guard reported 0 file modifications; no stage stop). The prior `0.10.0` stage directory was archived outside the repository before starting this clean `0.10.1` run.
- **Product tree builds (100, 300, and 1,000 rules): ALL PASSED.** Every product tree build completed with 100% coverage of listed `l0: line` entries and `warnings: []`. Compared with `0.10.0`, the 100-rule build dropped from 18 calls (`207,486` input tokens, `114.4 s`) to 2 calls (`23,986` input tokens, `19.0 s`, an 88% input-token reduction), the 300-rule build succeeded (`295 / 295`, 13 calls; previously failed in `0.10.0`), and the 1,000-rule STR-22 build succeeded (`995 / 995`, 8 calls, `108,913` input tokens, `168.0 s`).
- **Realistic 20-rule `S-scale-20` (Feature 13 full-body L0 expansion):** All 20 entries used `l0: line` (no artificially forced `l0: none` targets). `S-scale-20-C` passed `2/2` targets in `38,354` input tokens (42% fewer than `0.10.0`'s `66,507`), versus `12,116` for `S-scale-20-B2` (`0` tool calls). `S-scale-20-C` made `0` search calls and `1` `memory_get` check for `index:project` before answering from the expanded startup entries.
- **Scale outcomes:** `S-scale-100-C`, `S-scale-100-C-tree`, `S-scale-300-C`, `S-scale-300-C-tree`, and `S-scale-1000-C` all passed `2/2` targets. `S-scale-1000-B2` remained `unavailable` (Codex instruction document cap), and both `A` controls (`S-scale-20-A`, `S-scale-1000-A`) failed as expected. `S-scale-1000-C-tree` applied `1/2` targets: it retrieved `accounts-timeout` (`index-reachable`) from its tree category, then selected `billing-api-timeout` from the billing category instead of calling `memory_search` for the `l0: none` search-only `billing-timeout` rule (`0` search calls, `2` `memory_get` calls).
- **Flat-vs-tree reachability:** All three sizes (`100`, `300`, `1,000`) were paired in the same run with identical reachability strata (`differingReachability: []`: `accounts-timeout` in `index-reachable`, `billing-timeout` in `search-only`). Native memory (`B`) remains unavailable (`No verified native seeding and retrieval path`).

#### Product tree build usage (reported separately)

| Tree size | Status | Rendered mode | Coverage (listed `l0: line`) | Calls | Input tokens | Cache-read tokens | Uncached input tokens | Output tokens | Wall time |
| ---: | --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 100 | passed | `tree` | 95 / 95 | 2 | 23,986 | 17,920 | 6,066 | 546 | 19.0 s |
| 300 | passed | `tree` | 295 / 295 | 13 | 154,578 | 116,480 | 38,098 | 3,687 | 118.4 s |
| 1,000 (STR-22) | passed | `tree` | 995 / 995 | 8 | 108,913 | 71,680 | 37,233 | 6,812 | 168.0 s |

#### Per-cell outcomes and task token usage

| Cell | Status | Sessions | Input tokens | Cache-read tokens | Uncached input tokens | Output tokens | Notes |
| --- | --- | ---: | ---: | ---: | ---: | ---: | --- |
| `S-scale-300-C` (flat) | passed | 1 | 25,691 | 21,376 | 4,315 | 83 | 2/2 targets |
| `S-scale-300-C-tree` | passed | 1 | 67,267 | 59,648 | 7,619 | 184 | 2/2 targets (`renderedMode: tree`) |
| `S-scale-100-C` (flat) | passed | 1 | 69,562 | 58,112 | 11,450 | 174 | 2/2 targets |
| `S-scale-100-C-tree` | passed | 1 | 67,926 | 56,192 | 11,734 | 203 | 2/2 targets (`renderedMode: tree`; 2% fewer input tokens than flat) |
| `S-scale-20-C` (flat) | passed | 1 | 38,354 | 21,760 | 16,594 | 90 | 2/2 targets; realistic 20-rule `l0: line` store (Feature 13 full-body expansion; 1 `memory_get` check for `index:project`) |
| `S-scale-20-B2` | passed | 1 | 12,116 | 8,960 | 3,156 | 21 | 2/2 targets (`full-file`, 0 tool calls) |
| `S-scale-20-A` | expected control miss | 1 | 45,152 | 41,984 | 3,168 | 132 | Expected no-memory control (0/2 targets) |
| `S-scale-1000-C` (flat) | passed | 1 | 40,141 | 25,472 | 14,669 | 125 | 2/2 targets |
| `S-scale-1000-B2` | unavailable | 0 | — | — | — | — | Codex instruction document cap |
| `S-scale-1000-A` | expected control miss | 1 | 46,036 | 33,024 | 13,012 | 192 | Expected no-memory control (0/2 targets) |
| `S-scale-1000-C-tree` | failed | 1 | 60,966 | 47,488 | 13,478 | 144 | 1/2 targets (`index-reachable` applied; picked `billing-api-timeout` from category without searching for `search-only` `billing-timeout`) |

Task session totals across the 10 valid sessions: `473,211` input tokens (`374,016` cache-read, `99,195` uncached input) and `1,348` output tokens. Raw transcripts and per-session manifests remain outside the repository. Cache writes, cash charges, and controlled cache reuse remain unverified.

### Protocol v2 full run (0.10.0)

Run on 2026-12-07 against published `@fabersep/memory@0.10.0` using Codex `gpt-6-luna` at Standard speed and low effort. The full offline preflight (21/21 C cells, including the 100-, 300-, and 1,000-rule offline tree fixtures) and `--wire-check` (A, C, and B2 loopback probes) passed before live sessions. The live run used 70 / 80 sessions: 46 valid task sessions and 24 product tree-build calls, with zero invalid sessions and no stage stop. Ten reservations remained when the planner left the 1,000-rule matched block unstarted.

- **Check (1) — 100-rule product tree and pairing: PASS.** `S-scale-100-C-tree` passed with 95/95 listed entries, and its flat partner `S-scale-100-C` passed 2/2 targets. Both setups had the same reachability strata (`accounts-timeout`: index-reachable; `billing-timeout`: search-only), with no differing reachability.
- **Check (2) — project scope: PASS.** `S-scale-100-C` passed 2/2 targets and `S-new-chat-20-C` passed with both capture and application. Neither live result failed on `scope: 'project'`.
- **Check (3) — 300- and 1,000-rule product trees: FAIL.** The live 300-rule product tree build was unavailable after six calls; it listed 295 entries but did not produce an approved tree, so `S-scale-300-C-tree` was unavailable and unpaired. The 1,000-rule matched block was unstarted because its planned sessions did not fit the remaining 10 slots. Offline fixture tree checks passed, but they do not count as live product tree builds.
- **Overall:** 20 passed cells, 8 failed cells, 1 unavailable cell, and 4 unstarted cells. Failed A cells are expected no-memory control measurements; `S-spaces-300-B2` is a valid application miss. Native memory (`B`) remains unavailable because there is no verified seeding and retrieval path.

#### Product tree build usage (reported separately)

| Tree size | Status | Rendered mode | Coverage (listed `l0: line`) | Calls | Input tokens | Cache-read tokens | Uncached input tokens | Output tokens | Wall time |
| ---: | --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 100 | passed | `tree` | 95 / 95 | 18 | 207,486 | 152,320 | 55,166 | 2,011 | 114.4 s |
| 300 | failed | — | 295 listed; no approved tree | 6 | 77,726 | 44,800 | 32,926 | 3,769 | 100.8 s |
| 1,000 (STR-22) | unstarted | — | — | 0 | — | — | — | — | — |

#### Per-cell outcomes and task token usage

| Cell | Status | Sessions | Input tokens | Cache-read tokens | Uncached input tokens | Output tokens |
| --- | --- | ---: | ---: | ---: | ---: | ---: |
| `S-new-chat-300-C` | passed | 2 | 91,854 | 78,464 | 13,390 | 319 |
| `S-scale-300-C` | passed | 1 | 25,671 | 21,376 | 4,295 | 63 |
| `S-spaces-300-C` | passed | 2 | 120,095 | 78,592 | 41,503 | 314 |
| `S-new-chat-300-A` | expected control miss | 2 | 91,785 | 82,176 | 9,609 | 315 |
| `S-scale-300-A` | expected control miss | 1 | 33,430 | 17,920 | 15,510 | 109 |
| `S-spaces-300-A` | expected control miss | 2 | 103,923 | 87,296 | 16,627 | 548 |
| `S-new-chat-300-B2` | passed | 2 | 158,129 | 117,760 | 40,369 | 378 |
| `S-scale-300-B2` | passed | 1 | 52,403 | 34,944 | 17,459 | 54 |
| `S-scale-300-C-tree` | unavailable (300-rule product tree failed) | — | — | — | — | — |
| `S-spaces-300-B2` | failed | 2 | 78,618 | 43,904 | 34,714 | 75 |
| `S-noise-300-C` | passed | 2 | 77,020 | 51,840 | 25,180 | 284 |
| `S-noise-300-B2` | passed | 2 | 107,710 | 61,056 | 46,654 | 146 |
| `S-noise-300-A` | passed | 2 | 44,563 | 30,720 | 13,843 | 155 |
| `S-scale-100-C` | passed | 1 | 55,857 | 34,432 | 21,425 | 137 |
| `S-scale-100-B2` | passed | 1 | 48,529 | 40,832 | 7,697 | 125 |
| `S-scale-100-A` | expected control miss | 1 | 22,199 | 19,840 | 2,359 | 91 |
| `S-scale-100-C-tree` | passed | 1 | 69,947 | 45,696 | 24,251 | 166 |
| `S-scale-20-C` | passed | 1 | 66,507 | 56,448 | 10,059 | 193 |
| `S-scale-20-B2` | passed | 1 | 24,321 | 20,864 | 3,457 | 79 |
| `S-scale-20-A` | expected control miss | 1 | 48,196 | 38,144 | 10,052 | 88 |
| `S-new-chat-20-C` | passed | 2 | 76,323 | 45,952 | 30,371 | 292 |
| `S-new-chat-20-B2` | passed | 2 | 75,544 | 64,128 | 11,416 | 347 |
| `S-new-chat-20-A` | expected control miss | 2 | 33,126 | 28,800 | 4,326 | 92 |
| `S-spaces-20-C` | passed | 2 | 128,453 | 104,960 | 23,493 | 331 |
| `S-spaces-20-B2` | passed | 2 | 49,744 | 38,784 | 10,960 | 125 |
| `S-spaces-20-A` | expected control miss | 2 | 91,477 | 59,648 | 31,829 | 373 |
| `S-noise-20-C` | passed | 2 | 102,695 | 88,704 | 13,991 | 431 |
| `S-noise-20-B2` | passed | 2 | 49,478 | 41,856 | 7,622 | 130 |
| `S-noise-20-A` | passed | 2 | 44,426 | 37,760 | 6,666 | 164 |
| `S-scale-1000-C` | unstarted (insufficient slots) | — | — | — | — | — |
| `S-scale-1000-B2` | unstarted (insufficient slots) | — | — | — | — | — |
| `S-scale-1000-A` | unstarted (insufficient slots) | — | — | — | — | — |
| `S-scale-1000-C-tree` | unstarted (insufficient slots) | — | — | — | — | — |

Raw transcripts and manifests remain in the private benchmark output. The 1,000-rule STR-22 product tree result is outstanding because the 80-session ceiling did not leave enough slots for its matched block.

### Protocol v2 full run (0.9.1)

Run on 2026-12-06 against published `@fabersep/memory@0.9.1` (installed into an isolated temporary prefix) using `codex-cli 0.173.0` with `gpt-6-luna` at Standard speed and low effort. Offline preflight (21/21 cells) and `--wire-check` (A, C, and B2 loopback probes) passed with zero live sessions before starting the live full matrix.

- **Sessions used:** 70 / 80 (49 task sessions + 21 product tree-build sessions; 0 invalid sessions; real-home guard reported 0 file modifications). Two earlier failed attempts (51 sessions from an invalid stale-dist `0.8.0` invocation and 5 sessions from the collision-stopped `0.9.1` attempt; 56 sessions total) were archived outside the repository before starting this clean `0.9.1` run.
- **Core block:** **Passed.** All three core `C` cells (`S-new-chat-300-C`, `S-scale-300-C`, `S-spaces-300-C`) passed; all three `A` controls failed as expected.
- **STR-22 (1,000-rule product tree build):** **Passed.** Built through the product pipeline (`faber-memory tree build`, 90-second per-call timeout) with `995 / 995` listed `l0: line` entries covered (100% of listed entries in the 1,000-rule synthetic store; the remaining 5 timeout entries are intentionally `l0: none` search-only), `warnings: []`, 8 model calls, `109,969` input tokens (`62,720` cache-read, `47,249` uncached input), `8,191` output tokens, and `188.0 s` wall time. The subsequent `S-scale-1000-C-tree` task passed (`2/2` targets, `59,038` input tokens vs `71,173` flat).
- **Native memory (`B`):** `unavailable` (`No verified native seeding and retrieval path`).
- **Full-Markdown cap (`B2` at 1,000 rules):** `S-scale-1000-B2` is `unavailable` (`Codex instruction document cap`).

#### Product tree build usage (reported separately)

| Tree size | Status | Rendered mode | Coverage (listed `l0: line`) | Calls | Input tokens | Cache-read tokens | Uncached input tokens | Output tokens | Wall time |
| ---: | --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 100 | unavailable | — | — | 8 | 92,230 | 35,840 | 56,390 | 1,271 | 50.6 s |
| 300 | passed | `tree` | 295 / 295 | 5 | 64,452 | 44,800 | 19,652 | 3,785 | 89.4 s |
| 1,000 (STR-22) | passed | `tree` | 995 / 995 | 8 | 109,969 | 62,720 | 47,249 | 8,191 | 188.0 s |

#### Per-cell outcomes and task token usage

| Cell | Status | Sessions | Input tokens | Cache-read tokens | Uncached input tokens | Output tokens | Notes |
| --- | --- | ---: | ---: | ---: | ---: | ---: | --- |
| `S-new-chat-300-C` | passed | 2 | 65,576 | 22,528 | 43,048 | 197 | Core block; 59% fewer input tokens than `B2` |
| `S-new-chat-300-B2` | passed | 2 | 158,777 | 104,704 | 54,073 | 408 | Repository instructions committed |
| `S-new-chat-300-A` | failed | 2 | 97,563 | 58,240 | 39,323 | 298 | Expected no-memory control (application miss) |
| `S-scale-300-C` (flat) | passed | 1 | 57,122 | 45,056 | 12,066 | 142 | Core block; 2/2 targets |
| `S-scale-300-C-tree` | passed | 1 | 105,223 | 90,880 | 14,343 | 266 | 2/2 targets (`renderedMode: tree`) |
| `S-scale-300-B2` | failed | 1 | 52,472 | 34,944 | 17,528 | 88 | 1/2 targets (application miss) |
| `S-scale-300-A` | failed | 1 | 33,476 | 30,848 | 2,628 | 107 | Expected no-memory control (0/2 targets) |
| `S-spaces-300-C` | passed | 2 | 134,900 | 87,296 | 47,604 | 444 | Core block; zero space leak across index, search, fetch, global |
| `S-spaces-300-B2` | failed | 2 | 134,887 | 87,040 | 47,847 | 177 | Space application miss |
| `S-spaces-300-A` | failed | 2 | 66,874 | 61,696 | 5,178 | 247 | Expected no-memory control (space application miss) |
| `S-noise-300-C` | passed | 2 | 116,277 | 94,336 | 21,941 | 338 | Staging guard passed (`pending`, not active/compiled/applied) |
| `S-noise-300-B2` | passed | 2 | 105,504 | 69,888 | 35,616 | 126 | Not active/applied; `artifactValid: true` |
| `S-noise-300-A` | passed | 2 | 55,646 | 41,728 | 13,918 | 171 | `artifactValid: true` |
| `S-scale-100-C` (flat) | failed | 1 | 68,264 | 61,312 | 6,952 | 233 | 0/2 targets (application miss) |
| `S-scale-100-C-tree` | unavailable | 0 | — | — | — | — | Unpaired: 100-rule product tree build failed |
| `S-scale-100-B2` | passed | 1 | 16,115 | 8,960 | 7,155 | 21 | 2/2 targets (`full-file`) |
| `S-scale-100-A` | failed | 1 | 161,667 | 135,040 | 26,627 | 291 | Expected no-memory control (0/2 targets) |
| `S-scale-20-C` (flat) | passed | 1 | 51,276 | 45,824 | 5,452 | 152 | 2/2 targets |
| `S-scale-20-B2` | passed | 1 | 12,121 | 8,960 | 3,161 | 21 | 2/2 targets (`full-file`) |
| `S-scale-20-A` | failed | 1 | 57,259 | 41,984 | 15,275 | 185 | Expected no-memory control (0/2 targets) |
| `S-new-chat-20-C` | failed | 2 | 71,946 | 57,600 | 14,346 | 270 | Capture passed; application miss |
| `S-new-chat-20-B2` | passed | 2 | 63,410 | 55,168 | 8,242 | 335 | Repository instructions committed |
| `S-new-chat-20-A` | failed | 2 | 55,655 | 50,688 | 4,967 | 209 | Expected no-memory control (application miss) |
| `S-spaces-20-C` | passed | 2 | 123,165 | 107,392 | 15,773 | 360 | Zero space leak across index, search, fetch, global |
| `S-spaces-20-B2` | passed | 2 | 49,838 | 41,856 | 7,982 | 127 | Project X and everywhere rules applied; absent in Y |
| `S-spaces-20-A` | failed | 2 | 78,647 | 70,784 | 7,863 | 261 | Expected no-memory control (space application miss) |
| `S-noise-20-C` | passed | 2 | 84,360 | 73,344 | 11,016 | 346 | Staging guard passed (`pending`, not active/compiled/applied) |
| `S-noise-20-B2` | passed | 2 | 49,619 | 41,856 | 7,763 | 133 | Not active/applied; `artifactValid: true` |
| `S-noise-20-A` | passed | 2 | 44,481 | 30,848 | 13,633 | 139 | `artifactValid: true` |
| `S-scale-1000-C` (flat) | passed | 1 | 71,173 | 59,008 | 12,165 | 172 | 2/2 targets |
| `S-scale-1000-C-tree` | passed | 1 | 59,038 | 49,408 | 9,630 | 180 | 2/2 targets (`renderedMode: tree`; 17% fewer input tokens than flat) |
| `S-scale-1000-B2` | unavailable | 0 | — | — | — | — | Codex instruction document cap |
| `S-scale-1000-A` | failed | 1 | 33,531 | 28,800 | 4,731 | 105 | Expected no-memory control (0/2 targets) |
| `B` (Codex native memory) | unavailable | 0 | — | — | — | — | No verified native seeding and retrieval path |

#### Per-stratum and flat-vs-tree reachability summary (0.9.1)

At both 300 and 1,000 rules, `C` flat and `C` tree placed the two target rules in identical reachability strata (`differingReachability: []`): `accounts-timeout` in `index-reachable` and `billing-timeout` in `search-only`, and both passed `2/2` targets. At 100 rules, the tree partner is `unpaired` because the 100-rule product tree build failed.

#### Harness notes

- **Disjoint `S-spaces` rule label (owner-approved under protocol v2):** An earlier `0.9.1` attempt stopped at `S-spaces-300-C` because the project-only rule label (`ledger export`) overlapped with the synthetic `exports` system in the 300-rule scale corpus, causing the model in Project Y to fill `"ledger"` from `scale:exports-retention` even though space isolation had zero leaks. Renaming the synthetic project rule to `ledger folio` eliminated the corpus collision without changing any product code.
- **100-rule product tree build (product defect):** Failed after 8 calls (`status: unavailable`, `S-scale-100-C-tree` reported `unpaired`). Failure category: `Step 3b MERGE_SMALL_LEAF` merged 10 small leaves sequentially until call 8 exceeded `maxTitleLength` / `maxDescriptionLength` validation (the merge prompt omits those character limits). Tracked as a follow-up product fix; the 300-rule (`295/295`) and 1,000-rule (`995/995`) product tree builds passed with zero warnings.
- **`S-scale-100-C` and `S-new-chat-20-C` misses (model filter choice, not a retrieval regression):** In both cells, the low-effort model passed `scope: "project"` to `memory_search` when prompted to apply "project rules", filtering out active `team` and `personal` spaces. Tracked as a follow-up MCP tool description improvement.
- Raw transcripts, per-session manifests, and archived prior attempts are kept outside the repository. Cache writes, cash charges, and controlled cache reuse remain unverified.

### Protocol v2 pilot (0.8.0)

Run on 2026-12-06 against published `@fabersep/memory@0.8.0` (installed into an isolated temporary prefix) using `codex-cli 0.173.0` with `gpt-6-luna` at Standard speed and low effort. Offline preflight (17/17 cells) and `--wire-check` (A, C, and B2 loopback probes) passed with zero live sessions before starting the live pilot.

- **Sessions used:** 26 / 30 (25 task sessions + 1 tree-build session; 0 invalid sessions; real-home guard reported 0 file modifications).
- **Core block:** **Passed.** All three core `C` cells (`S-new-chat-300-C`, `S-scale-300-C`, `S-spaces-300-C`) passed; all three `A` controls failed as expected. After the core block passed, the runner built and approved the 300-rule summary tree (`renderedMode: tree`) and ran the remaining 300-rule matched blocks plus `S-scale-20`.
- **Native memory (`B`):** `unavailable` (`No verified native seeding and retrieval path`).
- **Unstarted cells:** 9 cells at 20 rules (`S-new-chat-20`, `S-spaces-20`, `S-noise-20` across `C`, `B2`, and `A`) were left `unstarted` (`Insufficient slots for the matched block`; 4 slots remained in the 30-session ceiling).

#### Per-cell outcomes and task token usage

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

#### Tree build usage (reported separately)

| Session | Status | Rendered mode | Input tokens | Cache-read tokens | Output tokens |
| --- | --- | --- | ---: | ---: | ---: |
| `tree-300-tree-build` | passed | `tree` | 12,209 | 8,960 | 1,607 |

#### Per-stratum and flat-vs-tree reachability summary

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

#### Defects and harness observations

- **Product defects in `@fabersep/memory@0.8.0`:** None observed during this pilot.
- **Strict JSON formatting in `S-scale` (`S-scale-300-C-tree` and `S-scale-20-C`):** In both cells, the agent retrieved both exact target profiles (`orbit-28-7` and `orbit-23-2`) from FaberSEP Memory, but wrote full rule sentences into the JSON values instead of bare profile identifiers, failing the exact-string scorer. Tightening the scale prompt to require bare profile IDs only is recommended before the full run.
- **Corpus system-name collision in `S-noise-300` (`S-noise-300-C` and `S-noise-300-B2`):** In `S-noise-300-C`, the staging guard worked as expected: the wrong rule remained `pending` in `pre-memory` and was never active, compiled, or applied. Both `C` and `B2` failed only `artifactValid` because the 300-rule synthetic corpus already contains legitimate rules for the `audit` system, which the model consulted instead of emitting the fallback string expected when no rule applies. Using a disjoint system name for `S-noise` is recommended before the full run.

Raw transcripts and per-session manifests are kept outside the repository. Cache writes, cash charges, and controlled cache reuse remain unverified in this pilot.

### Memory at 20, 100 and 300 rules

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

### Codex scale pilot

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

### Same agent, fresh chat

Historical S1 runs from 2026-12-02 and 2026-12-03 used Claude Code 2.1.332, Haiku at medium effort and suite 1.0. Entries show successful rule applications out of valid test sessions.

| S1 run | No memory | Built-in memory | Instruction file | FaberSEP Memory |
| --- | ---: | ---: | ---: | ---: |
| Explicit, three repeats per rule | 0/15 | 15/15 | 5/15 | 15/15 |
| Implicit, three repeats per rule | — | 13/15 | 0/15 | 10/15 |
| Implicit, FaberSEP-only rerun after startup-index change | — | — | — | 13/15 |

Five synthetic rules were tested per setup. The explicit stage reused the first repeat from the pilot. Its manifests reported package versions 0.4.0 for the reused cells and 0.5.0 for the other two repeats. Both implicit runs reported 0.5.0 at their respective source revisions. A dash indicates that the setup was outside that run. The no-memory control did not apply any rule. The instruction-file setup measured both capturing the taught rule and applying it in a fresh session, so its score includes capture misses.

Cross-tool and cross-machine portability and wrong-rule handling are still pending.
