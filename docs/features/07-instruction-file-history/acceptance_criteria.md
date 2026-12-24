---
id: feature.instruction-file-history.acceptance_criteria
type: acceptance_criteria
feature: instruction-file-history
status: approved
last_updated: 2026-12-24
---

# FaberSEP Memory: Instruction-File History — Acceptance Criteria (BDD)

> **Approved 2026-12-04.** Defines the testable behavioural contract for `07-instruction-file-history` ([prd.md](prd.md)) using atomic **GIVEN / WHEN / THEN** scenarios. Scenario IDs use the prefix `IFH-`.

---

## 1. Scenario Coverage & Traceability Matrix

| Scenario ID | Requirement | Group | Summary | Status |
| :--- | :--- | :--- | :--- | :--- |
| `IFH-01` | `FR-01`, `FR-02` | Happy Path | Server start stores a first version of each existing tracked file | `Planned` |
| `IFH-02` | `FR-02` | Happy Path | A session of an engine other than Claude Code stores versions of every tracked file | `Planned` |
| `IFH-03` | `FR-02` | Happy Path | An unchanged file stores no new version | `Planned` |
| `IFH-04` | `FR-02` | Happy Path | `init` stores the file's content before it writes the managed block | `Planned` |
| `IFH-05` | `FR-02` | Happy Path | `init --undo` stores the file's content before it removes the block | `Planned` |
| `IFH-44` | `FR-04` | Edge Case | After `init --undo` the unwired file is not damaged | `Planned` |
| `IFH-45` | `FR-04` | Edge Case | A file without the block advances baseline on healthy growth and flags drop below half of the newer baseline | `Planned` |
| `IFH-46` | `FR-05` | Happy Path | Listing never stores a version | `Planned` |
| `IFH-47` | `FR-06` | Error Handling | `restore --version` on a deletion record exits non-zero | `Planned` |
| `IFH-48` | `FR-05` | Security | `history <engine> --clear --yes` deletes every version of that file | `Planned` |
| `IFH-06` | `FR-02` | Happy Path | `doctor` stores no version | `Planned` |
| `IFH-07` | `FR-03` | Happy Path | The 11th distinct version removes the oldest by default | `Planned` |
| `IFH-08` | `FR-03` | Happy Path | `history.keep: 3` keeps three versions | `Planned` |
| `IFH-09` | `FR-03` | Edge Case | The accepted baseline survives pruning | `Planned` |
| `IFH-10` | `FR-04` | Happy Path | A file overwritten without its managed block puts a warning in the `initialize` response | `Planned` |
| `IFH-11` | `FR-04` | Happy Path | An undamaged file leaves the `initialize` response unchanged | `Planned` |
| `IFH-12` | `FR-04` | Happy Path | The damage warning is also returned once with the first tool response | `Planned` |
| `IFH-13` | `FR-04` | Happy Path | A file that shrinks below half of a baseline of at least 200 bytes is damaged | `Planned` |
| `IFH-14` | `FR-04` | Edge Case | A baseline under 200 bytes is not damaged by shrinking | `Planned` |
| `IFH-15` | `FR-04` | Edge Case | A second edit without the block keeps the file damaged | `Planned` |
| `IFH-16` | `FR-04` | Happy Path | `doctor` reports a damaged file with the restore command | `Planned` |
| `IFH-17` | `FR-04` | Security | Warnings and `doctor` output never contain stored content | `Planned` |
| `IFH-18` | `FR-02`, `FR-04` | Edge Case | A deleted file is stored once as a deletion and reported as damaged | `Planned` |
| `IFH-19` | `FR-05` | Happy Path | `history` with no engine lists one line per tracked file | `Planned` |
| `IFH-20` | `FR-05` | Happy Path | `history <engine>` lists versions newest first with markers | `Planned` |
| `IFH-21` | `FR-05` | Happy Path | `history <engine> --show <n>` prints that version | `Planned` |
| `IFH-22` | `FR-05` | Happy Path | `history <engine> --diff <n>` prints a diff to the current file | `Planned` |
| `IFH-23` | `FR-05` | Happy Path | `history <engine> --json` returns the listed rows | `Planned` |
| `IFH-24` | `FR-05` | Happy Path | `history <engine> --accept` clears the warning without changing the file | `Planned` |
| `IFH-25` | `FR-06` | Happy Path | `restore <engine> --yes` writes the baseline back | `Planned` |
| `IFH-26` | `FR-06` | Happy Path | `restore` keeps content changed since the last version as a new version | `Planned` |
| `IFH-27` | `FR-06` | Happy Path | `restore --version <n>` writes that version | `Planned` |
| `IFH-28` | `FR-06` | Edge Case | `restore` recreates a deleted file | `Planned` |
| `IFH-29` | `FR-06` | Error Handling | `restore` without a terminal and without `--yes` changes nothing | `Planned` |
| `IFH-30` | `FR-06` | Error Handling | `restore` with nothing to restore exits non-zero | `Planned` |
| `IFH-31` | `FR-01` | Error Handling | `history` on an engine without a tracked file exits non-zero | `Planned` |
| `IFH-32` | `FR-03` | Error Handling | An invalid `history.keep` is rejected and the default applies | `Planned` |
| `IFH-33` | `FR-03` | Error Handling | An unreadable version list is rebuilt from the version files | `Planned` |
| `IFH-34` | `FR-02` | Error Handling | A failure to store a version never stops the server | `Planned` |
| `IFH-35` | `FR-02` | Edge Case | A file over 1 MB is not stored and is named in one warning | `Planned` |
| `IFH-36` | `FR-03` | Edge Case | Two servers starting at once store one version | `Planned` |
| `IFH-37` | `FR-03` | Security | Version files are user-only on POSIX systems | `Planned` |
| `IFH-38` | `FR-03` | Happy Path | `reset` deletes the history | `Planned` |
| `IFH-39` | `NG-05` | Security | Versions are never staged, committed or pushed | `Planned` |
| `IFH-40` | `NG-06` | Happy Path | The tool list stays the same 3 tools while a file is damaged | `Planned` |
| `IFH-41` | `FR-07` | Happy Path | README has the story and the comparison-table row | `Planned` |
| `IFH-42` | `FR-07`, `FR-08` | Happy Path | The guide has the technical section with the coverage limit | `Planned` |
| `IFH-43` | `FR-08` | Happy Path | `history --help` states the coverage limit | `Planned` |
| `IFH-49` | `FR-03`, `FR-04` | Edge Case | A damaged snapshot keeping the block never replaces the baseline, even with `history.keep: 1` | `Planned` |
| `IFH-50` | `FR-06` | Error Handling | `restore` exits non-zero and leaves the live file untouched when the history directory is unwritable | `Planned` |
| `IFH-51` | `FR-06` | Error Handling | `restore` exits non-zero and leaves the live file untouched when the live file exceeds 1 MB | `Planned` |
| `IFH-52` | `FR-04`, `FR-06` | Edge Case | Accepted deletion clears damage on later starts and `doctor`, and default `restore` requires `--version` | `Planned` |
| `IFH-53` | `FR-06` | Edge Case | `restore` aborts without writing if the live file changes or history is cleared during confirmation | `Planned` |
| `IFH-54` | `FR-04` | Edge Case | Manual repair satisfying baseline rules clears warnings in `initialize` and `doctor` | `Planned` |
| `IFH-55` | `FR-04` | Error Handling | First tool error carries the warning for all damaged files once and does not repeat on the next call | `Planned` |
| `IFH-56` | `FR-03` | Edge Case | Rebuilt history preserves deletion vs empty file, writes nothing on read-only `history`, and allows default `restore` | `Planned` |
| `IFH-57` | `FR-06` | Edge Case | `restore --yes` follows a symlink and preserves the link | `Planned` |
| `IFH-58` | `FR-05` | Error Handling | `history <engine> --clear` declined or non-interactive without `--yes` leaves all versions intact | `Planned` |
| `IFH-59` | `NG-03`, `NG-04`, `NG-07` | Edge Case | Project `CLAUDE.md` is untracked, server start never auto-restores, and `.bak` is untouched | `Planned` |
| `IFH-60` | `FR-03`, `FR-04` | Edge Case | Rebuilt unreadable list distinguishes an accepted deletion from an unaccepted deletion | `Planned` |
| `IFH-61` | `FR-06` | Edge Case | Interactive `restore` aborts if a symlink is retargeted to another file with identical bytes during confirmation | `Planned` |
| `IFH-62` | `NG-01` | Edge Case | Snapshotting leaves live-file permissions unchanged and does not block ordinary edits | `Planned` |
| `IFH-63` | `NG-02` | Edge Case | Two edits between capture triggers leave only the original and final versions via `--show` | `Planned` |
| `IFH-64` | `FR-05` | Error Handling | `history <engine> --accept` fails non-zero on unwritable history or >1 MB file and keeps previous baseline and damage | `Planned` |
| `IFH-65` | `FR-03`, `FR-06` | Edge Case | `restore --version` with small `history.keep` keeps the restored baseline and the pre-restore snapshot | `Planned` |
| `IFH-66` | `FR-04` | Edge Case | `init --engine cursor` (or a preview/no-op `init`) leaves an unrelated engine's damage warning and baseline intact | `Planned` |
| `IFH-67` | `FR-03` | Edge Case | `reset` coordinates with an in-flight snapshot so no pre-reset version survives, while a later session captures normally | `Planned` |
| `IFH-68` | `FR-04` | Error Handling | Damage remains visible during contention | `Planned` |
| `IFH-69` | `FR-02` | Error Handling | A stale init plan preserves the user's edit | `Planned` |
| `IFH-70` | `FR-06` | Error Handling | Restore rejects unavailable baseline publication | `Planned` |
| `IFH-71` | `FR-06` | Error Handling | An interrupted promotion can be recovered | `Planned` |
| `IFH-72` | `FR-03` | Error Handling | Abandoned coordination recovers after PID reuse | `Planned` |
| `IFH-73` | `FR-03` | Error Handling | Aliases coordinate one history | `Planned` |
| `IFH-74` | `FR-03` | Error Handling | A waiting session cannot displace a live writer | `Planned` |
| `IFH-75` | `FR-01`, `FR-02` | Happy Path | Server start stores a first version of `~/.codex/AGENTS.md` and `history` lists `codex` | `Pending` |
| `IFH-76` | `FR-04` | Happy Path | A Codex file overwritten without its managed block warns in the `initialize` response with `faber-memory restore codex` | `Pending` |
| `IFH-77` | `FR-04` | Happy Path | `doctor` reports the same damaged Codex file as `FAIL` with the restore command | `Pending` |
| `IFH-78` | `FR-02`, `FR-04` | Edge Case | A recompile that shrinks the inlined index below half stores `compile` versions before and after and is not damage | `Pending` |
| `IFH-79` | `FR-04` | Edge Case | A later outside overwrite after a recompile is still reported as damage | `Pending` |
| `IFH-80` | `FR-04` | Edge Case | A recompile of an already damaged file keeps the baseline and the damage warning | `Pending` |
| `IFH-81` | `FR-04` | Edge Case | A recompile of an Antigravity file is not damage either | `Pending` |
| `IFH-82` | `FR-02` | Happy Path | `init --engine codex` stores a version before and after writing the block | `Pending` |
| `IFH-83` | `FR-02` | Happy Path | `init --undo --engine codex` stores a version and leaves the file undamaged | `Pending` |
| `IFH-84` | `FR-06` | Happy Path | `restore codex --yes` writes the baseline back to `.codex/AGENTS.md` | `Pending` |
| `IFH-85` | `FR-05` | Happy Path | `history codex --accept` clears a Codex damage warning without changing the file | `Pending` |
| `IFH-86` | `FR-05` | Security | `history codex --clear --yes` deletes every Codex version | `Pending` |
| `IFH-87` | `FR-01` | Edge Case | A file under a `CODEX_HOME` other than `~/.codex` is not tracked | `Pending` |
| `IFH-88` | `FR-07` | Happy Path | README, how-it-works and guide name `~/.codex/AGENTS.md` and no longer say Codex is not covered | `Pending` |

