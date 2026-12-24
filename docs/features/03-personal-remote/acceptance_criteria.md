---
id: feature.personal-remote.acceptance_criteria
type: acceptance_criteria
feature: personal-remote
status: approved
last_updated: 2026-12-24
---

# FaberSEP Memory v0.3: Personal Remote — Acceptance Criteria (BDD)

> The 2026-12-24 revisions (`PR-04`, `PR-15`–`PR-33`) were **approved 2026-12-24**.

> **Approved 2026-11-29.** Testable contract for [prd.md](prd.md). Scenario IDs use the prefix `PR-`.

---

## 1. Scenario Coverage & Traceability Matrix

| Scenario ID | Requirement | Group | Summary | Status |
| :--- | :--- | :--- | :--- | :--- |
| `PR-01` | `FR-01` | Happy Path | `remote add` links an empty private remote, pushes and sets upstream | `Passed` |
| `PR-02` | `FR-01` | Edge Case | `remote add` joins a remote that holds only a README | `Passed` |
| `PR-03` | `FR-01` | Error Handling | `remote add` refuses a public GitHub repo without `--allow-public` | `Passed` |
| `PR-04` | `FR-01` | Error Handling | Linking stops when both sides hold a different version of the same file | `Passed` |
| `PR-15` | `FR-01` | Happy Path | `setup --remote` on a new machine takes over a remote that holds entries | `Passed` |
| `PR-16` | `FR-01` | Error Handling | `--help` on any command prints help and changes nothing | `Passed` |
| `PR-17` | `FR-01` | Edge Case | A new machine follows a remote whose default branch is not `main` | `Passed` |
| `PR-18` | `FR-01` | Edge Case | `setup --remote` without a path links the configured root | `Passed` |
| `PR-19` | `FR-01` | Error Handling | A folder inside another Git repository is not linked | `Passed` |
| `PR-20` | `FR-01` | Error Handling | Linking stops when it would overwrite a file that Git ignores | `Passed` |
| `PR-21` | `FR-01` | Error Handling | Linking stops when the remote's branch to follow is unclear | `Passed` |
| `PR-22` | `FR-01` | Error Handling | Files the user has staged are never committed or pushed by linking | `Passed` |
| `PR-23` | `FR-01` | Error Handling | A failed first push to an empty remote keeps the link and is reported until it succeeds | `Passed` |
| `PR-24` | `FR-01` | Edge Case | An interrupted link can be started again | `Passed` |
| `PR-25` | `FR-01` | Error Handling | A refused link leaves the previous personal root active | `Passed` |
| `PR-26` | `FR-01` | Error Handling | Linking stops when it cannot tell whether the folder is clean | `Passed` |
| `PR-27` | `FR-01` | Happy Path | Two memories with unrelated histories are joined without sending anything | `Passed` |
| `PR-28` | `FR-01` | Edge Case | A joined root is never pushed automatically | `Passed` |
| `PR-29` | `FR-01` | Error Handling | A repository without memory entries is not linked | `Passed` |
| `PR-30` | `FR-01` | Happy Path | The user's own push ends the hold | `Passed` |
| `PR-31` | `FR-01` | Edge Case | The hold stays through interruption, relinking, a config import and a push of another branch | `Passed` |
| `PR-32` | `FR-01` | Error Handling | A conflict after joining keeps both histories and the hold | `Passed` |
| `PR-05` | `FR-02` | Happy Path | `review` with `ask` on a TTY asks once and pushes on Enter | `Passed` |
| `PR-06` | `FR-02` | Edge Case | Non-interactive approve with `ask` does not prompt or push and prints the reminder | `Passed` |
| `PR-07` | `FR-02` | Happy Path | `auto` pushes without asking; `never` neither pushes nor prints | `Passed` |
| `PR-08` | `FR-03` | Happy Path | `status`, `doctor` and the first MCP answer show the unpushed line; L0 is unchanged | `Passed` |
| `PR-09` | `FR-03` | Edge Case | `doctor` warns when the personal root has no remote | `Passed` |
| `PR-10` | `FR-04` | Happy Path | Approve on machine B after machine A pushed rebases and pushes both | `Passed` |
| `PR-11` | `FR-04` | Error Handling | A push conflict keeps the local commit and records `push_failed` | `Passed` |
| `PR-12` | `FR-05` | Happy Path | `setup --read-only` clones; MCP start pulls and compiles | `Passed` |
| `PR-13` | `FR-05` | Error Handling | A read-only host refuses `memory_propose`, `approve` and `push` | `Passed` |
| `PR-14` | `FR-05` | Edge Case | `doctor` on a read-only host warns on a dirty clone or a pull older than 7 days | `Passed` |
| `PR-33` | `FR-03` | Edge Case | A push failure older than every unpushed commit is not reported; a current one still is | `Passed` |

