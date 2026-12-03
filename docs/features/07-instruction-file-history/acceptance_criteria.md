---
id: feature.instruction-file-history.acceptance_criteria
type: acceptance_criteria
feature: instruction-file-history
status: in_review
last_updated: 2026-12-03
---

# FaberSEP Memory: Instruction-File History — Acceptance Criteria (BDD)

> **Draft, in review.** Defines the testable behavioural contract for `07-instruction-file-history` ([prd.md](prd.md)) using atomic **GIVEN / WHEN / THEN** scenarios. Scenario IDs use the prefix `IFH-`.

---

## 1. Scenario Coverage & Traceability Matrix

| Scenario ID | Requirement | Group | Summary | Status |
| :--- | :--- | :--- | :--- | :--- |
| `IFH-01` | `FR-01`, `FR-02` | Happy Path | Server start stores a first version of each existing engine instruction file | `Planned` |
| `IFH-02` | `FR-02` | Happy Path | An unchanged file stores no new version | `Planned` |
| `IFH-03` | `FR-03` | Happy Path | The 11th distinct version deletes the oldest; `history.keep` changes the limit | `Planned` |
| `IFH-04` | `FR-03` | Security | Version files are 0600, the directory 0700 | `Planned` |
| `IFH-05` | `FR-04` | Happy Path | A file overwritten without its managed block raises a startup warning with the restore command | `Planned` |
| `IFH-06` | `FR-04` | Happy Path | A file that shrinks below half its size raises the warning | `Planned` |
| `IFH-07` | `FR-04` | Happy Path | `doctor` fails for a damaged file and prints the restore command | `Planned` |
| `IFH-08` | `FR-04` | Happy Path | `history --accept` clears the warning without rewriting the file | `Planned` |
| `IFH-09` | `FR-05` | Happy Path | `history` lists versions newest first with block and damaged markers; `--show`, `--diff`, `--json` | `Planned` |
| `IFH-10` | `FR-06` | Happy Path | `restore --yes` writes the last good version and keeps the replaced content as a version | `Planned` |
| `IFH-11` | `FR-06` | Error Handling | `restore` without a terminal and without `--yes` changes nothing | `Planned` |
| `IFH-12` | `FR-02` | Error Handling | A snapshot write failure never stops the server | `Planned` |
| `IFH-13` | `FR-03`, edge | Error Handling | A corrupt `index.json` is rebuilt from the version files | `Planned` |
| `IFH-14` | Non-goal | Happy Path | Versions are never staged, committed or pushed to a memory repository | `Planned` |
| `IFH-15` | `FR-02` | Happy Path | A session of an engine other than Claude Code also stores versions of every engine's file | `Planned` |
| `IFH-16` | `FR-07`, `FR-08` | Happy Path | README has the protection section and comparison row; help and README state the coverage limit | `Planned` |

---

## 2. Scenarios

#### Scenario IFH-01: First snapshot at server start
- **GIVEN:** a home with `.claude/CLAUDE.md` and `.gemini/GEMINI.md` and an empty history
- **WHEN:** the MCP server starts
- **THEN:** each file has one version under `state/history/<engine>/` with trigger `server-start`, and the server's start time stays within its startup budget

#### Scenario IFH-02: No duplicate versions
- **GIVEN:** a tracked file with one kept version
- **WHEN:** the server starts again with the file unchanged
- **THEN:** the history still holds one version

#### Scenario IFH-03: Retention
- **GIVEN:** a tracked file with 10 kept versions and the default config
- **WHEN:** the file changes and the server starts
- **THEN:** 10 versions are kept and the oldest is gone; with `history.keep: 3` the next stored version leaves 3

#### Scenario IFH-04: Permissions
- **GIVEN:** any stored version
- **WHEN:** its mode is read
- **THEN:** the file is 0600 and `state/history/` is 0700

#### Scenario IFH-05: Block lost
- **GIVEN:** a kept version of `.claude/CLAUDE.md` that holds the managed block
- **WHEN:** the file is replaced by text without the block and the server starts
- **THEN:** the startup warning names the file, says the managed block is missing, and gives `faber-memory restore claude-code --version 2`

#### Scenario IFH-06: Sharp shrink
- **GIVEN:** a kept version of 2,000 bytes with no managed block
- **WHEN:** the file becomes 600 bytes and the server starts
- **THEN:** the startup warning reports a size drop and gives the restore command

#### Scenario IFH-07: Doctor
- **GIVEN:** a damaged tracked file
- **WHEN:** `faber-memory doctor` runs
- **THEN:** the wiring check fails and prints the same restore command

#### Scenario IFH-08: Accepting a change
- **GIVEN:** a damaged tracked file the user changed on purpose
- **WHEN:** the user runs `faber-memory history claude-code --accept`
- **THEN:** the file is unchanged, the newest version becomes the baseline, and the next server start shows no warning

#### Scenario IFH-09: Listing
- **GIVEN:** three kept versions, the newest damaged
- **WHEN:** `faber-memory history claude-code` runs
- **THEN:** it lists versions 1–3 newest first with time, size, block yes/no, trigger, and marks version 1 damaged; `--show 2` prints version 2, `--diff 2` prints a diff to the current file, and `--json` returns the same rows

#### Scenario IFH-10: Restore
- **GIVEN:** a damaged `.claude/CLAUDE.md` and a good version 2
- **WHEN:** `faber-memory restore claude-code --yes` runs
- **THEN:** the file equals version 2, the replaced content is stored as a new version with trigger `restore`, and the next server start shows no warning

#### Scenario IFH-11: No silent restore
- **GIVEN:** no terminal on stdin
- **WHEN:** `faber-memory restore claude-code` runs without `--yes`
- **THEN:** it exits non-zero, prints that confirmation is needed, and the file is unchanged

#### Scenario IFH-12: Snapshot failure is not fatal
- **GIVEN:** a history directory that cannot be written
- **WHEN:** the MCP server starts
- **THEN:** the server serves its 3 tools and logs one warning

#### Scenario IFH-13: Corrupt index
- **GIVEN:** two version files and an `index.json` that is not valid JSON
- **WHEN:** `faber-memory history claude-code` runs
- **THEN:** it lists both versions and rewrites a valid `index.json`

#### Scenario IFH-14: Local only
- **GIVEN:** a personal memory repository with a remote and stored versions
- **WHEN:** an approve with push runs
- **THEN:** no file under `state/history/` is staged, committed or pushed

#### Scenario IFH-15: Any engine's session takes the snapshot
- **GIVEN:** changed `.claude/CLAUDE.md` and `.gemini/GEMINI.md` and an MCP server started by an Antigravity session
- **WHEN:** the server starts
- **THEN:** both files get a new version with trigger `server-start`

#### Scenario IFH-16: README and coverage limit
- **GIVEN:** the released package
- **WHEN:** the README and `faber-memory history --help` are read
- **THEN:** the README has the instruction-file protection section and a comparison-table row, and both texts state that only the later of two changes between session starts is kept
