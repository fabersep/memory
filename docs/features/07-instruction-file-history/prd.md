---
id: feature.instruction-file-history.prd
type: prd
feature: instruction-file-history
status: in_review
last_updated: 2026-12-03
---

# FaberSEP Memory: Instruction-File History — Product Requirements Document (PRD)

> **Draft, in review.** **Purpose:** Keeps the last versions of every global instruction file FaberSEP Memory wires into an engine (`~/.claude/CLAUDE.md`, `~/.gemini/GEMINI.md`), warns when such a file is damaged, and restores any kept version with one command (**WHAT** and **WHY**). Verification scenarios live in [acceptance_criteria.md](acceptance_criteria.md) (`IFH-` prefix).
>
> This feature amends `01-core-memory` (MCP server start and `initialize` response), `02-metrics-and-stats` (`doctor` wiring check), and `init` / `init --undo` / `reset`. Where this document and those specs differ, this document wins for the cases it names.

---

## 1. Capability Scope Matrix

| Capability | Target Release | Priority | Primary User / Caller | Status |
| :--- | :--- | :--- | :--- | :--- |
| **Version snapshots of wired instruction files (last 10 per file)** | next minor | `P0 (Must Have)` | Solo developer | `Planned` |
| **Damage warning at session start and in `doctor`** | next minor | `P0 (Must Have)` | AI coding agents, solo developer | `Planned` |
| **`faber-memory history` and `faber-memory restore`** | next minor | `P0 (Must Have)` | Solo developer | `Planned` |
| **README story and guide section** | next minor | `P1 (Should Have)` | Readers comparing memory tools | `Planned` |

---

## 2. Problem Statement & Value

### 2.1 Problem

1. **One write wipes the wiring.** A global instruction file such as `~/.claude/CLAUDE.md` holds the user's own rules and the managed block that loads the startup index. Any agent with a file-write tool can overwrite the whole file. When that happens the startup index stops loading in every project, nothing reports it, and the earlier text is gone unless the user kept a copy.
2. **The only backup is the first one.** `init` writes `<file>.bak` once, the first time it edits a file, and never replaces it. Every later change, by agents, editors or other installers, is not kept anywhere.

### 2.2 Expected Outcome

- Every wired instruction file has its last 10 distinct versions kept on the machine.
- When the file loses the managed block, shrinks sharply or is deleted, the next session's agent is told to tell the user, and `doctor` reports it with the restore command.
- One command lists the versions and one restores any of them; the version being replaced is kept too, so a restore can itself be undone.

---

## 3. Explicit Non-Goals

- **NG-01: Preventing the write.** No file locks, permission changes or hooks into an engine's tools; this feature detects and recovers.
- **NG-02: Continuous watching.** No file watcher or background process ("keep it thin"); versions are taken only at the moments `FR-02` names.
- **NG-03: Project files.** Repository `AGENTS.md` / `CLAUDE.md` are under the project's own Git and are not tracked.
- **NG-04: Automatic restore.** A changed file is never rewritten without the user's command; the change may be the user's own.
- **NG-05: Syncing history.** Versions stay on the machine; they are never committed to a memory repository or pushed to a remote.
- **NG-06: A new MCP tool or a changing tool list.** The server keeps exactly 3 tools and its tool list never changes with the warning.
- **NG-07: Replacing `.bak`.** The `.bak` that `init` writes keeps its current behavior.

---

## 4. Functional Requirements

### FR-01: Which files are tracked
- Tracked files are the user-level instruction files of the engines whose `init` wiring writes one: today `claude-code` (`~/.claude/CLAUDE.md`) and `antigravity` (`~/.gemini/GEMINI.md`), under the user home (`FABER_USER_HOME` respected). Engines that are wired through MCP only (`claude-desktop`, `cursor`) or not at all (`codex`) have no tracked file.
- A file is tracked whether or not it holds the managed block today. A file that has never existed is not tracked until it appears.
- `history` and `restore` on an engine without a tracked file exit non-zero with a message that lists the engines that have one.

