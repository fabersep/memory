---
id: feature.instruction-file-history.prd
type: prd
feature: instruction-file-history
status: approved
last_updated: 2026-12-24
---

# FaberSEP Memory: Instruction-File History — Product Requirements Document (PRD)

> **Approved 2026-12-04.** **Purpose:** Keeps the last versions of every global instruction file FaberSEP Memory wires into an engine (`~/.claude/CLAUDE.md`, `~/.gemini/GEMINI.md`, `~/.codex/AGENTS.md`), warns when such a file is damaged, and restores any kept version with one command (**WHAT** and **WHY**). Verification scenarios live in [acceptance_criteria.md](acceptance_criteria.md) (`IFH-` prefix).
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

- **NG-01: Preventing the write.** No locks on the live instruction file, permission changes or hooks into an engine's tools; this feature detects and recovers.
- **NG-02: Continuous watching.** No file watcher or background process ("keep it thin"); versions are taken only at the moments `FR-02` names.
- **NG-03: Project files.** Repository `AGENTS.md` / `CLAUDE.md` are under the project's own Git and are not tracked.
- **NG-04: Automatic restore.** A changed file is never rewritten without the user's command; the change may be the user's own.
- **NG-05: Syncing history.** Versions stay on the machine; they are never committed to a memory repository or pushed to a remote.
- **NG-06: A new MCP tool or a changing tool list.** The server keeps exactly 3 tools and its tool list never changes with the warning.
- **NG-07: Replacing `.bak`.** The `.bak` that `init` writes keeps its current behavior.

---

## 4. Functional Requirements

### FR-01: Which files are tracked
- Tracked files are the user-level instruction files of the engines whose `init` wiring writes one: today `claude-code` (`~/.claude/CLAUDE.md`), `antigravity` (`~/.gemini/GEMINI.md`) and `codex` (`~/.codex/AGENTS.md`), under the user home (`FABER_USER_HOME` respected). Engines that are wired through MCP only (`claude-desktop`, `cursor`) have no tracked file. The Codex path is the one `init` writes (`~/.codex/AGENTS.md` under the user home); the tool does not read `CODEX_HOME`, so a relocated Codex home is not tracked (amendment 2026-12-24; earlier text left Codex out of scope).
- A file is tracked whether or not it holds the managed block today. A file that has never existed is not tracked until it appears.
- `history` and `restore` on an engine without a tracked file exit non-zero with a message that lists the engines that have one.

### FR-02: When a version is taken
- A version is taken (a) when the MCP server starts, before it answers `initialize` — that is, at the start of every session of any engine that loads the faber-memory server (Claude Code, Antigravity or another MCP client), covering every tracked file, not only the starting engine's; (b) by `init` and `init --undo`, before and after each writes the file; (c) by `restore`, before it writes; (d) by `history <engine> --accept`; (e) by the tool's own rewrite of an inlined index block (`compile`, MCP server start, web UI; `FR-04`), before and after the write. Listing, `--show`, `--diff` and `--json` are read-only and never store a version.
- `doctor` never writes a version; it compares the live file with the stored history read-only.
- A version is stored only when the file differs from the newest stored version (content hash). A file that is missing while the newest stored version has content is stored once as a **deletion** record; repeated starts while it stays missing store nothing more.
- Taking versions adds no wait beyond the server's existing startup budget; for `server-start`, `init`, and `init --undo`, a failure to read or store a version is logged once and never stops the server or the command. `history --accept` (`FR-05`) and `restore` (`FR-06`) fail non-zero when they cannot store the required version.
- Files larger than 1 MB are not stored; one warning names the file.
- A delayed init must preserve any user edit made after it prepared its changes, including when history coordination fails.

### FR-03: Where and how many
- Versions live in the state directory under `state/history/<engine>/`, one file per version, with filenames that preserve monotonic order and distinguish deletion markers from existing empty files, alongside a small per-engine list of time, size, content hash, managed-block present yes/no, trigger (`server-start`, `init`, `init-undo`, `restore`, `accept`, `compile`), and a separate small baseline marker recording which version is the active baseline (so baseline identity — including an accepted deletion — survives an unreadable list).
- The newest 10 versions per file are kept by default; `history.keep` in the config sets 1–100, and any other value is rejected with a message and the default is used. The active baseline is never deleted by pruning, even when older than the newest `history.keep` versions (including `history.keep: 1`).
- When the list is unreadable it is rebuilt from the version files present: order, deletion-vs-empty status, time and hash from the files, trigger `unknown`, and the baseline from the baseline marker if readable and present (otherwise by the `FR-04` rebuild fallback). Read-only commands (`history`, `--show`, `--diff`, `--json`, `doctor`) rebuild in memory without writing to disk.
- Concurrent writers never lose a version or corrupt the list: all history mutations (`server-start`, `init`, `init --undo`, `compile`, `restore`, `accept`, `--clear`, and `reset`) are serialized per engine, and pruning a file that is already gone is not an error. Coordinating `reset` with in-flight mutations ensures a snapshot that read bytes before `reset` cannot repopulate history after `reset` completes; a later, independently started session captures normally.
- On POSIX systems version files are user-only (0600) and the directory 0700; on Windows default permissions apply.
- Reset (`faber-memory reset`) deletes `state/history/` together with the rest of the state it already deletes.
- All paths to the same history home coordinate as one. A dead writer must not indefinitely block later sessions after its PID is reused. A live writer keeps exclusive access.

