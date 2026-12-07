---
id: feature.search-and-lookup-efficiency.acceptance_criteria
type: acceptance_criteria
feature: search-and-lookup-efficiency
status: approved
last_updated: 2026-12-04
---

# FaberSEP Memory: Search and Lookup Efficiency — Acceptance Criteria (BDD)

> **Purpose:** Testable contract for [the PRD](prd.md). Scenario IDs use the `SLE-` prefix.

---

## 1. Scenario Coverage & Traceability Matrix

| Scenario ID | Requirement | Group | Summary | Status |
| :--- | :--- | :--- | :--- | :--- |
| `SLE-01` | `FR-01` | Happy Path | A proposal with aliases is stored with them after approval | `Passed` |
| `SLE-02` | `FR-01` | Error Handling | More than 5 aliases is rejected | `Passed` |
| `SLE-03` | `FR-01` | Error Handling | An alias over 60 characters is rejected | `Passed` |
| `SLE-04` | `FR-01` | Error Handling | An alias with a secret fails hygiene | `Passed` |
| `SLE-05` | `FR-01` | Edge Case | A store without aliases compiles without error | `Passed` |
| `SLE-05b` | `FR-01` | Edge Case | An entry without aliases is still found by its identifier | `Passed` |
| `SLE-06` | `FR-01`, `FR-02` | Happy Path | A paraphrase matching an alias ranks the entry first among same-system entries | `Passed` |
| `SLE-07` | `FR-02` | Happy Path | A tag match outranks a body-only match | `Passed` |
| `SLE-08` | `FR-02` | Edge Case | Adding aliases does not lower an entry's score for a summary-word query | `Passed` |
| `SLE-09` | `FR-03` | Happy Path | A plural query finds a singular-only entry | `Passed` |
| `SLE-09b` | `FR-03` | Happy Path | A past-tense query finds an entry written in the present | `Passed` |
| `SLE-10` | `FR-03`, `FR-04` | Edge Case | A filler-only query lists entries like an empty query | `Passed` |
| `SLE-11` | `FR-02`, `FR-03` | Edge Case | Same query, same committed store, same order | `Passed` |
| `SLE-12` | `FR-04` | Happy Path | A broad query returns 8 results | `Passed` |
| `SLE-12b` | `FR-04` | Happy Path | The answer's `total_matches` counts all matches | `Passed` |
| `SLE-13` | `FR-04` | Happy Path | The limit argument changes the number of results | `Passed` |
| `SLE-14` | `FR-04` | Error Handling | Limit 0 is rejected | `Passed` |
| `SLE-14b` | `FR-04` | Error Handling | Limit 51 is rejected | `Passed` |
| `SLE-14c` | `FR-04` | Error Handling | A fractional limit is rejected | `Passed` |
| `SLE-15` | `FR-04` | Edge Case | An empty query lists up to 50 entries | `Passed` |
| `SLE-16` | `FR-04` | Happy Path | The search answer is unindented JSON | `Passed` |
| `SLE-17` | `FR-05` | Happy Path | A short top body is inlined | `Passed` |
| `SLE-18` | `FR-05` | Edge Case | A top body over 250 estimated tokens is not inlined | `Passed` |
| `SLE-19` | `FR-05` | Edge Case | A second result within 90% of the top score gets its short body | `Passed` |
| `SLE-20` | `FR-05` | Edge Case | A second result below 90% gets no body | `Passed` |
| `SLE-21` | `FR-05` | Edge Case | An empty-query listing has no bodies | `Passed` |
| `SLE-21b` | `FR-05` | Edge Case | A pending proposal in results carries no body | `Passed` |
| `SLE-40` | `FR-05` | Edge Case | A leading pending proposal does not take a body slot | `Passed` |
| `SLE-41` | `FR-05` | Edge Case | A body of exactly 250 estimated tokens is inlined | `Passed` |
| `SLE-42` | `FR-05` | Edge Case | A body of 251 estimated tokens is not inlined | `Passed` |
| `SLE-22` | `FR-06` | Happy Path | Init writes the compiled index into the inlined block | `Passed` |
| `SLE-22b` | `FR-06` | Happy Path | Both engines without file import get the inlined block; Claude Code keeps its import | `Passed` |
| `SLE-23` | `FR-06` | Happy Path | Compile updates the inlined block when the index changes | `Passed` |
| `SLE-24` | `FR-06` | Edge Case | Compile leaves an up-to-date inlined block untouched | `Passed` |
| `SLE-24b` | `FR-06` | Happy Path | Compile repairs a stale inlined block when the index file is unchanged | `Passed` |
| `SLE-24c` | `FR-06` | Happy Path | Compile replaces an older read-instruction block with the index | `Passed` |
| `SLE-24d` | `FR-06` | Edge Case | `compile --check` never writes the instruction file | `Passed` |
| `SLE-25` | `FR-06` | Edge Case | Compile does not add a block to an instruction file without one | `Passed` |
| `SLE-25b` | `FR-06` | Edge Case | Compile does not create a missing instruction file | `Passed` |
| `SLE-26` | `FR-06` | Edge Case | Text outside the block is kept byte for byte | `Passed` |
| `SLE-27` | `FR-06` | Edge Case | A symlinked instruction file stays a symlink | `Passed` |
| `SLE-28` | `FR-06` | Error Handling | An unwritable instruction file gives a stale warning, not a failure | `Passed` |
| `SLE-29` | `FR-06` | Error Handling | An entry holding the start marker fails compile | `Passed` |
| `SLE-29b` | `FR-06` | Error Handling | An entry holding the end marker fails compile | `Passed` |
| `SLE-30` | `FR-06` | Error Handling | Doctor reports a stale inlined block | `Passed` |
| `SLE-31` | `FR-06` | Happy Path | Doctor reports the inlined block size | `Passed` |
| `SLE-31b` | `FR-06` | Edge Case | A large Codex global file gives no size warning | `Passed` |
| `SLE-31c` | `FR-06` | Error Handling | Init with a failing compile writes no inlined block | `Passed` |
| `SLE-32` | `FR-06` | Edge Case | A direct save updates the inlined block | `Passed` |
| `SLE-32b` | `FR-06` | Edge Case | Approving a proposal updates the inlined block | `Passed` |
| `SLE-32c` | `FR-06` | Edge Case | A sync that brings a new listed entry updates the inlined block | `Passed` |
| `SLE-33` | `FR-06` | Edge Case | Antigravity warns near its file limit | `Passed` |
| `SLE-34` | `FR-07` | Happy Path | A new connection pre-approves the two read tools only | `Passed` |
| `SLE-35` | `FR-07` | Happy Path | Init preview lists the approval lines | `Passed` |
| `SLE-36` | `FR-07` | Edge Case | Init leaves an existing server table unchanged | `Passed` |
| `SLE-36b` | `FR-07` | Edge Case | Doctor prints the missing approval lines for an existing table | `Passed` |
| `SLE-37` | `FR-08` | Happy Path | The search tool description asks for a retry in other words | `Passed` |
| `SLE-38` | `FR-01` | Error Handling | An over-limit alias list in a committed entry fails compile | `Passed` |
| `SLE-39` | `FR-06` | Happy Path | The guide explains the inlined block and its size limit | `Passed` |
| `SLE-43` | `FR-06` | Happy Path | The Codex block carries the project-index instruction | `Passed` |