---

## 2. BDD Authoring Rules

1. **Behavior Over Implementation:** Describe observable user, CLI, API, or agent outcomes — never internal variable names, private functions, or class internals.
2. **Atomic Scenarios:** Each scenario verifies **one** concrete outcome. Split multi-step workflows into separate scenarios.
3. **Observable Assertions:** Replace vague assertions with concrete results.

---

## 3. Detailed BDD Scenarios

### Group A: Core Behavior (Happy Path)

#### Scenario IFH-01: First versions at server start
- **GIVEN:** a home with `.claude/CLAUDE.md` and `.gemini/GEMINI.md` and no history
- **WHEN:** the MCP server starts
- **THEN:** `faber-memory history` shows 1 version for each engine, and `faber-memory history claude-code` and `faber-memory history antigravity` each list version 1 with trigger `server-start`

#### Scenario IFH-02: Any engine's session takes the versions
- **GIVEN:** changed `.claude/CLAUDE.md` and `.gemini/GEMINI.md`
- **WHEN:** an Antigravity session starts the MCP server
- **THEN:** both files have a new version with trigger `server-start`

#### Scenario IFH-03: No duplicate versions
- **GIVEN:** a tracked file with one version
- **WHEN:** the server starts again with the file unchanged
- **THEN:** the file still has one version