---

## 2. Scenarios

### GROUP A: Linking (`FR-01`)

#### Scenario PR-01: `remote add` links an empty private remote, pushes and sets upstream
- **GIVEN:** a personal root with 3 local commits and no remote, and an empty private bare repository URL
- **WHEN:** the user runs `faber-memory remote add <url>`
- **THEN:** `origin` is set, the 3 commits are on the remote, the branch tracks `origin/<default>`, and `status` shows no unpushed line

#### Scenario PR-02: `remote add` joins a remote that holds only a README
- **GIVEN:** a personal root with local commits and a remote whose only commit adds `README.md`
- **WHEN:** the user runs `faber-memory remote add <url>`
- **THEN:** the local branch merges the remote with unrelated histories allowed, the result is pushed, and compiled L0 is byte-identical to before

#### Scenario PR-03: `remote add` refuses a public GitHub repo without `--allow-public`
- **GIVEN:** a `github.com` URL whose unauthenticated API check reports the repository as public (stubbed in tests)
- **WHEN:** the user runs `faber-memory remote add <url>` without `--allow-public`
- **THEN:** it exits 1 with a one-line public-repo warning and the personal root has no `origin`; with `--allow-public` it links as in `PR-01`

#### Scenario PR-04: Linking stops when both sides hold a different version of the same file
- **GIVEN:** a personal root and a remote with unrelated histories that both hold the entry file `x.md` with different content
- **WHEN:** the user runs `faber-memory remote add <url>`
- **THEN:** it exits 1 and names `x.md`, and the root's branch, files, link and config, and the remote, are unchanged

#### Scenario PR-15: `setup --remote` on a new machine takes over a remote that holds entries
- **GIVEN:** a remote that holds memory entries and rejects every push, and a new machine with no personal root
- **WHEN:** the user links it with `faber-memory setup --remote <url>`, with `faber-memory init --remote <url>`, or with `faber-memory setup` followed by `faber-memory remote add <url>`
- **THEN:** each exits 0 without a push failure, and the root is on the same commit as the remote

#### Scenario PR-16: `--help` on any command prints help and changes nothing
- **GIVEN:** (a) a fresh home folder, and (b) a linked personal root with one unpushed commit
- **WHEN:** the user runs a command with `--help` or `-h`: in (a) `setup --help`, `setup -h`, `init --help` and `setup --remote <url> --help`; in (b) `push --help` and `remote remove -h`
- **THEN:** each exits 0 and prints help; in (a) no config or personal root exists afterwards, and in (b) the config, the root, its link and the remote are unchanged

#### Scenario PR-17: A new machine follows a remote whose default branch is not `main`
- **GIVEN:** a new machine with no personal root, and a remote that holds memory entries on `master`, where (a) `master` is the only branch and the default, (b) `master` is the only branch and no default is named, or (c) `master` is the default and a branch `main` exists too
- **WHEN:** the user runs `faber-memory setup --remote <url>`
- **THEN:** the root is on `master` and tracks `origin/master`, and the remote has the same branches as before

#### Scenario PR-18: `setup --remote` without a path links the configured root
- **GIVEN:** a configured personal root at a path other than the default one, with no remote
- **WHEN:** the user runs `faber-memory setup --remote <url>` without a path
- **THEN:** the configured root is linked, the configured path is unchanged, and no folder is created at the default path

#### Scenario PR-19: A folder inside another Git repository is not linked
- **GIVEN:** a Git repository with a staged file, and a personal memory path that is a subfolder of it and not a repository of its own
- **WHEN:** the user links a remote to that path with `setup --remote`, `init --remote` or `remote add`
- **THEN:** it exits 1 and says the folder is inside another repository, and the surrounding repository is unchanged (commits, remotes and staged file)

#### Scenario PR-20: Linking stops when it would overwrite a file that Git ignores
- **GIVEN:** a personal root with a file that Git ignores, and a remote that holds a file at the same path
- **WHEN:** the user runs `faber-memory remote add <url>`
- **THEN:** it exits 1 and names the file, the file's content is unchanged, and the root has no `origin`

#### Scenario PR-21: Linking stops when the remote's branch to follow is unclear
- **GIVEN:** a remote with several branches, none of them the remote's default branch or the local branch
- **WHEN:** the user runs `faber-memory remote add <url>`
- **THEN:** it exits 1, lists the branches and asks the user to set the default branch on the Git host, and the root and the remote are unchanged