---

## 2. BDD Authoring Rules

1. **Behavior Over Implementation:** observable CLI, MCP and file outcomes only.
2. **Atomic Scenarios:** one outcome per scenario.
3. **Observable Assertions:** exact counts, files and messages.

---

## 3. Detailed BDD Scenarios

### Group A: Aliases (FR-01)

#### Scenario SLE-01: A proposal with aliases is stored with them after approval
- **GIVEN:** a personal store
- **WHEN:** an agent calls `memory_propose` with three aliases and the owner approves the proposal
- **THEN:** `memory_get` for the new entry shows the same three aliases

#### Scenario SLE-02: More than 5 aliases is rejected
- **GIVEN:** a personal store
- **WHEN:** an agent calls `memory_propose` with six aliases
- **THEN:** the tool returns an error naming the 5-alias limit and no proposal file is written

#### Scenario SLE-03: An alias over 60 characters is rejected
- **GIVEN:** a personal store
- **WHEN:** an agent calls `memory_propose` with one alias of 61 characters
- **THEN:** the tool returns an error naming the 60-character limit and no proposal file is written

#### Scenario SLE-04: An alias with a secret fails hygiene
- **GIVEN:** a committed entry whose aliases contain an API-key-shaped string
- **WHEN:** the user runs `faber-memory compile`
- **THEN:** compile exits non-zero with a hygiene error naming that entry