#### Scenario IFH-04: `init` keeps the earlier content
- **GIVEN:** a `.claude/CLAUDE.md` without the managed block and no history
- **WHEN:** `faber-memory init --engine claude-code` runs
- **THEN:** a version with trigger `init` holds the file's content from before the run

#### Scenario IFH-05: `init --undo` keeps the earlier content
- **GIVEN:** a wired `.claude/CLAUDE.md`
- **WHEN:** `faber-memory init --undo` runs
- **THEN:** a version with trigger `init-undo` holds the file's content with the managed block

#### Scenario IFH-06: `doctor` is read-only
- **GIVEN:** a tracked file changed since its newest version
- **WHEN:** `faber-memory doctor` runs
- **THEN:** the number of versions is unchanged

#### Scenario IFH-07: Default retention
- **GIVEN:** a tracked file with 10 versions and the default config
- **WHEN:** the file changes and the server starts
- **THEN:** the file has 10 versions and the oldest one is no longer listed

#### Scenario IFH-08: Configured retention
- **GIVEN:** `history.keep: 3` and a tracked file with 3 versions
- **WHEN:** the file changes and the server starts
- **THEN:** the file has 3 versions

#### Scenario IFH-10: Warning in the `initialize` response
- **GIVEN:** a baseline of `.claude/CLAUDE.md` that holds the managed block
- **WHEN:** the file is replaced by text without the block and an MCP client sends `initialize`
- **THEN:** the response's server instructions name `~/.claude/CLAUDE.md`, say the managed block is missing, and give `faber-memory restore claude-code`

