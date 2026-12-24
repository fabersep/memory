---
id: feature.personal-remote.prd
type: prd
feature: personal-remote
status: approved
last_updated: 2026-12-24
---

# FaberSEP Memory v0.3: Personal Remote, Push After Approve, Unpushed Reminder — Product Requirements Document (PRD)

> **Approved 2026-11-29.** The 2026-12-24 revision (`FR-01` second-machine setup by cloning, joining two memories without a push, `--help`, their edge cases, `PR-04`, `PR-15`–`PR-32`) was **approved 2026-12-24**, and so was the stale push failure rule (`FR-03`, `PR-33`).
>
> Builds on `01-core-memory` (`FR-01`, `FR-05`, `FR-06`) and `02-metrics-and-stats` (`FR-06` doctor). Verification scenarios: [acceptance_criteria.md](acceptance_criteria.md) (`PR-` prefix).
>
> **User need:** a solo user wants the personal memory folder on a Git host too, not only a team. After approving a change the tool should offer to send it, because otherwise approved changes stay on one machine and are forgotten. A second machine, such as a server that runs agents, then reads the latest from the remote.

---

## 1. Capability Scope Matrix

| Capability | Target Release | Priority | Primary User / Caller | Status |
| :--- | :--- | :--- | :--- | :--- |
| **Link the personal root to a Git remote, with a public-repo warning** | `v0.3` | `P0` | Solo developer | `Built` |
| **Ask to push after approve; `pushMode` ask / auto / never** | `v0.3` | `P0` | Solo developer | `Built` |
| **Remind about unpushed commits in `status`, `doctor` and the first MCP answer** | `v0.3` | `P0` | Solo developer, AI agents | `Built` |
| **Many writing hosts: pull before commit, safe push rejection** | `v0.3` | `P1` | Solo developer with two machines | `Built` |
| **Read-only host mode (a server that only reads)** | `v0.3` | `P1` | Home server, CI, runner | `Built` |

---

## 2. Problem Statement & Value

### 2.1 Problem
In `v0.1` the personal root commits locally only ("allows adding a remote later"). The MCP server pulls any remote-backed root at start, and team approval pushes, but nothing pushes a personal root and nothing says it is ahead of its remote. In practice a personal root can sit for days with unpushed commits and no remote, and a second machine (for example a server running agents) has no way to read the same memory.

### 2.2 Expected Outcome
- One command links the personal root to a private remote, and warns when the remote is public.
- An approve that commits to a remote-backed personal root ends with a push, asked by default, so approved memory does not stay on one machine.
- Unpushed commits are visible in one line wherever the user or the agent looks, never in L0.
- A second writing machine and a read-only server stay in step through the same remote, with no background job.

---

## 3. Explicit Non-Goals

- **NG-01:** No background push or sync daemon (keeps `01` `NG-06`).
- **NG-02:** No credential handling: pushes and pulls use the user's own Git credentials (credential helper, SSH agent, `gh`).
- **NG-03:** No automatic merge of conflicting edits from two machines: a conflict leaves the local commit in place and tells the user.
- **NG-04:** Nothing about pushing ever appears in compiled L0 (keeps `01` `FR-03` cache-stability invariants).
- **NG-05:** No change to team mode: team approval keeps its worktree and `submitMode` flow.

---

## 4. Functional Requirements

### FR-01: Link the Personal Root to a Remote
- **Memory entry** (for linking): a Markdown file with valid entry frontmatter. A README, `.gitignore` and the generated tree file are neutral. A repository, local or remote, that holds other files but no memory entry is not a memory repository. When the files of either side cannot be listed, linking stops.
- `faber-memory remote add <url>` adds `origin` to the configured personal root (and `setup --remote <url>` / `init --remote <url>` do the same at onboarding).
- It fetches the remote, then:
  - remote empty: pushes the local branch and sets upstream;
  - remote holds only neutral files (for example a host-created `README.md`): merges it with `--allow-unrelated-histories`, then pushes;
  - remote holds memory entries and shares history with the local root: fast-forwards or rebases local commits onto it, then pushes;
  - remote holds memory entries and the local root is new (the folder does not exist or is empty, or its history never held any file): the remote is cloned, or its history replaces the root's empty one. Nothing is pushed;
  - remote holds memory entries with an unrelated history and the local root holds or ever held files: joins both on this machine only (merge with `--allow-unrelated-histories`) and pushes nothing, see **Joining two memories**.