#### Scenario SLE-05: A store without aliases compiles without error
- **GIVEN:** a committed store in which no entry has aliases
- **WHEN:** the user runs `faber-memory compile`
- **THEN:** compile exits 0

#### Scenario SLE-05b: An entry without aliases is still found by its identifier
- **GIVEN:** a committed store in which no entry has aliases
- **WHEN:** an agent searches for one entry's identifier
- **THEN:** that entry is the first result

### Group B: Ranking and word forms (FR-02, FR-03)

#### Scenario SLE-06: A paraphrase matching an alias ranks the entry first
- **GIVEN:** fifteen entries tagged `billing`, one of them about timeouts with the alias "requests taking too long"
- **WHEN:** an agent searches "billing requests taking too long"
- **THEN:** the timeout entry is the first result

#### Scenario SLE-07: A tag match outranks a body-only match
- **GIVEN:** entry X tagged `refund` and entry Y that mentions "refund" once in its body only, otherwise of equal length
- **WHEN:** an agent searches "refund"
- **THEN:** X is ranked above Y

#### Scenario SLE-08: Adding aliases does not lower an entry's score
- **GIVEN:** entries X and Y both containing the word "ledger" once in their summary, with X ranked first for "ledger" and bodies of equal length
- **WHEN:** five aliases that do not contain "ledger" are added to X and an agent searches "ledger" again
- **THEN:** X is still ranked above Y

#### Scenario SLE-09: A plural query finds a singular-only entry
- **GIVEN:** an entry whose text says "retry" and never "retries"
- **WHEN:** an agent searches "retries"
- **THEN:** the entry is in the results

#### Scenario SLE-09b: A past-tense query finds an entry written in the present
- **GIVEN:** an entry whose text says "deploy" and never "deployed"
- **WHEN:** an agent searches "deployed"
- **THEN:** the entry is in the results

#### Scenario SLE-10: A filler-only query lists entries like an empty query
- **GIVEN:** a store with 12 active entries, each with a body under 50 estimated tokens
- **WHEN:** an agent searches "the and of"
- **THEN:** the answer lists all 12 entries and none carries a body

#### Scenario SLE-11: Same query, same committed store, same order
- **GIVEN:** two clones of the same store at the same commit on two machines
- **WHEN:** the same search runs on each
- **THEN:** both return the same entries in the same order

### Group C: Bounded results (FR-04)

#### Scenario SLE-12: A broad query returns 8 results and the total
- **GIVEN:** 30 entries tagged `billing`
- **WHEN:** an agent searches "billing"
- **THEN:** the answer holds 8 results

#### Scenario SLE-12b: total_matches counts all matches
- **GIVEN:** 30 entries tagged `billing`
- **WHEN:** an agent searches "billing"
- **THEN:** the answer's `total_matches` is 30

#### Scenario SLE-13: The limit argument changes the number of results
- **GIVEN:** 30 entries tagged `billing`
- **WHEN:** an agent searches "billing" with limit 3
- **THEN:** the answer holds 3 results and `total_matches` is 30