#### Scenario PR-22: Files the user has staged are never committed or pushed by linking
- **GIVEN:** a folder that is a Git repository of its own with no commit and one staged file, and an empty remote
- **WHEN:** the user runs `faber-memory setup <folder> --remote <url>`
- **THEN:** it exits 1 and says the folder has uncommitted edits, the file is still staged and in no commit, and the remote is still empty

#### Scenario PR-23: A failed first push to an empty remote keeps the link and is reported until it succeeds
- **GIVEN:** a personal root with entries, and an empty remote that rejects pushes at first and accepts them later
- **WHEN:** the user runs `faber-memory remote add <url>`, and runs `faber-memory push` once the remote accepts pushes
- **THEN:** the first command exits 0 and says that the first push failed and to run `faber-memory push` later, and `status` shows the failure before the second command and not after it

#### Scenario PR-24: An interrupted link can be started again
- **GIVEN:** a personal root created by `faber-memory setup` whose linking was cut off after the remote was recorded and before its entries were taken over, on a machine (a) with no other personal root, or (b) whose active personal root is another folder that is linked to its own remote
- **WHEN:** the user runs `faber-memory setup <folder> --remote <url>` again, runs the recovery command it prints, and repeats the first command
- **THEN:** the last command exits 0 and the folder holds the remote's entries, and in (b) the other folder still has its own remote

#### Scenario PR-25: A refused link leaves the previous personal root active
- **GIVEN:** a configured personal root, and another folder and a remote with unrelated histories and different versions of the same entry file
- **WHEN:** the user runs `faber-memory setup <other folder> --remote <url>` and it is refused as in `PR-04`
- **THEN:** the configured personal root is still the previous one

#### Scenario PR-26: Linking stops when it cannot tell whether the folder is clean
- **GIVEN:** a personal root with a staged file whose Git status cannot be read, and an empty remote
- **WHEN:** the user runs `faber-memory remote add <url>`
- **THEN:** it exits 1 and says the folder's state could not be read, the root has no `origin`, and the remote is still empty

#### Scenario PR-27: Two memories with unrelated histories are joined without sending anything
- **GIVEN:** a personal root on `main` with push mode `auto` and 2 entries, and a remote that holds 3 other entries in an unrelated history on its default branch, (a) `main` or (b) `master`
- **WHEN:** the user runs `faber-memory remote add <url>`
- **THEN:** it exits 0, the root holds all 5 entries and tracks the remote's default branch, the remote is unchanged, and the output names both entry counts and says that nothing was sent and that `faber-memory push` sends the whole history including deleted files

#### Scenario PR-28: A joined root is never pushed automatically
- **GIVEN:** a root joined as in `PR-27`, with push mode `auto` or `ask`, on an interactive terminal
- **WHEN:** a change is committed to it by (a) an approve, (b) a direct save from an agent, (c) a move of an entry into or out of it, or (d) a `sync` that completes a pending move
- **THEN:** the commit is in the local root, no push is asked for, and the remote is unchanged

#### Scenario PR-29: A repository without memory entries is not linked
- **GIVEN:** one side is a Git repository that holds committed files but no memory entry ((a) code, or (b) Markdown without entry frontmatter): the local folder with an empty remote, the local folder with a remote that holds entries, or the remote with a local root that holds entries
- **WHEN:** the user runs `faber-memory setup <folder> --remote <url>`
- **THEN:** it exits 1 and names the side that is not a memory repository, and the folder and the remote are unchanged

#### Scenario PR-30: The user's own push ends the hold
- **GIVEN:** a root joined as in `PR-27`
- **WHEN:** the user approves a proposal, runs `faber-memory push`, and approves another one
- **THEN:** the remote is unchanged after the first approve, holds the entries of both sides and the approved one after the push, and holds the last one after the second approve, because the push mode is still `auto`

#### Scenario PR-31: The hold stays through interruption, relinking, a config import and a push of another branch
- **GIVEN:** a root whose join (a) was cut off after the local merge, or finished and was followed by (b) `faber-memory remote remove` and linking the same remote again, (c) importing a config export whose push mode is `auto`, or (d) `faber-memory push` on another, already sent branch and a switch back
- **WHEN:** the user approves a proposal, after following the printed recovery steps in (a)
- **THEN:** the remote is unchanged

#### Scenario PR-32: A conflict after joining keeps both histories and the hold
- **GIVEN:** a root joined as in `PR-27`, and another machine that then pushes an entry file that conflicts with one of the root's own
- **WHEN:** the user approves a proposal and then runs `faber-memory push`
- **THEN:** the approve commits locally and says that it could not pull, the push exits 1 and names the conflicting file, and the local commits, the remote and the hold are unchanged