### FR-04: Damage detection and warning
- Each tracked file has one pinned **baseline** version. When the first non-deletion version is stored, it becomes the baseline. `restore` and `history <engine> --accept` make the state they leave on disk the baseline; `init` and `init --undo` do so **only** for a tracked file that the command actually rewired or unwired and whose resulting state it recorded (never for other engines, preview/dry-run runs, or unchanged files), so intended wiring, unwiring, and accepted deletions never count as damage without silently clearing unrelated damage.
- On `server-start` (and in `doctor`), the live file is compared against the existing baseline **before** updating the baseline. A file is **damaged** when: (a) the baseline holds the managed block and the current file does not; or (b) the current file is less than half the baseline's size in bytes and the baseline is at least 200 bytes; or (c) the file was deleted while the baseline is not itself a deletion record.
- On `server-start`, if the file is **not** damaged and changed, the new version becomes the baseline; if the file **is** damaged, the baseline does not change (and stays protected from pruning under `FR-03`).
- **A recompile is not damage (amendment 2026-12-24).** Codex and Antigravity hold the compiled startup index inside the managed block, so it changes whenever the index is recompiled or a project space is enabled or disabled. Each such rewrite by the tool itself (`compile`, MCP server start, web UI) stores the file before and after the write with trigger `compile` (the before version only when it differs from the newest stored version, per `FR-02`). When the file was not damaged before the rewrite, the new state becomes the baseline, so a recompile never produces a damage warning, even when the new index is less than half the size of the old one. When the file was already damaged before the rewrite, the baseline does not change at the rewrite, so a recompile never makes damaged bytes the baseline (the warning itself still clears at a later start once the file no longer violates the damage rules, as for a manual repair). A failure to store a `compile` version is not reported and does not stop the rewrite; a later warning from the then-stale baseline is cleared by `history <engine> --accept`.
- Damage is sticky across further broken edits: editing a damaged file in a way that still violates any damage rule does not clear the warning. If the user manually repairs the file so it no longer violates any damage rule against the baseline, damage clears on the next `server-start` (which updates the baseline) and in `doctor` (`OQ-10`).
- When rebuilding an unreadable version list without a readable baseline marker (`FR-03`), the fallback baseline is chosen in order: (1) the newest non-deletion version holding the managed block that is not less than half the size of an earlier version of at least 200 bytes; (2) if all block-holding versions fail that size test, the newest non-deletion version holding the managed block; (3) without any block-holding version, the oldest non-deletion version; (4) if only deletion records exist, the newest deletion record.
- When one or more files are damaged at server start, the `initialize` response carries server instructions that name every damaged file, what happened (block missing / size drop / deleted) and its `faber-memory restore <engine>` command, and ask the agent to tell the user in one line. Without damage the `initialize` response is unchanged. The same text is also returned once with the **first tool response** of the session — including tool error responses (such as invalid arguments) — and is not repeated on later tool calls.
- Amended by [feature 16](../16-layered-index-guidance/prd.md) `FR-04`: the `initialize` instructions always open with a fixed layer guidance text; without damage they hold only that text, with damage the damage warning follows after a blank line. The first-tool-response repeat carries only the damage warning.
- `doctor`'s wiring check reports a damaged file with the same restore command, as `FAIL` (`OQ-6`).
- Warnings, `doctor` output and `stats` never include the content of a stored version; they may report metadata, damage reasons and recovery commands.
- When startup cannot acquire history coordination, it still checks readable live files against readable baselines and delivers the usual warnings.

### FR-05: `faber-memory history`
- `faber-memory history` with no engine prints one line per tracked file: engine, path, number of versions, damaged yes/no.
- `faber-memory history <engine>` lists the versions newest first: number (1 = newest), local time, size, block yes/no, trigger, a baseline marker and a damaged marker. A deletion record shows as `deleted`.
- `--show <n>` prints version `n` (for a deletion record: that the file was deleted at that time); `--diff <n>` prints a unified diff from version `n` to the current file; `--json` prints the same data for scripts.
- `faber-memory history <engine> --clear` deletes every stored version of that file after confirmation (`--yes` skips it; without a terminal and without `--yes` it changes nothing) (`OQ-7`).
- `faber-memory history <engine> --accept` stores the current file as a version with trigger `accept` when it differs from the newest stored version, and makes it the baseline without changing the file; the damage warning stops. If `--accept` cannot store the current file (for example, unwritable history directory or live file larger than 1 MB), it exits non-zero, reports the failure, and preserves the previous baseline and damage status.