#### Scenario SLE-14: Limit 0 is rejected
- **GIVEN:** any store
- **WHEN:** an agent searches with limit 0
- **THEN:** the tool returns an error naming the range 1 to 50

#### Scenario SLE-14b: Limit 51 is rejected
- **GIVEN:** any store
- **WHEN:** an agent searches with limit 51
- **THEN:** the tool returns an error naming the range 1 to 50

#### Scenario SLE-14c: A fractional limit is rejected
- **GIVEN:** any store
- **WHEN:** an agent searches with limit 2.5
- **THEN:** the tool returns an error naming the range 1 to 50

#### Scenario SLE-15: An empty query lists up to 50 entries
- **GIVEN:** 60 active entries
- **WHEN:** an agent searches with an empty query
- **THEN:** the answer holds 50 results and `total_matches` is 60

#### Scenario SLE-16: The search answer is unindented JSON
- **GIVEN:** any store with matches
- **WHEN:** an agent searches
- **THEN:** the answer text parses as JSON and contains no line break

### Group D: Inlined bodies (FR-05)

#### Scenario SLE-17: A short top body is inlined
- **GIVEN:** the best match for a query has a body of 120 estimated tokens
- **WHEN:** an agent searches that query
- **THEN:** the first result includes that body

#### Scenario SLE-18: A long top body is not inlined
- **GIVEN:** the best match has a body of 251 estimated tokens
- **WHEN:** an agent searches that query
- **THEN:** the first result has no body

#### Scenario SLE-19: A near-tie second result gets its short body
- **GIVEN:** two entries with identical summaries, tags and body lengths except for their identifiers, both bodies under 100 estimated tokens, and no other entry containing the query words
- **WHEN:** an agent searches a word from the shared summary
- **THEN:** both results include their bodies

#### Scenario SLE-20: A weak second result gets no body
- **GIVEN:** entry X with the query word in its identifier, summary and tags, and entry Y with the query word once in a long body only, both bodies under 100 estimated tokens
- **WHEN:** an agent searches that word
- **THEN:** X includes its body and Y has none

#### Scenario SLE-21: An empty-query listing has no bodies
- **GIVEN:** a store of short entries
- **WHEN:** an agent searches with an empty query
- **THEN:** no result includes a body

#### Scenario SLE-21b: A pending proposal carries no body
- **GIVEN:** a pending proposal with a short body that is the best match for a query
- **WHEN:** an agent searches that query with pending proposals included
- **THEN:** the proposal's result has no body

#### Scenario SLE-40: A leading pending proposal does not take a body slot
- **GIVEN:** a pending proposal ranked first and two active entries ranked next with equal scores and short bodies
- **WHEN:** an agent searches with pending proposals included
- **THEN:** both active entries include their bodies and the proposal has none

#### Scenario SLE-41: A body of exactly 250 estimated tokens is inlined
- **GIVEN:** a top result whose body is exactly 1,000 bytes
- **WHEN:** an agent searches for it
- **THEN:** the result includes the body

#### Scenario SLE-42: A body of 251 estimated tokens is not inlined
- **GIVEN:** a top result whose body is exactly 1,001 bytes
- **WHEN:** an agent searches for it
- **THEN:** the result has no body

### Group E: Inlined startup index (FR-06)

Unless a scenario names an engine, it holds for every engine without file import (Antigravity and Codex today), and "the instruction file" is that engine's global instruction file.

#### Scenario SLE-22: Init writes the compiled index into the inlined block
- **GIVEN:** a home with the instruction file of an engine without file import and a compiled index
- **WHEN:** the user runs `faber-memory init` for that engine
- **THEN:** the managed block in the instruction file contains the compiled index text and no instruction to read a file

#### Scenario SLE-22b: Both engines without file import get the inlined block
- **GIVEN:** a home with Antigravity, Codex and Claude Code instruction files and a compiled index
- **WHEN:** the user runs `faber-memory init` for all three
- **THEN:** the Antigravity and Codex blocks contain the compiled index text and no read instruction, and the Claude Code block still imports the index file with `@`