- **Joining two memories:** the personal root gets a **push hold** before the remote is recorded.
  - While the hold is on, Faber Memory never pushes this root on its own, whatever the push mode: not after an approve, a direct save, a move, a `sync` or a new link. Such commits stay local, and nothing asks to push. This takes precedence over every push rule in `FR-01` to `FR-04`, and is checked again right before each push attempt, retries included.
  - The hold belongs to the folder. It stays through an interrupted link, `remote remove` and a new link, and a config import.
  - Only the user's own push ends it: `faber-memory push` or the push button of the web page, once it has sent the joined branch to the linked remote. A push of another branch leaves it on. The push mode, which did not change, then applies again.
  - The command says how many entries each side had, that nothing was sent, and that `faber-memory push` sends the folder's whole history including deleted files. The reminder line (`FR-03`) says the same while the hold is on.
  - When both sides hold a different version of the same file, linking stops, names the files and changes nothing. With a shared history the rebase rule above applies instead.
- **Which remote branch:** the remote's default branch; if the remote names none, the branch with the local branch's name; if there is none, the only branch. When several branches remain possible, linking stops and lists them. The personal root continues on a branch of that name; when the root already has another branch of that name, linking stops.
- A folder that is not linked, with the reason in the message:
  - a subfolder of another Git repository: a push would send that whole repository;
  - a repository that is not a memory repository, for example a code project;
  - a root with staged or uncommitted files, or whose state cannot be read. Linking never commits files the user has staged;
  - a root where linking would overwrite a file that Git ignores; the files are named.
- When linking pushes and only the push fails, the link stays, the command says so and succeeds, and the failure is recorded and cleared as in `FR-04`; `faber-memory push` completes it.
- When linking is refused, the personal root that was configured before stays the active one. On a machine without one, the new root stays configured, so the user can link it again.
- `setup --remote <url>` without a path links the already configured personal root, or the default path when none is configured.
- `faber-memory <command> --help` (or `-h`) prints the help and never runs the command, for every command.
- **Visibility check:** for `github.com` and `gitlab.com` URLs it asks the host's public API without credentials whether the repository is publicly readable. If it is, it refuses with "this repository is public: anyone can read your personal memory" unless `--allow-public` is given. When the host is unknown or the check cannot run (offline, rate limit), it prints one line saying visibility was not checked and goes on.
- `faber-memory remote remove` drops `origin` from the personal root; files and history stay.

### FR-02: Ask to Push After Approve
- New personal-root setting `pushMode`: `ask` (default), `auto`, or `never` (`faber-memory config set-push-mode <ask|auto|never>`).
- After `review` or `approve` commits to a personal root that has a remote, is ahead of it and has no push hold (`FR-01`):
  - `ask` on an interactive terminal: prints `Push N commit(s) to origin now? [Y/n]`; Enter or `y` pushes, `n` keeps them local and prints the reminder line (`FR-03`);
  - `auto`: pushes without asking;
  - `never`: does not push and prints nothing extra.
- Non-interactive runs (no TTY, `--yes`, CI, scripts) never prompt: `auto` pushes, `ask` and `never` do not push; `ask` prints the reminder line.
- `faber-memory push` pushes the personal root on demand (same safety as `FR-04`).
- One `review` session that approves several proposals asks once and pushes once (keeps `01` `FR-05` batching).

### FR-03: Remind About Unpushed Commits
- A personal root is **ahead** when its branch has commits its upstream tracking branch does not have. The count is read locally (no network); the MCP startup pull and every push refresh the tracking branch.
- When ahead, these show one line, `personal memory: N commit(s) not pushed to origin (oldest YYYY-MM-DD); run faber-memory push`:
  - `faber-memory status`;
  - `faber-memory doctor`, as a new `WARN` check "Personal remote" (also `WARN` when a personal root has no remote at all, with the hint `faber-memory remote add <url>`; `PASS` when in step);
  - the first MCP tool response of a session, in its `warnings`, once per server process.