#### Scenario IFH-11: No warning when nothing is damaged
- **GIVEN:** tracked files that match their baselines
- **WHEN:** an MCP client sends `initialize`
- **THEN:** the response has no server instructions

#### Scenario IFH-12: Warning with the first tool response
- **GIVEN:** a damaged `.claude/CLAUDE.md` at server start
- **WHEN:** the agent calls `memory_search` twice
- **THEN:** the first response carries the damage warning and the second does not

#### Scenario IFH-13: Size drop
- **GIVEN:** a baseline of 2,000 bytes without the managed block
- **WHEN:** the file becomes 600 bytes and the server starts
- **THEN:** `faber-memory history claude-code` marks the newest version damaged with reason `size drop`

#### Scenario IFH-16: `doctor` reports damage
- **GIVEN:** a damaged `.claude/CLAUDE.md`
- **WHEN:** `faber-memory doctor` runs
- **THEN:** the wiring check is `FAIL` and prints `faber-memory restore claude-code`

#### Scenario IFH-19: Overview
- **GIVEN:** tracked files for `claude-code` (3 versions, damaged) and `antigravity` (1 version)
- **WHEN:** `faber-memory history` runs
- **THEN:** it prints two lines with engine, path, version count and damaged yes/no

#### Scenario IFH-20: Listing one engine
- **GIVEN:** three versions of `.claude/CLAUDE.md`, the newest damaged and the second the baseline
- **WHEN:** `faber-memory history claude-code` runs
- **THEN:** it lists versions 1–3 newest first with time, size, block yes/no and trigger, marks version 1 damaged and version 2 baseline

#### Scenario IFH-21: Show a version
- **GIVEN:** three versions of `.claude/CLAUDE.md`
- **WHEN:** `faber-memory history claude-code --show 2` runs
- **THEN:** it prints the content of version 2

#### Scenario IFH-22: Diff a version
- **GIVEN:** three versions of `.claude/CLAUDE.md`
- **WHEN:** `faber-memory history claude-code --diff 2` runs
- **THEN:** it prints a unified diff from version 2 to the current file

#### Scenario IFH-23: JSON listing
- **GIVEN:** three versions of `.claude/CLAUDE.md`
- **WHEN:** `faber-memory history claude-code --json` runs
- **THEN:** it prints valid JSON with three rows holding the fields of the text listing

#### Scenario IFH-24: Accepting a change
- **GIVEN:** a damaged `.claude/CLAUDE.md` the user changed on purpose
- **WHEN:** `faber-memory history claude-code --accept` runs and the server starts again
- **THEN:** the file is unchanged and the `initialize` response has no server instructions

#### Scenario IFH-25: Restore the baseline
- **GIVEN:** a damaged `.claude/CLAUDE.md` and a baseline version
- **WHEN:** `faber-memory restore claude-code --yes` runs
- **THEN:** the file equals the baseline version

#### Scenario IFH-26: Restore keeps the replaced content
- **GIVEN:** a baseline version of `.claude/CLAUDE.md` and the file changed since the newest stored version
- **WHEN:** `faber-memory restore claude-code --yes` runs
- **THEN:** a new version with trigger `restore` holds the content the file had before the run

#### Scenario IFH-27: Restore a chosen version
- **GIVEN:** four versions of `.claude/CLAUDE.md`
- **WHEN:** `faber-memory restore claude-code --version 3 --yes` runs
- **THEN:** the file equals version 3 as listed before the run

#### Scenario IFH-38: Reset deletes the history
- **GIVEN:** stored versions
- **WHEN:** `faber-memory reset` runs and the user confirms
- **THEN:** `faber-memory history` lists no versions

#### Scenario IFH-40: Tool list unchanged
- **GIVEN:** a damaged `.claude/CLAUDE.md`
- **WHEN:** an MCP client requests the tool list
- **THEN:** it lists exactly `memory_search`, `memory_get` and `memory_propose`, identical to the list without damage

#### Scenario IFH-41: README story
- **GIVEN:** the released package
- **WHEN:** `README.md` is read
- **THEN:** it has a plain-language story about recovering an overwritten instruction file and a comparison-table row for it

#### Scenario IFH-42: Guide section
- **GIVEN:** the released package
- **WHEN:** `docs/guide.md` is read
- **THEN:** it has a section naming the tracked files, when versions are taken, the damage rules, `history` and `restore`, `history.keep`, and that only the later of two changes between session starts is kept

