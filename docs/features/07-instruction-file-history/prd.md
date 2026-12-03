---
id: feature.instruction-file-history.prd
type: prd
feature: instruction-file-history
status: in_review
last_updated: 2026-12-03
---

# FaberSEP Memory: Instruction-File History — Product Requirements Document (PRD)

> **Draft, in review.** **Purpose:** Keeps the last versions of every global instruction file FaberSEP Memory wires into an engine (for example `~/.claude/CLAUDE.md`, `~/.gemini/GEMINI.md`), warns when such a file loses its managed block or most of its content, and restores any kept version with one command (**WHAT** and **WHY**). Verification scenarios live in [acceptance_criteria.md](acceptance_criteria.md) (`IFH-` prefix).
>
> This feature amends `01-core-memory` (MCP server start), `02-metrics-and-stats` (`doctor` wiring check) and `init` (backups). Where this document and those specs differ, this document wins for the cases it names.

---

## 1. Capability Scope Matrix

| Capability | Target Release | Priority | Primary User / Caller | Status |
| :--- | :--- | :--- | :--- | :--- |
| **Version snapshots of wired instruction files (last 10 per file)** | next minor | `P0 (Must Have)` | Solo developer | `Planned` |
| **Damage warning at session start and in `doctor`** | next minor | `P0 (Must Have)` | AI coding agents, solo developer | `Planned` |
| **`faber-memory history` and `faber-memory restore`** | next minor | `P0 (Must Have)` | Solo developer | `Planned` |
| **README section on instruction-file protection** | next minor | `P1 (Should Have)` | Readers comparing memory tools | `Planned` |

---

## 2. Problem Statement & Value

### 2.1 Problem

1. **One write wipes the wiring.** A global instruction file such as `~/.claude/CLAUDE.md` holds the user's own rules and the managed block that loads the startup index. Any agent with a file-write tool can overwrite the whole file. When that happens the startup index stops loading in every project, nothing reports it, and the earlier text is gone unless the user kept a copy.
2. **`init` keeps only one backup.** `init` writes `<file>.bak` once, before its own edit. Later edits by agents, editors or other installers are never kept, and a second `init` overwrites the backup.

### 2.2 Expected Outcome

- Every wired instruction file has its last 10 distinct versions kept locally.
- When the file loses the managed block or shrinks sharply, the next session's agent tells the user, and `doctor` fails with the restore command.
- One command shows the versions and restores any of them; the version being replaced is kept too, so a restore can itself be undone.

---

## 3. Explicit Non-Goals

- **Preventing the write.** No file locks, permission changes or hooks into an engine's tools; this feature detects and recovers.
- **Project files.** Repository `AGENTS.md` / `CLAUDE.md` are under the project's own Git; they are not tracked here.
- **Automatic restore.** A changed file is never rewritten without the user's command; the change may be the user's own.
- **Syncing history.** Versions stay on the machine; they are never committed to a memory repository or pushed to a remote.
- **A new MCP tool.** The server keeps exactly 3 tools.

---

## 4. Functional Requirements

### FR-01: Which files are tracked
- Tracked files are the instruction files of the engines `init` supports, at the paths `init` uses for each engine under the user home (`FABER_USER_HOME` respected), whether or not the file holds a managed block today.
- A file that does not exist is not tracked until it appears; a file that disappears is recorded as a deletion event in the history (no content).

### FR-02: When a version is taken
- A snapshot is taken (a) when the MCP server starts, before the startup pull — that is, at the start of every session of any engine that loads the faber-memory MCP server (Claude Code, Antigravity or another MCP client), and it covers the files of every supported engine, not only the one starting; (b) by `init`, `uninstall` and `restore`, before each writes the file; and (c) by `doctor` and `history`.
- A snapshot is stored only when the file's content differs from the newest kept version (by SHA-256); otherwise nothing is written.
- Taking snapshots never delays the MCP server's start beyond its existing startup budget; a failure to read or write a snapshot is logged and never stops the server or the command.