#### Scenario SLE-23: Compile updates the inlined block when the index changes
- **GIVEN:** an initialised inlined block and a newly approved entry listed in the index
- **WHEN:** the user runs `faber-memory compile`
- **THEN:** the inlined block contains the new entry's index line

#### Scenario SLE-24: Compile leaves an up-to-date inlined block untouched
- **GIVEN:** an initialised inlined block that matches the compiled index
- **WHEN:** the user runs `faber-memory compile` again
- **THEN:** the instruction file's modification time and bytes are unchanged

#### Scenario SLE-24b: Compile repairs a stale block when the index file is unchanged
- **GIVEN:** a current index file and an inlined block holding an older index (left by a failed write)
- **WHEN:** the user runs `faber-memory compile`
- **THEN:** the inlined block holds the current index

#### Scenario SLE-24c: Compile replaces an older read-instruction block
- **GIVEN:** an inlined block written by an earlier version that tells the agent to read the index file
- **WHEN:** the user runs `faber-memory compile`
- **THEN:** the inlined block holds the index text and no read instruction

#### Scenario SLE-24d: compile --check never writes the instruction file
- **GIVEN:** a stale inlined block
- **WHEN:** the user runs `faber-memory compile --check`
- **THEN:** the instruction file's bytes are unchanged

#### Scenario SLE-25: Compile does not add a block to an instruction file without one
- **GIVEN:** an instruction file with no FaberSEP managed block
- **WHEN:** the user runs `faber-memory compile`
- **THEN:** the instruction file is unchanged

#### Scenario SLE-25b: Compile does not create a missing instruction file
- **GIVEN:** a home with no instruction file
- **WHEN:** the user runs `faber-memory compile`
- **THEN:** no instruction file exists afterwards

#### Scenario SLE-26: Text outside the block is kept
- **GIVEN:** an instruction file with user text above and below the managed block
- **WHEN:** compile updates the block
- **THEN:** the text above and below is byte-for-byte the same

#### Scenario SLE-27: A symlinked instruction file stays a symlink
- **GIVEN:** the instruction file is a symlink to a file elsewhere
- **WHEN:** compile updates the block
- **THEN:** the path is still a symlink and the target file holds the new block

#### Scenario SLE-28: An unwritable instruction file gives a stale warning
- **GIVEN:** an initialised instruction file that is read-only
- **WHEN:** the user runs `faber-memory compile` after an index change
- **THEN:** compile exits 0, prints a warning that the inlined block is stale, and the index file holds the new index

#### Scenario SLE-29: An entry holding the start marker fails compile
- **GIVEN:** a committed listed entry whose summary contains the managed-block start marker
- **WHEN:** the user runs `faber-memory compile`
- **THEN:** compile exits non-zero with a hygiene error naming that entry, and neither the index file nor the instruction file changes

#### Scenario SLE-29b: An entry holding the end marker fails compile
- **GIVEN:** a committed entry marked `body` whose body contains the managed-block end marker
- **WHEN:** the user runs `faber-memory compile`
- **THEN:** compile exits non-zero with a hygiene error naming that entry

#### Scenario SLE-30: Doctor reports a stale inlined block
- **GIVEN:** an inlined block that differs from the current compiled index
- **WHEN:** the user runs `faber-memory doctor`
- **THEN:** doctor reports the stale inlined block, naming the engine, and suggests `faber-memory compile`

#### Scenario SLE-31: Doctor reports the inlined block size
- **GIVEN:** Codex initialised with an inlined block
- **WHEN:** the user runs `faber-memory doctor`
- **THEN:** the output shows the Codex block size in bytes and estimated tokens

#### Scenario SLE-31b: A large Codex global file gives no size warning
- **GIVEN:** a Codex global instruction file that grows to 36,000 bytes when compile writes the new block
- **WHEN:** the user runs `faber-memory compile`
- **THEN:** compile exits 0, the block holds the whole index, and no size warning is printed for Codex

