---
id: feature.personal-remote.acceptance_criteria
type: acceptance_criteria
feature: personal-remote
status: approved
last_updated: 2026-12-23
---

# FaberSEP Memory v0.3: Personal Remote — Acceptance Criteria (BDD)

> The 2026-12-23 changes to `PR-04`, `PR-15` and `PR-16` are **pending owner approval**.

> **Approved 2026-11-29.** Testable contract for [prd.md](prd.md). Scenario IDs use the prefix `PR-`.

---

## 1. Scenario Coverage & Traceability Matrix

| Scenario ID | Requirement | Group | Summary | Status |
| :--- | :--- | :--- | :--- | :--- |
| `PR-01` | `FR-01` | Happy Path | `remote add` links an empty private remote, pushes and sets upstream | `Passed` |
| `PR-02` | `FR-01` | Edge Case | `remote add` joins a remote that holds only a README | `Passed` |
| `PR-03` | `FR-01` | Error Handling | `remote add` refuses a public GitHub repo without `--allow-public` | `Passed` |
| `PR-04` | `FR-01` | Error Handling | `remote add` stops on a remote with entries and unrelated history | `Passed` |
| `PR-15` | `FR-01` | Happy Path | `setup --remote` on a new machine takes over a remote that holds entries | `Passed` |
| `PR-16` | `FR-01` | Error Handling | `--help` on any command prints help and changes nothing | `Passed` |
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

#### Scenario PR-04: `remote add` stops on a remote with entries and unrelated history
- **GIVEN:** a remote that holds memory entries in a history unrelated to the local root, and a local root that is not new (its history holds or held a file other than a README)
- **WHEN:** the user runs `faber-memory remote add <url>`
- **THEN:** it exits 1, prints the manual merge steps, and the local branch, its files and its config are unchanged

#### Scenario PR-15: `setup --remote` on a new machine takes over a remote that holds entries
- **GIVEN:** a remote that holds memory entries and a new machine with no personal root
- **WHEN:** the user runs `faber-memory setup --remote <url>`
- **THEN:** it exits 0, the root holds the remote's entries, the branch tracks `origin/<default>` (the remote's default branch, also when it is not `main`), no new branch appears on the remote and nothing is left to push; a root that is not new still stops as in `PR-04`
- **AND:** without a path, the already configured personal root is linked, not the default path

#### Scenario PR-16: `--help` on any command prints help and changes nothing
- **GIVEN:** a fresh home folder
- **WHEN:** the user runs `faber-memory setup --help` (and `setup -h`, `remote --help`, `init --help`)
- **THEN:** it exits 0, prints the command list, and no config, personal root or remote exists afterwards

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