### FR-03: Where and how many
- Versions live under the state directory: `state/history/<engine>/<UTC timestamp>-<sha8>.md`, plus one `index.json` per engine listing timestamp, size, hash, whether the managed block was present, and the trigger (`server-start`, `init`, `uninstall`, `restore`, `doctor`, `history`).
- The newest 10 versions per file are kept by default; `history.keep` in the config sets 1–100. Older versions are deleted when a new one is stored.
- Files are written with user-only permissions (0600; directory 0700).

### FR-04: Damage warning
- At server start the newest version is compared with the previous one. The file counts as **damaged** when the previous version had the managed block and the newest does not, or when the newest is less than half the size of the previous one, or when the file was deleted.
- When damaged, the server adds a startup warning that the agent sees: which file, what changed (block missing / size drop / deleted), and the exact `faber-memory restore` command for the last good version. The tool instruction asks the agent to tell the user in one line.
- `doctor`'s wiring check fails for a damaged file with the same restore command.
- The warning stops once the file is restored, or once the user confirms the change with `faber-memory history --accept <engine>`, which marks the newest version as the new baseline.

### FR-05: `faber-memory history`
- `faber-memory history [engine]` lists the kept versions newest first: number (1 = newest), local time, size, block present yes/no, trigger, and a damaged marker.
- `faber-memory history <engine> --show <n>` prints version `n`; `--diff <n>` prints a unified diff from version `n` to the current file.
- `--json` prints the same data for scripts.

### FR-06: `faber-memory restore`
- `faber-memory restore <engine> [--version <n>]` restores version `n`, by default the newest version that is not damaged.
- It prints the diff from the current file to the chosen version and asks for confirmation; `--yes` skips the question. Without a terminal and without `--yes` it stops and changes nothing.
- Before writing, the current file is stored as a version (trigger `restore`), so the restore can be undone with another `restore`.
- After writing, it prints the restored path and a reminder that the change applies from the next session.

### FR-07: README section
- The README gains a short section on instruction-file protection: what is kept (last versions of each engine's global instruction file), when (every session start of any engine that loads the server, and before `init`, `uninstall` and `restore`), what warns (missing managed block, sharp shrink, deletion), how to list and restore (`history`, `restore`), and what it does not do (it does not block writes, it never restores without the user's command).
- The README's comparison table gets a row for it, so a reader sees that a built-in agent memory file overwritten by any tool can be recovered.

### FR-08: Coverage limits stated
- `history --help` and the README state the coverage limit: a version is taken only at session start and before the commands above, so two changes made between two session starts keep only the later one.

---

## 5. Edge Cases

| Case | Behavior |
| :--- | :--- |
| Two sessions start at once | Each stores a version only if the hash differs; the index is written atomically (temp file + rename); a duplicate hash is never stored twice. |
| The file is edited by the user on purpose and loses the block | Warning shows until `restore` or `history --accept`; nothing is rewritten. |
| The engine was never wired by `init` | Its file is tracked if it exists; the block check is skipped, the size check applies. |
| Version store unreadable or corrupt `index.json` | Rebuilt from the version files present; a warning is logged. |
| Very large file (over 1 MB) | Not stored; one warning names the file. |

---

## 6. Open Questions

| ID | Question / Dependency | Impact | Status |
| :--- | :--- | :--- | :--- |
| **OQ-1** | Keep 10 versions per file by default. | Disk / recovery depth | `Open` |
| **OQ-2** | Warn only, never auto-restore (`FR-04`, non-goal). | Safety vs convenience | `Open` |
| **OQ-3** | Track only engine instruction files, not engine settings files (for example `~/.claude/settings.json`). | Scope | `Open` |
| **OQ-4** | Keep versions local only, never pushed. | Privacy / cross-machine recovery | `Open` |