- A root with a recorded push failure (`FR-04`) shows the failure reason instead of the plain count, unless every unpushed commit is newer than the failure (the failed commits were since pushed, for example with a plain `git push`); then the failure is stale and the plain count shows. A commit's age is its author time, so a rebase does not make a failed commit look new.
- The line never appears in compiled L0 and never changes the tool list.

### FR-04: Many Writing Hosts
- Before committing an approved proposal to a remote-backed personal root, `approve` / `review` pulls with `--rebase` (5-second limit). If the pull cannot run (offline, timeout), it commits locally and goes on; the push step then reports the state.
- A push rejected as non-fast-forward fetches and rebases once, then retries. If the retry fails or the rebase hits a conflict, it aborts the rebase, leaves the local commit in place, records the reason in the local state directory (`push_failed` for the root), and prints how to resolve it. The approved entry is never lost and the proposal is not re-staged.
- A later successful `push` or pull that brings the root in step clears the recorded failure.

### FR-05: Read-Only Host Mode
- `faber-memory setup --read-only <url> [path]` clones the remote (default path `~/faber-memory`) and configures it as the personal root with `readOnly: true`.
- On a read-only root: `sync` and MCP startup pull `--ff-only` and recompile as today; `memory_propose`, `review`, `approve`, `push` and `remote add` refuse with "read-only host: propose changes on a writing machine". A read-only host never commits or pushes.
- `doctor` on a read-only root checks: clone is clean, on its default branch, not ahead of origin, and the age of the last successful pull (`WARN` over 7 days).
- Documented in `docs/guide.md` as the setup for servers, CI and agent runners.

---

## 5. Primary User / Execution Flow

```mermaid
flowchart TD
    A["faber-memory remote add url"] --> B{"Public repo?"}
    B -->|Yes, no --allow-public| X["Refuse, warn"]
    B -->|No / unknown| C{"Remote has entries?"}
    C -->|No| C1["Push the root, set upstream"]
    C -->|Yes, new root| C2["Clone, push nothing"]
    C -->|Yes, shared history| C3["Rebase, push"]
    C -->|Yes, root has its own files| C4["Join locally, push hold on"]
    D["review / approve on personal root"] --> E["pull --rebase (5 s)"]
    E --> F["Commit approved entries"]
    F --> P{"Push hold?"}
    P -->|Yes| J
    P -->|No| G{"pushMode"}
    G -->|ask + TTY| H["Push N commits now? Y/n"]
    G -->|auto| I["push"]
    G -->|never / non-interactive ask| J["Keep local"]
    H -->|Y| I
    H -->|n| J
    I -->|rejected| K["fetch + rebase once, retry"]
    K -->|fails| L["Keep commit, record push_failed"]
    J --> M["status / doctor / first MCP answer: N not pushed"]
    L --> M
    N["Read-only host: setup --read-only"] --> O["MCP start / sync: pull --ff-only, compile"]
```

---

## 6. Edge Cases & Failure Modes