#### Scenario IFH-43: Help text
- **GIVEN:** the installed CLI
- **WHEN:** `faber-memory history --help` runs
- **THEN:** it states that only the later of two changes between session starts is kept

### Group B: Boundary & Edge Cases

#### Scenario IFH-44: Unwiring is not damage
- **GIVEN:** a wired `.claude/CLAUDE.md` with versions
- **WHEN:** `faber-memory init --undo --engine claude-code` runs and the server starts
- **THEN:** the `initialize` response has no server instructions

#### Scenario IFH-45: Baseline for a file that never had the block
- **GIVEN:** two versions of `.gemini/GEMINI.md` without the managed block, 1,000 then 1,100 bytes, and no explicit `--accept`
- **WHEN:** the file becomes 525 bytes and the server starts
- **THEN:** the newest version is marked damaged with reason `size drop` (comparing against the 1,100-byte baseline, not 1,000)

#### Scenario IFH-09: Baseline survives pruning
- **GIVEN:** `history.keep: 3` and a baseline that is the 3rd newest version
- **WHEN:** the file changes and the server starts twice
- **THEN:** the baseline version is still listed

#### Scenario IFH-14: Small files are not flagged by size
- **GIVEN:** a baseline of 150 bytes without the managed block
- **WHEN:** the file becomes 40 bytes and the server starts
- **THEN:** the newest version is not marked damaged

#### Scenario IFH-15: Damage is sticky
- **GIVEN:** a damaged `.claude/CLAUDE.md` whose block is missing
- **WHEN:** the file gets another small edit without the block and the server starts
- **THEN:** the newest version is still marked damaged

#### Scenario IFH-18: Deleted file
- **GIVEN:** a tracked `.claude/CLAUDE.md` with versions
- **WHEN:** the file is deleted and the server starts twice
- **THEN:** the history shows one `deleted` record and the file is marked damaged

#### Scenario IFH-28: Restore recreates a deleted file
- **GIVEN:** a deleted `.claude/CLAUDE.md` and a baseline version
- **WHEN:** `faber-memory restore claude-code --yes` runs
- **THEN:** the file exists again with the baseline content

#### Scenario IFH-35: Large file
- **GIVEN:** a `.claude/CLAUDE.md` of 2 MB
- **WHEN:** the server starts
- **THEN:** no version is stored for it and one warning names the file

#### Scenario IFH-36: Concurrent starts
- **GIVEN:** a changed tracked file
- **WHEN:** two servers start at the same moment
- **THEN:** the file has exactly one new version and both servers serve their tools

### Group C: Validation & Error Handling

#### Scenario IFH-17: No stored content in reports
- **GIVEN:** a damaged `.claude/CLAUDE.md` whose stored versions contain the text `SECRET-MARKER`
- **WHEN:** the server's warning, `faber-memory doctor --json` and `faber-memory stats` are read
- **THEN:** none of them contains `SECRET-MARKER`

#### Scenario IFH-46: Listing is read-only
- **GIVEN:** a tracked file changed since its newest version
- **WHEN:** `faber-memory history claude-code` runs
- **THEN:** the number of versions is unchanged

#### Scenario IFH-47: Deletion record cannot be restored
- **GIVEN:** versions of `.claude/CLAUDE.md` where version 2 is a deletion record
- **WHEN:** `faber-memory restore claude-code --version 2 --yes` runs
- **THEN:** it exits non-zero and the file is unchanged

#### Scenario IFH-48: Purge one file's history
- **GIVEN:** three versions of `.claude/CLAUDE.md` and one of `.gemini/GEMINI.md`
- **WHEN:** `faber-memory history claude-code --clear --yes` runs
- **THEN:** `faber-memory history` shows 0 versions for `claude-code` and 1 for `antigravity`

#### Scenario IFH-29: No silent restore
- **GIVEN:** no terminal on stdin
- **WHEN:** `faber-memory restore claude-code` runs without `--yes`
- **THEN:** it exits non-zero, says confirmation is needed, and the file is unchanged

#### Scenario IFH-30: Nothing to restore
- **GIVEN:** no stored versions of `.claude/CLAUDE.md`
- **WHEN:** `faber-memory restore claude-code --yes` runs
- **THEN:** it exits non-zero and the file is unchanged

#### Scenario IFH-31: Engine without a tracked file
- **GIVEN:** any home
- **WHEN:** `faber-memory history cursor` runs
- **THEN:** it exits non-zero and lists `claude-code`, `antigravity` and `codex` as the engines with a tracked file

#### Scenario IFH-32: Invalid retention
- **GIVEN:** `history.keep: 0` in the config
- **WHEN:** the server starts
- **THEN:** one warning says the value is invalid and up to 10 versions are kept

#### Scenario IFH-33: Unreadable version list
- **GIVEN:** two stored versions and a version list that cannot be parsed
- **WHEN:** `faber-memory history claude-code` runs
- **THEN:** it lists both versions with trigger `unknown`