#### Scenario SLE-31c: Init with a failing compile writes no inlined block
- **GIVEN:** a committed entry whose text holds the managed-block markers, and an instruction file without a block
- **WHEN:** the user runs `faber-memory init` for that engine
- **THEN:** init reports the compile error and the instruction file is unchanged

#### Scenario SLE-32: A direct save updates the inlined block
- **GIVEN:** an initialised inlined block and direct save enabled
- **WHEN:** an agent saves a user-dictated rule through `memory_propose`
- **THEN:** the inlined block contains the new rule's index line

#### Scenario SLE-32b: Approving a proposal updates the inlined block
- **GIVEN:** an initialised inlined block and a pending proposal marked `line`
- **WHEN:** the owner approves the proposal
- **THEN:** the inlined block contains the new entry's index line

#### Scenario SLE-32c: A sync bringing a new listed entry updates the inlined block
- **GIVEN:** an initialised inlined block and a team remote with a new listed entry
- **WHEN:** the user runs `faber-memory sync`
- **THEN:** the inlined block contains the new entry's index line

#### Scenario SLE-33: Antigravity warns near its file limit
- **GIVEN:** an Antigravity global instruction file that grows to 25,000 bytes when compile writes the new block
- **WHEN:** the user runs `faber-memory compile`
- **THEN:** compile exits 0 and prints a size warning naming Antigravity and its 24,000-byte limit

#### Scenario SLE-43: The Codex block carries the project-index instruction
- **GIVEN:** Codex initialised
- **WHEN:** the user runs `faber-memory compile`
- **THEN:** the Codex block holds the compiled index and the instruction to fetch `index:project` once inside a Git repository
- *Amended by [feature 14](../14-fewer-round-trips/prd.md) (`FRT-01`, `FRT-02`): the instruction appears only when remembered project folders have enabled spaces.*

### Group F: Read-tool pre-approval (FR-07)

The scenarios use Codex, the engine whose per-tool approval is confirmed today (DEP-01); an engine added later gets the same scenarios.

#### Scenario SLE-34: A new connection pre-approves the two read tools only
- **GIVEN:** a Codex configuration with no FaberSEP server table
- **WHEN:** the user runs `faber-memory init` for Codex
- **THEN:** the configuration approves `memory_search` and `memory_get` and holds no approval for `memory_propose`

#### Scenario SLE-35: Init preview lists the approval lines
- **GIVEN:** a Codex configuration with no FaberSEP server table
- **WHEN:** the user runs `faber-memory init --preview`
- **THEN:** the preview shows the two approval entries and no file changes

#### Scenario SLE-36: Init leaves an existing server table unchanged
- **GIVEN:** a Codex configuration with a FaberSEP server table without approvals
- **WHEN:** the user runs `faber-memory init`
- **THEN:** the Codex configuration's bytes are unchanged

#### Scenario SLE-36b: Doctor prints the missing approval lines
- **GIVEN:** a Codex configuration with a FaberSEP server table without approvals
- **WHEN:** the user runs `faber-memory doctor`
- **THEN:** doctor prints the approval lines for `memory_search` and `memory_get`

### Group G: Search guidance (FR-08)

#### Scenario SLE-37: The search description asks for a retry in other words
- **GIVEN:** a running MCP server
- **WHEN:** an agent lists the tools
- **THEN:** the `memory_search` description tells the agent to search again with other words when the top results do not fit

### Group H: Validation and documentation

#### Scenario SLE-38: An over-limit alias list in a committed entry fails compile
- **GIVEN:** a committed entry with six aliases, added by hand
- **WHEN:** the user runs `faber-memory compile`
- **THEN:** compile exits non-zero with an error naming the entry and the 5-alias limit

#### Scenario SLE-39: The guide explains the inlined block
- **GIVEN:** the released documentation
- **WHEN:** a user reads `docs/guide.md`
- **THEN:** it describes the inlined block, the engines that get it, Codex's instruction-file limits (global file read whole, 32 KiB cap only on project files) and how to repair a stale block with `faber-memory compile`