### GROUP B: Push after approve (`FR-02`)

#### Scenario PR-05: `review` with `ask` on a TTY asks once and pushes on Enter
- **GIVEN:** a remote-backed personal root with `pushMode: ask` and 2 pending proposals
- **WHEN:** the user approves both in one `review` session on an interactive terminal and presses Enter at `Push 1 commit(s) to origin now? [Y/n]`
- **THEN:** the prompt appears once, one push runs, and the remote holds the batch commit

#### Scenario PR-06: Non-interactive approve with `ask` does not prompt or push and prints the reminder
- **GIVEN:** a remote-backed personal root with `pushMode: ask`
- **WHEN:** `faber-memory approve <id>` runs without a TTY
- **THEN:** no prompt is read, nothing is pushed, and the output ends with the unpushed reminder line

#### Scenario PR-07: `auto` pushes without asking; `never` neither pushes nor prints
- **GIVEN:** two remote-backed personal roots, one `pushMode: auto`, one `pushMode: never`
- **WHEN:** a proposal is approved in each
- **THEN:** the `auto` root is pushed with no prompt; the `never` root stays ahead with no prompt and no reminder line in the approve output

### GROUP C: Reminder (`FR-03`)

#### Scenario PR-08: `status`, `doctor` and the first MCP answer show the unpushed line; L0 is unchanged
- **GIVEN:** a personal root 2 commits ahead of its upstream
- **WHEN:** the user runs `status` and `doctor`, and an agent makes two MCP tool calls in one server process
- **THEN:** `status` shows `personal memory: 2 commit(s) not pushed to origin (oldest <date>); run faber-memory push`, `doctor` marks "Personal remote" `WARN` with the same hint, the first MCP response carries the line in `warnings` and the second does not, and compiled `MEMORY.md` bytes equal those before

#### Scenario PR-09: `doctor` warns when the personal root has no remote
- **GIVEN:** a personal root with no `origin`
- **WHEN:** the user runs `faber-memory doctor`
- **THEN:** "Personal remote" is `WARN` with the hint `faber-memory remote add <url>`, and the exit code is 0 (1 with `--strict`)

#### Scenario PR-33: A push failure older than every unpushed commit is not reported
- **GIVEN:** a recorded push failure, and the failed commits were later pushed with a plain `git push`
- **WHEN:** a new commit is made and the user runs `status`
- **THEN:** `status` shows the plain `1 commit(s) not pushed` line, not the failure; when a failure is recorded after that commit, `status` shows the failure reason again, also after a rebase has replayed that commit

### GROUP D: Many hosts (`FR-04`)

#### Scenario PR-10: Approve on machine B after machine A pushed rebases and pushes both
- **GIVEN:** two clones A and B of one remote; A approved and pushed entry `x`; B has a pending proposal for entry `y`
- **WHEN:** B approves its proposal with `pushMode: auto`
- **THEN:** B pulls with rebase before committing, the remote holds `x` then `y` in a linear history, and both clones compile the same L0 after a sync

#### Scenario PR-11: A push conflict keeps the local commit and records `push_failed`
- **GIVEN:** A and B each changed entry `z` differently; A pushed first; B's pull before commit could not run (offline stub)
- **WHEN:** B approves and pushes
- **THEN:** the push is rejected, the one rebase retry hits a conflict and is aborted, B's commit stays on its branch, the root is marked `push_failed` with "conflict in z.md", and `status` shows that reason

### GROUP E: Read-only host (`FR-05`)

#### Scenario PR-12: `setup --read-only` clones; MCP start pulls and compiles
- **GIVEN:** a remote with entries and a host with no faber-memory config
- **WHEN:** `faber-memory setup --read-only <url>` runs, a new commit lands on the remote, and an MCP server starts
- **THEN:** the clone exists at `~/faber-memory`, config marks the personal root `readOnly: true`, and the compiled L0 holds the new commit's entry

#### Scenario PR-13: A read-only host refuses `memory_propose`, `approve` and `push`
- **GIVEN:** a read-only personal root
- **WHEN:** an agent calls `memory_propose` with scope `personal`, and the user runs `approve`, `review` and `push`
- **THEN:** each returns "read-only host: propose changes on a writing machine", nothing is staged, and the clone's `HEAD` is unchanged

#### Scenario PR-14: `doctor` on a read-only host warns on a dirty clone or a pull older than 7 days
- **GIVEN:** a read-only clone with (a) one modified file, (b) a last successful pull 8 days ago
- **WHEN:** the user runs `faber-memory doctor`
- **THEN:** each case is `WARN` with its hint, and nothing on disk changes