#### Scenario IFH-34: Storage failure is not fatal
- **GIVEN:** a history directory that cannot be written
- **WHEN:** the MCP server starts
- **THEN:** the server serves its 3 tools and logs one warning

#### Scenario IFH-37: Permissions
- **GIVEN:** a POSIX system and any stored version
- **WHEN:** its mode is read
- **THEN:** the file is 0600 and `state/history/` is 0700

#### Scenario IFH-39: Local only
- **GIVEN:** a personal memory repository with a remote and stored versions
- **WHEN:** an approve with push runs
- **THEN:** no file under `state/history/` is staged, committed or pushed

#### Scenario IFH-49: Damaged snapshot keeping the block never becomes its own baseline
- **GIVEN:** `history.keep: 1` and a 2,000-byte `.claude/CLAUDE.md` with the managed block stored at server start
- **WHEN:** the file shrinks to 600 bytes while keeping the managed block and the server starts twice
- **THEN:** both starts report `size drop` damage and `faber-memory restore claude-code --yes` restores the 2,000-byte baseline

#### Scenario IFH-50: Restore fails safe when history cannot be written
- **GIVEN:** a damaged `.claude/CLAUDE.md` whose current content is not yet in history and an unwritable history directory
- **WHEN:** `faber-memory restore claude-code --yes` runs
- **THEN:** it exits non-zero and leaves `.claude/CLAUDE.md` unchanged

#### Scenario IFH-51: Restore fails safe when live file exceeds 1 MB
- **GIVEN:** a baseline version of `.claude/CLAUDE.md` and a live `.claude/CLAUDE.md` larger than 1 MB
- **WHEN:** `faber-memory restore claude-code --yes` runs
- **THEN:** it exits non-zero and leaves the live `.claude/CLAUDE.md` unchanged

#### Scenario IFH-52: Accepted deletion clears damage and requires explicit version to restore
- **GIVEN:** a deleted `.claude/CLAUDE.md` with an earlier content version, after `faber-memory history claude-code --accept` runs
- **WHEN:** the server starts, `faber-memory doctor` runs, and `faber-memory restore claude-code --yes` runs without `--version`
- **THEN:** `initialize` has no server instructions, `doctor` does not report damage, and default `restore` exits non-zero instructing the user to pass `--version <n>`

#### Scenario IFH-53: Restore aborts on stale confirmation
- **GIVEN:** a `faber-memory restore claude-code --version 2` prompt waiting for confirmation
- **WHEN:** the live `.claude/CLAUDE.md` is modified (or `history claude-code --clear --yes` runs) before the user confirms
- **THEN:** `restore` exits non-zero without writing and tells the user to re-run

#### Scenario IFH-54: Manual repair clears damage
- **GIVEN:** a damaged `.claude/CLAUDE.md` whose managed block was removed
- **WHEN:** the user manually pastes back the baseline content in an editor and the server starts and `faber-memory doctor` runs
- **THEN:** `initialize` has no server instructions and `doctor` does not report damage

#### Scenario IFH-55: First tool error carries warnings for all damaged files once
- **GIVEN:** both `.claude/CLAUDE.md` and `.gemini/GEMINI.md` are damaged at server start
- **WHEN:** the agent calls `memory_get` with invalid arguments as its first tool call, followed by a valid `memory_search`
- **THEN:** the `memory_get` error response includes the warning naming both files and both restore commands, and the `memory_search` response does not repeat it

#### Scenario IFH-56: Rebuilt history preserves deletion vs empty file and stays read-only
- **GIVEN:** an unreadable version list alongside version files for a baseline, an existing 0-byte file, and a deletion record
- **WHEN:** `faber-memory history claude-code` runs and then `faber-memory restore claude-code --yes` runs
- **THEN:** `history` lists all three in order distinguishing `0 B` from `deleted` without modifying the unreadable list on disk, and default `restore` restores the baseline

#### Scenario IFH-57: Symlinked instruction file restore
- **GIVEN:** `~/.claude/CLAUDE.md` is a symlink to target file A with a stored baseline
- **WHEN:** `faber-memory restore claude-code --yes` runs
- **THEN:** `~/.claude/CLAUDE.md` remains a symlink to A and A holds the baseline content

#### Scenario IFH-58: Clear without confirmation changes nothing
- **GIVEN:** three versions of `.claude/CLAUDE.md` and one of `.gemini/GEMINI.md`
- **WHEN:** `faber-memory history claude-code --clear` runs without a terminal and without `--yes` (or is declined interactively)
- **THEN:** it exits non-zero and both `claude-code` and `antigravity` keep all their versions