| Condition | Expected System Response |
| :--- | :--- |
| **Remote is public** | `remote add` refuses unless `--allow-public`; the warning names the risk in one line. |
| **Visibility cannot be checked** | One line says it was not checked; linking goes on. |
| **Remote has entries, local root is new (second machine)** | The remote is cloned; nothing is pushed, so read access is enough. |
| **Remote and local root both have entries, unrelated histories** | Joined on this machine only, with a push hold; nothing leaves the machine until the user pushes. |
| **Unrelated histories, and both sides hold a different version of the same file** | Stops, names the files; the root, its files and its config are unchanged. |
| **Remote moves on while a joined root is not pushed** | A start or `sync` reports that it cannot fast-forward; the next approve or push brings the remote's commits in as in `FR-04`. If they conflict, the approve commits locally and says so, and the user's push reports the conflict and keeps the hold. |
| **Remote's default branch is not `main` (for example `master`)** | The root continues on that branch; no second branch is created on the remote. |
| **First push to a remote without entries fails (no permission, timeout)** | The root is linked; the failure shows until a push succeeds or a pull finds the root in step. |
| **Linking is cut off halfway** | Running it again says that the folder already has an origin and prints a command that removes it from that folder only; after that, linking starts again. The active personal root and its remote are not touched. |
| **`setup` or `init` without a remote inside another Git repository** | Unchanged by this revision and not covered here. |
| **`setup --help` (any command with `--help`)** | Prints the help; no root, config or remote is created or changed. |
| **Offline at approve** | Commit lands locally; push step reports the failure; reminder shows until pushed. |
| **Two machines approved different entries** | Pull `--rebase` before commit or the retry after rejection puts both in one line of history. |
| **Two machines edited the same entry** | Rebase conflict: aborted, local commit kept, `push_failed` with "conflict in <id>.md", manual steps printed. |
| **Non-interactive `review --yes` with `ask`** | No prompt, no push, reminder printed. |
| **Upstream tracking branch stale** | Count may be off until the next pull or push; MCP start pulls, so a new session corrects it. |
| **Agent on a read-only host proposes** | `memory_propose` returns the read-only error; nothing is staged. |
| **Read-only clone gets local edits** | `doctor` reports `WARN`; `sync` refuses to pull a dirty clone (keeps `01` `FR-06`). |

---

## 7. Open Questions (resolved 2026-11-29)

| ID | Question | Proposed answer | Status |
| :--- | :--- | :--- | :--- |
| **OQ-1** | Default `pushMode`? | `ask`. | `Resolved` |
| **OQ-2** | Should a public remote be refused or only warned? | Refused unless `--allow-public`: personal memory often holds machine and project names. | `Resolved` |
| **OQ-3** | Should the first MCP answer carry the reminder, or only `status`/`doctor`? | Carry it: the agent can tell the user, and it costs one line once per session. | `Resolved` |
| **OQ-4** | Read-only host default path? | `~/faber-memory`. | `Resolved` |

---

## 8. Decisions & Rejected Alternatives

| Decision | Rejected option(s) | Reason | Link |
| :--- | :--- | :--- | :--- |
| A new machine clones the remote, as spaces do | Create a root, merge the remote into it and push the result | It created unrelated histories by itself, added empty commits to the remote and could send local files. | `private` |
| Two memories are joined on this machine only, with a push hold on the folder | Refuse and print Git commands; or ask for a yes and push | A refusal leaves the user stuck. A yes would send the whole history, deleted files included, and cannot be asked in scripts. | `private` |
| The hold is a property of the folder and ends with the user's own push | Set the push mode to `never` | Moves do not follow the push mode, and an interrupted link or a config import could bring the old mode back. | `private` |

---

## 9. Review & Approval Record

> One row per event, appended at the end, never rewritten. The record starts with the 2026-12-24 revision; the 2026-11-29 approval predates it.

| Date | Kind | Scope | Author model | Reviewer model | Outcome | Ledger |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| 2026-12-24 | discussion | `FR-01`, §6 rows for linking and `--help`, `PR-04`, `PR-15`–`PR-26` | Claude Opus 5.6 | GPT-6.3 Astra (medium) | done | private |
| 2026-12-24 | discussion | `FR-01`, the push hold condition in `FR-02`, §5, §6 rows for linking and `--help`, §8, `PR-04`, `PR-15`–`PR-32` | Claude Opus 5.6 | GPT-6.3 Astra (medium) | done | private |
| 2026-12-24 | approval | the 2026-12-24 revision: `FR-01`, the push hold condition in `FR-02`, §5, §6 rows for linking and `--help`, §8, `PR-04`, `PR-15`–`PR-32` | — | — | approved by owner | — |
| 2026-12-24 | waiver | `FR-03` stale push failure, `PR-33` | — | — | discussion waived by owner: small change to one reminder rule | — |
| 2026-12-24 | approval | `FR-03` stale push failure, `PR-33` | — | — | approved by owner | — |