### FR-02: When a version is taken
- A version is taken (a) when the MCP server starts, before it answers `initialize` — that is, at the start of every session of any engine that loads the faber-memory server (Claude Code, Antigravity or another MCP client), covering every tracked file, not only the starting engine's; (b) by `init` and `init --undo`, before and after each writes the file; (c) by `restore`, before it writes; (d) by `history <engine> --accept`. Listing, `--show`, `--diff` and `--json` are read-only and never store a version.
- `doctor` never writes a version; it compares the live file with the stored history read-only.
- A version is stored only when the file differs from the newest stored version (content hash). A file that is missing while the newest stored version has content is stored once as a **deletion** record; repeated starts while it stays missing store nothing more.
- Taking versions adds no wait beyond the server's existing startup budget; a failure to read or store a version is logged once and never stops the server or the command.
- Files larger than 1 MB are not stored; one warning names the file.

### FR-03: Where and how many
- Versions live in the state directory under `state/history/<engine>/`, one file per version, with a small per-engine list of time, size, content hash, managed-block present yes/no, trigger (`server-start`, `init`, `init-undo`, `restore`, `accept`), and which version is the accepted baseline.
- The newest 10 versions per file are kept by default; `history.keep` in the config sets 1–100, and any other value is rejected with a message and the default is used. The accepted baseline is never deleted by pruning, even when older than the newest 10.
- When the list is unreadable it is rebuilt from the version files present: time and hash from the files, trigger `unknown`, and the baseline is chosen by the `FR-04` fallback.
- Two servers starting at once never lose a version: storing is serialized per engine, and pruning a file that is already gone is not an error.
- On POSIX systems version files are user-only (0600) and the directory 0700; on Windows default permissions apply.
- Reset (`faber-memory reset`) deletes `state/history/` together with the rest of the state it already deletes.

### FR-04: Damage detection and warning
- The newest version is compared with the **baseline**: the version last set by `history <engine> --accept`, `restore`, `init` or `init --undo` (each makes the content it leaves on disk the baseline, so intended wiring and unwiring never count as damage); without one, the newest version that holds the managed block; without that, the oldest stored version that is not a deletion record. A file is **damaged** when the baseline holds the managed block and the current file does not; or the current file is less than half the baseline's size in bytes and the baseline is at least 200 bytes; or the file was deleted.
- The file stays damaged until it is restored or accepted; further edits that still lack the block do not clear the warning.
- When a file is damaged at server start, the `initialize` response carries server instructions that name the file, what happened (block missing / size drop / deleted) and the `faber-memory restore <engine>` command, and ask the agent to tell the user in one line. Without damage the `initialize` response is unchanged. The same text is also returned once with the first tool response of the session.
- `doctor`'s wiring check reports a damaged file with the same restore command, as `FAIL` (`OQ-6`).
- Warnings, `doctor` output and `stats` never include the content of a stored version; they name the file, the version number and the size only.

### FR-05: `faber-memory history`
- `faber-memory history` with no engine prints one line per tracked file: engine, path, number of versions, damaged yes/no.
- `faber-memory history <engine>` lists the versions newest first: number (1 = newest), local time, size, block yes/no, trigger, a baseline marker and a damaged marker. A deletion record shows as `deleted`.
- `--show <n>` prints version `n` (for a deletion record: that the file was deleted at that time); `--diff <n>` prints a unified diff from version `n` to the current file; `--json` prints the same data for scripts.
- `faber-memory history <engine> --clear` deletes every stored version of that file after confirmation (`--yes` skips it; without a terminal and without `--yes` it changes nothing) (`OQ-7`).
- `faber-memory history <engine> --accept` stores the current file as a version with trigger `accept` when it differs from the newest stored version, and makes it the baseline without changing the file; the damage warning stops.