#### Scenario IFH-59: Non-goal boundaries
- **GIVEN:** a project-level `CLAUDE.md`, a damaged `~/.claude/CLAUDE.md`, and an existing `~/.claude/CLAUDE.md.bak`
- **WHEN:** the MCP server starts and later `faber-memory restore claude-code --yes` runs
- **THEN:** the project `CLAUDE.md` is not listed in `history`, server start does not modify `~/.claude/CLAUDE.md`, and `~/.claude/CLAUDE.md.bak` is unchanged

#### Scenario IFH-60: Rebuilt list preserves accepted vs unaccepted deletion
- **GIVEN:** two engines with identical stored version files (an earlier content version and a deletion record), where one engine ran `history <engine> --accept` on the deletion and the other did not, and both version lists are then made unreadable
- **WHEN:** the server starts and `faber-memory restore <engine> --yes` runs on each engine
- **THEN:** the accepted-deletion engine reports no damage and its default `restore` exits non-zero, while the unaccepted-deletion engine reports damage and its default `restore` restores the earlier content

#### Scenario IFH-61: Interactive restore aborts on symlink retargeting
- **GIVEN:** `~/.claude/CLAUDE.md` is a symlink to file A, file B has the exact same bytes as A, and interactive `faber-memory restore claude-code` is waiting for confirmation
- **WHEN:** `~/.claude/CLAUDE.md` is retargeted to file B before the user confirms
- **THEN:** `restore` exits non-zero without writing and both file A and file B remain unchanged

#### Scenario IFH-62: Live file stays writable (NG-01)
- **GIVEN:** `~/.claude/CLAUDE.md` with its initial file permissions
- **WHEN:** the MCP server starts and snapshots the file, and then an ordinary write modifies `~/.claude/CLAUDE.md`
- **THEN:** the file permissions are unchanged and the write succeeds

#### Scenario IFH-63: No background watching (NG-02)
- **GIVEN:** default retention and a tracked `~/.claude/CLAUDE.md` with one stored version holding original text A
- **WHEN:** the file is edited to intermediate text X, then edited again to final text Y, and then the MCP server starts
- **THEN:** `faber-memory history claude-code` lists exactly 2 versions, `--show 1` prints Y, and `--show 2` prints A (intermediate text X is never retained)

#### Scenario IFH-64: Failed `--accept` preserves previous baseline and damage
- **GIVEN:** a damaged `.claude/CLAUDE.md` whose live file exceeds 1 MB (or whose history directory is unwritable)
- **WHEN:** `faber-memory history claude-code --accept` runs and then the MCP server starts
- **THEN:** `--accept` exits non-zero reporting the failure, the previous baseline is unchanged, and the next server start still reports damage

#### Scenario IFH-65: Restore with small `history.keep` preserves both target and pre-restore snapshot
- **GIVEN:** `history.keep: 2`, an older baseline A (version 3), newer versions B (version 2) and C (version 1), and unsaved live content D
- **WHEN:** `faber-memory restore claude-code --version 2 --yes` runs
- **THEN:** `.claude/CLAUDE.md` equals B, B is the active baseline in history, and D is retained in history and recoverable

#### Scenario IFH-66: Unrelated or no-op `init` does not clear damage
- **GIVEN:** a damaged `~/.claude/CLAUDE.md` with a stored baseline
- **WHEN:** `faber-memory init --engine cursor` runs (or a preview / no-op `init` runs without modifying `~/.claude/CLAUDE.md`) and then the MCP server starts
- **THEN:** `~/.claude/CLAUDE.md` remains damaged with its previous baseline intact and `initialize` still carries its restore warning

#### Scenario IFH-67: `reset` coordinates with in-flight snapshots
- **GIVEN:** a tracked `~/.claude/CLAUDE.md` whose MCP server startup snapshot has read the pre-reset bytes and is paused before storing them
- **WHEN:** confirmed `faber-memory reset` runs and the overlapping startup finishes, and later a new independent MCP server session starts
- **THEN:** after `reset` and the overlapping startup complete, no pre-reset version survives in history; after the later independent session starts, the current file is captured normally

#### Scenario IFH-68: Damage remains visible during contention
- **GIVEN:** a readable baseline holding the managed block and a live file missing it
- **WHEN:** startup cannot acquire history coordination while both versions remain readable
- **THEN:** the initialize instructions name the damaged file and its restore command

#### Scenario IFH-69: A stale init plan preserves the user's edit
- **GIVEN:** init has read the original instruction file
- **WHEN:** the user saves new text while init waits and history coordination times out
- **THEN:** the live file still contains the user's saved text

#### Scenario IFH-70: Restore rejects unavailable baseline publication
- **GIVEN:** two stored content versions, live bytes matching the newest version and a read-only history directory
- **WHEN:** the user restores the older version with confirmation
- **THEN:** the live file still contains the newer version

#### Scenario IFH-71: An interrupted promotion can be recovered
- **GIVEN:** only one tracked file exists; a confirmed restore wrote an older version lacking the managed block while the prior baseline held it, then stopped before promotion, with no later edit
- **WHEN:** history storage is available and the next server session starts
- **THEN:** history marks that exact older stored version as the baseline

