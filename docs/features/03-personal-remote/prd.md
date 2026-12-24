---
id: feature.personal-remote.prd
type: prd
feature: personal-remote
status: in_review
last_updated: 2026-12-24
---

# FaberSEP Memory v0.3: Personal Remote, Push After Approve, Unpushed Reminder — Product Requirements Document (PRD)

> **Approved 2026-11-29.** The 2026-12-23 revision (`FR-01` second-machine takeover and `--help`, their edge cases, `PR-04`, `PR-15`–`PR-26`) is **pending owner approval**.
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
- `faber-memory remote add <url>` adds `origin` to the configured personal root (and `setup --remote <url>` / `init --remote <url>` do the same at onboarding).
- It fetches the remote, then:
  - remote empty: pushes the local branch and sets upstream;
  - remote holds only files the compiler ignores (for example a host-created `README.md`): merges it with `--allow-unrelated-histories`, then pushes;
  - remote holds memory entries and shares history with the local root: fast-forwards or rebases local commits onto it, then pushes;
  - remote holds memory entries with an unrelated history and the local root is new, meaning its history never held any file (a second machine): takes over the remote's history (merge with `--allow-unrelated-histories`), then pushes;
  - remote holds memory entries with an unrelated history and the local root is not new, even if it held only a README or its files were deleted since: stops without changing the root and prints how to merge by hand.
- **Which remote branch:** the remote's default branch; if the remote names none, the branch with the local branch's name; if there is none, the only branch. When several branches remain possible, linking stops and lists them. A new root switches to that branch. A root that is not new keeps its own branch: it links to the remote branch of the same name, and when the remote lacks it, linking stops with the manual steps if the branch chosen above holds entries.
- A personal root that is a subfolder of another Git repository is not linked: that would push the whole repository.
- Linking stops, naming the files, when it would overwrite a file that Git ignores in the root.
- Linking never commits files the user has staged. A root with staged or uncommitted files, or whose state cannot be read, is not linked.
- When everything is joined but the first push fails, the link stays, the command says so and succeeds, and the failure is recorded and cleared as in `FR-04`; `faber-memory push` completes it.
- When linking is refused, the personal root that was configured before stays the active one. On a machine without one, the new root stays configured, so the user can link it again.
- `setup --remote <url>` without a path links the already configured personal root, or the default path when none is configured.
- `faber-memory <command> --help` (or `-h`) prints the help and never runs the command, for every command.
- **Visibility check:** for `github.com` and `gitlab.com` URLs it asks the host's public API without credentials whether the repository is publicly readable. If it is, it refuses with "this repository is public: anyone can read your personal memory" unless `--allow-public` is given. When the host is unknown or the check cannot run (offline, rate limit), it prints one line saying visibility was not checked and goes on.
- `faber-memory remote remove` drops `origin` from the personal root; files and history stay.

### FR-02: Ask to Push After Approve
- New personal-root setting `pushMode`: `ask` (default), `auto`, or `never` (`faber-memory config set-push-mode <ask|auto|never>`).
- After `review` or `approve` commits to a personal root that has a remote and is ahead of it:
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
- A root with a recorded push failure (`FR-04`) shows the failure reason instead of the plain count.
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
    B -->|No / unknown| C["Join histories, push, set upstream"]
    D["review / approve on personal root"] --> E["pull --rebase (5 s)"]
    E --> F["Commit approved entries"]
    F --> G{"pushMode"}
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
| **Remote has entries with unrelated history, local root is not new** | Stops without changing the root; prints the manual merge steps. |
| **Remote has entries with unrelated history, local root is new (second machine)** | Joins the remote's history and pushes; the remote's entries become the local entries. |
| **Remote's default branch is not `main` (for example `master`)** | A new root switches to it; no second branch is created on the remote. |
| **First push fails (no permission, timeout, someone pushed meanwhile)** | The root is linked and holds the remote's entries; the failure shows until a push succeeds or a pull finds the root in step. |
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

## 8. Review & Approval Record

> One row per event, appended at the end, never rewritten. The record starts with the 2026-12-23 revision; the 2026-11-29 approval predates it.

| Date | Kind | Scope | Author model | Reviewer model | Outcome | Ledger |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| 2026-12-24 | discussion | `FR-01`, §6 rows for linking and `--help`, `PR-04`, `PR-15`–`PR-26` | Claude Opus 5.6 | GPT-6.3 Astra (medium) | done | private |