### FR-06: `faber-memory restore`
- `faber-memory restore <engine> [--version <n>]` restores version `n`; by default the baseline. When there is no version to restore (no history, or only deletion records), or version `n` is a deletion record or does not exist, it exits non-zero and changes nothing.
- It prints the diff from the current file to the chosen version and asks for confirmation; `--yes` skips the question. Without a terminal and without `--yes` it exits non-zero and changes nothing.
- Before writing, the current file (or its absence) is in the history: it is stored with trigger `restore` unless it equals the newest stored version, which already holds it. When the file is missing, `restore` recreates it and any missing parent directory.
- The restored version becomes the baseline. The command prints the restored path and that the change applies from the next session.

### FR-07: README and guide
- `README.md` gains a short plain-language story: an agent overwrote your global instruction file; FaberSEP Memory kept the earlier versions, told you at the next session, and one command brought the file back. The comparison table gets a row for recovering an overwritten instruction file.
- `docs/guide.md` gets the technical section: tracked files, when versions are taken, damage rules, `history` and `restore` options, `history.keep`, and the coverage limit (`FR-08`).

### FR-08: Coverage limit stated
- `history --help` and `docs/guide.md` state that versions are taken only at session start and before the commands in `FR-02`, so of two changes made between two such moments only the later one is kept.

---

## 5. Primary User / Execution Flow

```mermaid
flowchart TD
    A["Session starts: MCP server starts"] --> B["Store a version of each tracked file if it changed"]
    B --> C{"Damaged vs baseline?"}
    C -->|No| D["initialize response unchanged"]
    C -->|Yes| E["initialize carries the warning and restore command"]
    E --> F["Agent tells the user"]
    F --> G{"User's choice"}
    G -->|"restore"| H["Current file kept as a version, baseline written back"]
    G -->|"history --accept"| I["Newest version becomes the baseline"]
```

---

## 6. Edge Cases & Failure Modes

| Case | Behavior |
| :--- | :--- |
| Two sessions start at once | Storing is serialized per engine; each file content is stored once; pruning tolerates a file already removed. |
| The user edits the file on purpose and removes the block | Warning shows until `restore` or `history <engine> --accept`; nothing is rewritten. |
| A file that never had the managed block | The block rule does not apply; the size and deletion rules do. |
| The file is deleted and stays deleted | One deletion record; warning until restore or accept. |
| Unreadable version list | Rebuilt from the version files (`FR-03`); one warning logged. |
| File over 1 MB | Not stored; one warning names the file. |
| A secret pasted into the instruction file | Kept in local versions with user-only permissions; removed by `reset` or by `history <engine> --clear` (`FR-05`). |

---

## 7. Open Questions & Dependencies

| ID | Question / Dependency | Impact | Status |
| :--- | :--- | :--- | :--- |
| **OQ-1** | Keep 10 versions per file by default. | Disk / recovery depth | `Resolved (owner, 2026-12-03): yes.` |
| **OQ-2** | Warn only, never auto-restore (`NG-04`). | Safety vs convenience | `Resolved (owner, 2026-12-03): yes.` |
| **OQ-3** | Track only engine instruction files, not engine settings files (for example `~/.claude/settings.json`). | Scope | `Resolved (owner, 2026-12-03): yes.` |
| **OQ-4** | Keep versions local only, never pushed (`NG-05`). | Privacy / cross-machine recovery | `Resolved (owner, 2026-12-03): yes.` |
| **OQ-5** | Put the damage warning in the `initialize` server instructions only while a file is damaged (changes that session's prompt prefix), in addition to the first tool response. | Reach vs prompt-cache stability | `Resolved (owner, 2026-12-03): yes.` |
| **OQ-6** | `doctor` level for a damaged file: `FAIL` (non-zero exit) or `WARN` like other wiring checks. | Visibility | `Resolved (owner, 2026-12-03): FAIL.` |
| **OQ-7** | Add `history <engine> --clear` to delete all versions of one file. | Privacy | `Resolved (owner, 2026-12-03): yes.` |