#### Scenario IFH-72: Abandoned coordination recovers after PID reuse
- **GIVEN:** a previous writer exited and its process identifier now belongs to an unrelated live process
- **WHEN:** a later session captures a changed file without other history writers
- **THEN:** the changed file appears in history

#### Scenario IFH-73: Aliases coordinate one history
- **GIVEN:** two paths lead to the same existing history home
- **WHEN:** two sessions using those paths concurrently capture identical new bytes
- **THEN:** the history contains exactly one new version of those bytes

#### Scenario IFH-74: A waiting session cannot displace a live writer
- **GIVEN:** a live writer is paused after reading the instruction file and the user then saves distinct bytes B
- **WHEN:** a second server starts and its wait limit expires while the first writer is still paused
- **THEN:** before the first writer resumes, no version containing B has appeared in history

### Group D: Codex instruction file (amendment 2026-12-24)

#### Scenario IFH-75: Server start stores a Codex version
- **GIVEN:** a home with `.codex/AGENTS.md` and no history
- **WHEN:** the MCP server starts and then `faber-memory history` runs
- **THEN:** one version of the Codex file is stored and the overview lists `codex` with its path

#### Scenario IFH-76: A damaged Codex file reaches `initialize`
- **GIVEN:** a stored baseline of `.codex/AGENTS.md` holding the managed block and a live file overwritten without it
- **WHEN:** the MCP server starts
- **THEN:** the `initialize` instructions name the file and `faber-memory restore codex`

#### Scenario IFH-77: `doctor` reports a damaged Codex file
- **GIVEN:** the same damaged Codex file
- **WHEN:** `doctor` runs
- **THEN:** the wiring check is `FAIL` and names the file and `faber-memory restore codex`

#### Scenario IFH-78: A recompile is not damage
- **GIVEN:** a tracked, undamaged Codex file whose managed block holds a large inlined index, and a compile that produces an index less than half that size
- **WHEN:** `compile` rewrites the block and the MCP server then starts
- **THEN:** history holds the pre-write content and the post-write content as the newest version with trigger `compile`, which is the baseline, and no damage warning appears

#### Scenario IFH-79: Damage after a recompile is still reported
- **GIVEN:** the state after `IFH-78`
- **WHEN:** another writer overwrites the file without the managed block and the MCP server starts
- **THEN:** the `initialize` instructions report the file as damaged

#### Scenario IFH-80: A recompile does not hide earlier damage
- **GIVEN:** a Codex file damaged by an outside edit that kept a managed block but cut the user's own rules below half the baseline size
- **WHEN:** `compile` rewrites the block so that the file grows past half the baseline size, and `restore codex --yes` runs before the next server start
- **THEN:** the live file holds the baseline's user rules again, because the rewrite did not make the damaged bytes the baseline

#### Scenario IFH-81: Antigravity recompile is not damage
- **GIVEN:** a tracked, undamaged `.gemini/GEMINI.md` with a large inlined index and a compile that produces an index less than half that size
- **WHEN:** `compile` rewrites the block and the MCP server then starts
- **THEN:** no damage warning appears

#### Scenario IFH-82: `init` for Codex stores versions
- **GIVEN:** a `.codex/AGENTS.md` holding the user's own rules
- **WHEN:** `init --engine codex` runs
- **THEN:** history holds the original text with trigger `init` and the wired file as the baseline

#### Scenario IFH-83: `init --undo` for Codex stores a version
- **GIVEN:** a wired Codex file
- **WHEN:** `init --undo --engine codex` runs
- **THEN:** a version with trigger `init-undo` is stored and the file is not reported as damaged

#### Scenario IFH-84: `restore` for Codex
- **GIVEN:** a Codex baseline holding the managed block and a live file overwritten without it
- **WHEN:** `restore codex --yes` runs
- **THEN:** the live file holds the baseline bytes again

#### Scenario IFH-85: `--accept` for Codex
- **GIVEN:** the same damaged Codex file
- **WHEN:** `history codex --accept` runs
- **THEN:** the file is unchanged and later starts report no damage

#### Scenario IFH-86: `--clear` for Codex
- **GIVEN:** several stored Codex versions
- **WHEN:** `history codex --clear --yes` runs
- **THEN:** no Codex version remains and the other engines' versions are intact

#### Scenario IFH-87: A relocated Codex home is not tracked
- **GIVEN:** `CODEX_HOME` points to a folder with its own `AGENTS.md`, and `~/.codex/AGENTS.md` does not exist
- **WHEN:** the MCP server starts
- **THEN:** no Codex version is stored

#### Scenario IFH-88: Docs cover Codex
- **GIVEN:** `README.md`, `docs/how-it-works.md` and `docs/guide.md`
- **WHEN:** their tracked-files statements are read
- **THEN:** each names `~/.codex/AGENTS.md`, and none says Codex is not covered