### FR-06: `faber-memory restore`
- `faber-memory restore <engine> [--version <n>]` restores version `n`; by default the baseline. When there is no version to restore (no history, or only deletion records), when version `n` is a deletion record or does not exist, or when default `restore` runs after an accepted deletion (`OQ-9`), it exits non-zero, changes nothing, and (for an accepted deletion with earlier versions) tells the user to pass `--version <n>`.
- It resolves the target version's bytes and records both the live file's resolved destination path and its observed content hash, prints the diff from the current file to the chosen version, and asks for confirmation; `--yes` skips the question. Without a terminal and without `--yes` it exits non-zero and changes nothing.
- After confirmation, inside the per-engine lock (`FR-03`), `restore` verifies that the live file's resolved destination path and content hash still match what was observed before prompting and that the chosen target version still exists. If the live file changed, a symlink was retargeted, or history was modified/cleared in the meantime, `restore` exits non-zero without writing and tells the user to re-run.
- Before writing, the current file (or its absence) must be preserved in history: it is stored with trigger `restore` unless it already equals the newest stored version. If `restore` cannot store the current file (for example, unwritable history directory or live file larger than 1 MB), it exits non-zero and leaves the live file untouched (`OQ-8`). The selected target version is protected from pruning until after the write succeeds and it is promoted to the active baseline; pruning runs only after the restore succeeds.
- When the tracked path is a symlink, `restore` follows the symlink and writes the target so the link is preserved (matching `init`, `OQ-11`). When the file is missing, `restore` recreates it and any missing parent directory.
- The restored version becomes the baseline. The command prints the restored path and that the change applies from the next session.
- If baseline publication is unavailable before restore, the command fails before replacing the live file. If interrupted after replacement, the next startup reconciles the exact selected version before evaluating damage when storage is writable and live bytes still match. If live bytes have changed, discard the pending promotion and use normal damage detection without rewriting the live file.

### FR-07: README and guide
- `README.md` gains a short plain-language story: an agent overwrote your global instruction file; FaberSEP Memory kept the earlier versions, told you at the next session, and one command brought the file back. The comparison table gets a row for recovering an overwritten instruction file.
- `README.md`, `docs/how-it-works.md` and `docs/guide.md` name all three tracked files and no longer say Codex is not covered.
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
    G -->|"history --accept"| I["Current file becomes the baseline"]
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
| **OQ-8** | If `restore` cannot preserve the current file in history (unwritable history dir or live file > 1 MB), should it stop with the live file intact (default) or also offer an explicitly confirmed irreversible overwrite flag? | Data safety vs escape hatch | `Resolved (owner, 2026-12-03): fail safe (leave live file intact).` |
| **OQ-9** | After `history <engine> --accept` on a deleted file, should default `restore` exit non-zero and ask for `--version <n>` (default) or auto-pick the newest non-deletion version? | Restore predictability | `Resolved (owner, 2026-12-03): exit non-zero and ask for --version <n>.` |
| **OQ-10** | Should manually repairing the file in an editor so it satisfies the baseline rules clear the warning immediately (default), or still require `restore` / `--accept`? | Ergonomics vs strictness | `Resolved (owner, 2026-12-03): clear immediately.` |
| **OQ-11** | When the tracked path is a symlink, should `restore` follow the symlink and preserve it (default, matching `init`), replace the symlink with a regular file, or decline? | Dotfiles compatibility | `Resolved (owner, 2026-12-03): follow and preserve the symlink.` |

---

## 8. Review & Approval Record

| Date | Event | Scope | Author model | Reviewer model | Outcome | Ledger | Note |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| 2026-12-24 | discussion | Codex amendment: FR-01, FR-02, FR-03, FR-04, FR-07, IFH-31, IFH-75–IFH-88 | Claude Sonnet 5.5 (medium) | gemini-4-neon-medium | done | private | 3 rounds, 6 findings, all closed |
| 2026-12-24 | approval | Codex amendment (same scope) | Claude Sonnet 5.5 (medium) | n/a | approved | private | approved by the two-model discussion; the owner decides at the pull request |
| 2026-12-24 | approval | Codex amendment (same scope), including that `CODEX_HOME` is not read | n/a | n/a | approved by owner | n/a | |
