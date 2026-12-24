---
id: feature.spaces.prd
type: prd
feature: spaces
status: approved
last_updated: 2026-12-24
---

# FaberSEP Memory: Spaces — Product Requirements Document (PRD)

> **Approved 2026-12-04** (amended 2026-12-06, owner-approved FR-12 concurrent pull serialization fix, discussion waived; amended 2026-12-24, see the record in §8). Replaces the fixed personal and team stores with **spaces**: one default space that is always on, plus any number of named spaces (a company, a client, a team) that the user turns on everywhere or only in the projects they choose (**WHAT** and **WHY**). Verification scenarios live in [acceptance_criteria.md](acceptance_criteria.md) (`SPC-` prefix). The category tree of [feature 10](../10-category-tree-index/prd.md) becomes per space (FR-19).

---

## 1. Capability Scope Matrix

| Capability | Target Release | Priority | Primary User / Caller | Status |
| :--- | :--- | :--- | :--- | :--- |
| **Default space created by `init`, always on** | `v0.8` | `P0 (Must Have)` | Maintainer | `Planned` |
| **Named spaces (`space add`), each with its own Git repository and submit mode** | `v0.8` | `P0 (Must Have)` | Maintainer | `Planned` |
| **Space on everywhere or only in enabled projects** | `v0.8` | `P0 (Must Have)` | Maintainer | `Planned` |
| **Project-specific startup index for spaces enabled per project** | `v0.8` | `P0 (Must Have)` | AI coding agent | `Planned` |
| **Write target and precedence between spaces** | `v0.8` | `P0 (Must Have)` | AI coding agent, maintainer | `Planned` |
| **Moving an entry between spaces** | `v0.8` | `P1 (Should Have)` | Maintainer | `Planned` |
| **Settings export and import** | `v0.8` | `P1 (Should Have)` | Maintainer | `Planned` |
| **Web UI organised by space** | `v0.8` | `P1 (Should Have)` | Maintainer | `Planned` |
| **Migration from personal and team with no visible change** | `v0.8` | `P0 (Must Have)` | Existing user | `Planned` |

---

## 2. Problem Statement & Value

### 2.1 Problem

1. **One team for the whole machine.** A machine has one personal store and at most one team store. Both are compiled into one global startup index that is identical in every project, so a company's rules appear in the user's own side projects, and a person who works for two clients cannot keep their rules apart.
2. **Personal and team are confusing.** They are the same thing (a Git repository of entries), but they behave differently and users cannot tell which one to use or when each is loaded.
3. **No precedence.** When two loaded rules disagree, nothing says which one wins; only a duplicate identifier is an error.
4. **Setting up a second machine is manual.** Every store, remote and choice is set up again by hand.

### 2.2 Expected Outcome

- The user has a **default space** (shown as "Personal (default)") that follows them everywhere, and adds **named spaces** for each team, company or client.
- A named space is on **everywhere** (suits a company machine) or **only in the projects where the user enabled it** (suits a personal machine that also does company work). A project that is not linked to any space gets only the default space.
- Agents see, at the start of a session, the default space, the spaces on everywhere and the spaces enabled in the current project; nothing else.
- New memories go to the default space unless the user chooses another, so personal notes never land in a company repository by accident.
- A short, fixed precedence applies: project rules, then the rules of enabled and everywhere spaces, then the default space.
- A second machine is set up from one exported settings file.
- Existing installations keep working without any action: personal becomes the default space and an existing team store becomes a space that is on everywhere.

---

## 3. Explicit Non-Goals

- **NG-01:** Settings are never stored in, synced through or read from a space repository. Moving settings between machines is only by explicit export and import (FR-14).
- **NG-02:** No moving of entries between project-scope stores (one repository's `.faber/memory/` to another's). It is a later feature.
- **NG-03:** No per-project disabling of a space that is on everywhere in this version; to exclude projects, the user turns "everywhere" off and enables the space where it is wanted.
- **NG-04:** No committed file in a project repository that enables or suggests a space in this version (a later option).
- **NG-05:** No access control beyond what each space's Git host gives; anyone who can push to a space repository can change it.
- **NG-06:** No semantic detection of conflicting rules; only identical identifiers across active spaces are reported.
- **NG-07:** The project scope (entries inside a project repository) is not a space and does not change.
- **NG-08:** The default space cannot be removed, renamed or turned off.

---

## 4. Functional Requirements

### FR-01: Spaces
- A space is a Git repository of memory entries with: a name, a local folder, an optional remote, a submit mode (`auto`: commit and push directly; only when the remote refuses the push because of branch protection, push a proposal branch instead, as today's team store does; `pr`: always push a proposal branch, which needs a remote). For a proposal branch the tool prints the link to open the pull request; it does not call any Git host's API, so it works with any host. When no link can be derived for the remote (for example a plain Git server), it prints the remote and the branch name instead, a read-only flag, and an activation: **everywhere** or **enabled projects**.
- A space name is lower-case letters, digits and hyphens, 2 to 32 characters, unique on the machine. `project` and `all` are reserved.
- Exactly one space is the **default space**. Its name is `personal`, it is shown as "Personal (default)", it is always active, and it cannot be removed, renamed, turned off or set to enabled-projects only.
- The default space's submit mode is a direct commit with push per the existing personal push mode (feature 03); named spaces use `auto` or `pr`.
- An entry is identified across spaces as `<space>:<id>` wherever more than one space could be meant (search results, review, web UI, `memory_get`). A bare identifier still works when only one active space holds it.

### FR-02: Default space in `init`
- When no default space exists, `init` asks, as numbered questions on an interactive terminal:
  1. The folder of the default space; Enter takes `~/.faber/memory`. An existing Git repository there is reused and its files are left alone.
  2. Its Git remote (any Git URL: GitHub, Azure DevOps, GitLab, a server); Enter skips it. A public GitHub or GitLab repository is refused unless the user confirms, as `remote add` does today.
- After that it asks the tree questions of feature 10 FR-17, then wires the engines as today.
- With `--yes` or without an interactive terminal it uses the defaults (default folder, no remote) or the values given by `init [folder] --remote <url>`, and prints what it chose.
- A rerun of `init` shows the current folder and remote as defaults and changes nothing the user keeps.

### FR-03: Adding a space (`faber-memory space add [<name>]`)
- On an interactive terminal, without a name, it first asks for the name (checked against FR-01, up to three tries).
- Asks, as numbered questions on an interactive terminal:
  1. Folder; Enter takes `~/.faber/spaces/<name>`. A folder typed as `~/...` means the user's home folder.
  2. Git remote; Enter skips it (a local-only space).
  3. Submit mode: `auto` (default) or `pr`. `pr` is offered only when a remote was given; a local-only space is always `auto` (a local commit).
  4. On everywhere? Default **no**.
  5. Only when the answer to 4 is no and the command runs inside a Git repository: turn it on in this project now? Default **yes** (as `space enable`, FR-06).
- When the space is not on everywhere and was not turned on in a project, the command prints the `space enable` next step.
- When the remote holds entries, the space is cloned; when the folder is already a Git repository, it is reused; otherwise an empty space repository is created and, with a remote, linked and pushed.
- Flags `--path`, `--remote`, `--submit-mode`, `--everywhere`, `--read-only` and `--yes` give the answers without questions.
- An invalid or duplicate name, `pr` without a remote, a remote that cannot be reached, or a folder that is a Git repository holding something other than memory entries stops the command with a message; nothing is registered.
- A space added with "on everywhere" is compiled into the global startup index at once.

### FR-04: Managing spaces
- `faber-memory space list` shows every space: name, folder, remote, submit mode, read-only, activation, and the projects where it is enabled.
- `faber-memory space set <name> everywhere on|off` and `faber-memory space set <name> submit-mode auto|pr` change a named space; `pr` is refused for a space without a remote.
- `faber-memory space remove <name>` forgets a named space on this machine (after confirmation; `--yes` skips it). Its folder and history stay. Its per-project enables are dropped and its index blocks removed. Its pending proposals become orphaned: review shows them without a target and `approve` refuses them until the user picks a target, even if a space with the same name is added later.
- All of these refuse the default space where FR-01 forbids the change, with a message.

### FR-05: Project identity
- A project is the Git repository that contains the current working directory. For the MCP tools the folder is, in order: the root the engine reports through MCP when all reported roots inside Git repositories belong to one repository, else the server's working directory. When the reported roots belong to more than one repository, no project is detected. DEP-05 records how each engine reports its folders. A `.faber/memory/` folder is not needed to be a project.
- When no project can be found, the tools behave as outside a Git repository, and a request for the project index (FR-08) returns an empty index with the reason "no project detected".
- It is identified by the URL of its `origin` remote (or, without `origin`, its first remote), normalised so that the HTTPS and SSH forms and a trailing `.git` give the same identity, with any user name, password or token removed. A remote that is a local path or `file:` URL counts as no remote. So the same project is recognised in another folder and after a fresh clone. *Amended 2026-12-24 (approved by owner):* on hosts whose repository paths are case-insensitive (`github.com`, `gitlab.com`) the path is lower-cased, so `github.com/Org/App` and `github.com/org/app` are one project; other hosts keep the path as written. Enables stored under an older mixed-case identity are re-keyed to the lower-case identity when the configuration is read (entries that collapse onto one identity are merged, path-identified projects are left alone), and an import accepts either form. Before the first write that re-keys them, the settings file is copied once to `config.json.pre-lowercase.bak`; an older version of the tool does not match the lower-case identity for a mixed-case remote, so after a downgrade restore that copy or enable the spaces again.
- A repository without any remote is identified by its absolute path; `doctor` notes that its enables will not survive a move or another machine.
- Outside a Git repository there is no project: only the default space and spaces on everywhere are active.
- The machine remembers the local folders where each project was last seen, so later commands can refresh that project's index files.

### FR-06: Enabling spaces in a project
- `faber-memory space` run inside a project shows a numbered list of all spaces with their state in this project (default: always on, locked; everywhere: on, locked; others: on or off) and toggles the chosen ones.
- `faber-memory space enable <name>` and `faber-memory space disable <name>` do the same without questions.
- Enabling or disabling refreshes this project's index files (FR-08) at once.
- Enables are stored in the machine's configuration, keyed by project identity; they are never written into the project repository except for the index files of FR-08.
- Disabling the last enabled space of a project removes its index files and blocks.

### FR-07: What a session loads
- The **global startup index** (written into each engine's global instruction file, as today) holds the default space and every space on everywhere. It is the same in every project, so the prompt cache keeps working across projects.
- The **project index** holds the spaces enabled in that project and nothing else. It exists only for projects that have at least one enabled space.
- Inside each index, sections appear in a fixed order: spaces on everywhere or enabled, by name, then the default space last. Each section is headed by the space's display name.
- Each index states the precedence once (FR-10).
- The global index and each project index have their own budgets with the defaults of feature 10 (flat budget and tree slice). Section headings and the precedence line are written on top of the flat budget and do not count against it; the tree guidance line and the closing line are reserved as in feature 10.
- Within an index the budget is shared among its spaces by feature 10's rules extended to any number of spaces: pinned entries of all spaces first; the flat budget left (and, separately, the tree slice) is split evenly among the spaces that need it, rounded down, with the remainder to the first space in section order; a space that needs less than its share gives the rest to the spaces that still have lines left out, again split evenly in section order, until no space can use more. A space without a valid tree stays flat as in feature 10 FR-04. When pinned entries alone exceed the flat budget, compile fails for that index as today and names the spaces.
- Index content depends only on committed space content, the space list and the enables; the same inputs give byte-identical output on every machine.

### FR-08: Where the project index is written, per engine
Placement was checked with the engines' current versions on 2026-12-04 (DEP-01).
- **Claude Code:** a managed block in the project's `CLAUDE.local.md`, which Claude Code loads in addition to the project's `CLAUDE.md`. The file is created when needed and listed in the repository's local exclude list (`.git/info/exclude`) so `git status` stays clean.
- **Antigravity:** a dedicated rule file `.agents/rules/faber-memory-spaces.md` with `trigger: always_on`, which Antigravity loads in addition to the project's other rules, listed in `.git/info/exclude`. `doctor` warns when the file nears Antigravity's per-file cap (DEP-01).
- Every project block names the project identity it was written for and tells the agent to ignore it when the repository's remote is a different one, as a best effort. This is not isolation: an engine loads a stale block before the agent can compare. The tool removes the blocks of a reassigned folder on the next Memory command run there or the next start of the MCP server there (FR-08 below), so later sessions are clean; the session in which the remote was changed, and a first session started before any Memory command or MCP server start there, can still see the old block (OQ-08).
- **Codex:** Codex loads only one project instruction file per folder (`AGENTS.override.md` replaces `AGENTS.md`), so no additive project file exists. The global Codex block tells the agent, when the session is inside a Git repository, to call `memory_get` with the identifier `index:project` once at the start; that call returns the project index for the project resolved by FR-05 (empty when it has no enabled space or no project is detected). (Alternative in OQ-01.) *Amended by [feature 14](../14-fewer-round-trips/prd.md) FR-01 (2026-12-07): the instruction is written only when remembered project folders have enabled spaces and names those folders (more than 20: the general Git-repository form); it is refreshed by the commands above and by the MCP server start.*
- An engine with no known per-project file uses the same tool-call path as Codex.
- The block or file is written by `space enable/disable`, and refreshed by `compile`, `sync`, `approve` and direct saves for every remembered project folder that still exists and still has the same identity. A folder that no longer exists is forgotten silently.
- A folder whose identity changed (its remote now points to another repository) gets its managed blocks and tool-created files removed, so it never keeps loading another project's spaces; a warning names the folder, and its new identity's enables apply the next time a command runs inside it.
- A target file that Git tracks in the project (for example a committed `CLAUDE.local.md`) is never written; `space enable` and `doctor` warn that the enabled spaces will not load for that engine in this project and name the file.
- In linked Git worktrees the exclude line goes into the repository's shared exclude list and is removed only when no worktree folder still has the block; each worktree folder is remembered and refreshed on its own.
- When the MCP server starts inside a project, it removes blocks written for another identity there and writes or refreshes that project's files for the installed engines, so a fresh clone of a project with enabled spaces has its project index from the next session on. The first session in a folder the tool has never seen does not load the project index at startup; the spaces are still reachable through search and fetch (FR-11).
- Only text inside the managed block is changed; a file the tool created and whose block becomes empty is removed, together with its exclude line.
- `doctor` run inside a project reports a missing or stale project block per engine and suggests `compile`.

### FR-09: Write target
- `memory_propose` takes a `space` field naming the target space. Without it the target is the default space.
- An agent may target another space only when that space is active in the current project; the tool description says to do so only when the user asked or agreed, and to ask when unsure. A proposal for any space other than the default is never saved directly: it always waits for review, where the user's approval is the consent.
- The `scope` field keeps only the value `project` (the project scope, unchanged). `personal` and `team` are no longer accepted (OQ-06): a call that uses them is refused with a message naming the `space` field.
- A memory the user dictates ("remember this", feature 06) is saved directly only in the default space. Dictated to any other space it goes to review, marked "user asked".
- Review (CLI and web UI) and `faber-memory approve` (single or batch) show each proposal's target space with its remote and apply the same checks, and lets the user change the target as a separate step before approving. A changed target must be active in the proposal's project, must not be read-only, and must hold the entry that an update or supersede proposal refers to; otherwise the change is refused.
- Pending proposals created before migration keep their target: `personal` means the default space, `team` the space named `team`.

### FR-10: Precedence
- When rules disagree, the more specific wins: **project rules, then rules of spaces enabled in the project or on everywhere, then the default space.** Each index states this in one line.
- Between two non-default spaces there is no order: the precedence line tells the agent to ask the user when two of them disagree. `doctor` reports an identifier used in more than one active space for the current project as a possible conflict.

### FR-11: Search and fetch
- `memory_search` and `memory_get` cover the project scope and the spaces active in the current project (default, everywhere, enabled). Entries of other spaces are not returned.
- A `space` filter on `memory_search` limits results to one active space; the `scope` filter keeps only `project` (FR-09).
- The tool description tells the agent to leave `scope` out to search the project and every active space, and to pass `project` only to exclude all spaces. When `scope: "project"` finds nothing but the same query matches entries of active spaces, the results stay empty and `metadata.warnings` carries a hint naming those spaces and saying to search again without `scope` (amended 2026-12-07, owner-requested after the 0.9.1 benchmark, discussion waived).
- Each result names its space.
- `memory_get` accepts `<space>:<id>`; a bare identifier held by several active spaces returns each, labelled.

### FR-12: Review, approve, sync per space
- `faber-memory review` groups pending proposals by target space.
- Approving writes to the target space by its submit mode: the default space by the personal push mode; a named space by `auto` or `pr`. A read-only space refuses approvals with a message.
- `faber-memory sync` pulls every configured space, whether or not it is active in the current folder, then recompiles the global index and refreshes the remembered project indexes. Concurrent pulls for the same space folder are serialized with a per-repository lock (parallel syncs coalesce with an in-flight pull) so simultaneous MCP server startups never race on Git refs. *Amended 2026-12-24 (approved by owner):* a space whose remote holds no commit yet is a known state: `sync` and the MCP startup sync skip it without a pull warning, and the next sync after the remote gets its first commit pulls it.
- `faber-memory push` pushes unpushed commits of every `auto` space and of the default space that have a remote, and names the space of any failure. It never pushes a `pr` space's default branch and never pushes a read-only space.

### FR-13: Moving an entry between spaces
- The web UI edit page has a space dropdown; the CLI has `faber-memory move <space>:<id> --to <space>`.
- A move adds the entry to the target space by its submit mode and removes it from the source space only after the entry is live in the target: present with the same content on the target's remote default branch (for a local-only target: committed there). Until then both show the move as pending; `sync` checks it, re-checking the target each time, and completes it once live.
- The source entry is removed only if it is unchanged since the move started; if it was edited meanwhile, the move stops as a conflict, both copies stay, and `sync` and `doctor` report it.
- The removal from the source goes by the source's own submit mode, and only after the target is live (a `pr` source gets a proposal branch removing the entry; the move stays pending until it merges).
- The tool cannot see a closed pull request (no host API). When the merged entry differs from the moved one, the move is cancelled and the source entry stays; `sync` and `doctor` report it. `faber-memory move --cancel <space>:<id>` cancels a pending move (for example after its pull request was closed): the tool stops all further move processing and the source entry stays unless a removal branch was already pushed to a `pr` source. In that case cancel names the branch and tells the user to close its pull request, since the tool cannot; if that pull request merges anyway, the source entry is deleted. The move record is kept after cancel so `doctor` can detect that case. `doctor` reports an entry of a move that is missing from both spaces, naming the last commit that held it, also after the move was cancelled.
- An interrupted move (the target is live but the source removal did not finish) is completed by the next `sync` and reported by `doctor` until then.
- A move into or out of a read-only space, to the same space, or of an identifier that already exists in the target is refused.
- A move to the project scope or between project scopes is out of scope (NG-02).

### FR-14: Settings export and import
- `faber-memory config export [file]` writes the portable settings to a JSON file (default `faber-memory-settings.json` in the user's home folder, so it does not land inside a project repository by accident): the space list (name, remote, submit mode, read-only, activation), per-project enables keyed by project identity, the budgets, the tree preferences (client, model, auto-update), and the default space's remote.
- It never writes local folders, credentials, tokens, metrics, locks, history backups, installed engines or proposals. In particular: projects identified by path (FR-05, including those whose remote is a local path) and their enables are left out (they stay on this machine); a remote that is a local path or `file:` URL is left out (the space is exported without a remote and reported); user names, passwords and tokens embedded in a remote URL are removed before writing.
- `faber-memory config import <file>` shows what it will add or change and asks for confirmation (`--yes` skips it). For each space not yet on this machine it asks the folder (Enter takes the default of FR-03) and clones it; then it applies enables, budgets and preferences, compiles, and refreshes project indexes for projects found under remembered folders (none on a new machine; they are written the first time `space` or `compile` runs inside the project).
- An existing space with the same name and the same remote is kept; with a different remote, import stops for that space and reports it, and the project enables that name it are not applied. A `pr` space without a remote is imported as `auto` with a warning. A tree client that is not installed is kept as a preference with a warning. *Amended 2026-12-24 (approved by owner):* before using a folder for any space, import checks it and, when it refuses, changes nothing in it, reports why, and does not apply that space's enables. It refuses a folder inside another Git repository (a new folder that is cloned from a remote with commits gets its own repository and is allowed), a bare repository, and a remote that starts with `-`. It never changes an existing repository: it keeps one only when it holds memory or nothing (the same test as SPC-17) and, if the export names no remote, has none; if the export names one, `origin` fetch and push addresses are that repository, the checked-out branch follows no other remote, and, when the remote has commits, the branch has an upstream on `origin` whose current commit on the remote is already in the folder and has not diverged. Otherwise the user links the folder first or chooses another.
- The export file may name company repositories; the export command says so.

### FR-15: Web UI
- A **Spaces** tab lists the spaces, the default first, each with its number of active entries, where it is on (everywhere, or the number of enabled projects), its remote and its sync state (up to date, unpushed commits, behind).
- Selecting a space ("Show entries", or the space filter on Browse) shows its entries, also when the space is not on in the folder the server runs in; such entries can be opened, edited and deleted. An edit or delete in a named space goes through that space's own folder and submit mode (a local commit, a direct push, or a pull-request branch), as a move does (FR-13).
- The Spaces tab lists remembered projects with their enabled spaces and lets the user toggle them (with the effects of FR-06).
- The review page shows each proposal's target space with a dropdown to change it (FR-09).
- The edit page has the move dropdown of FR-13.
- The Spaces tab adds a space (the questions of FR-03), changes everywhere and submit mode, and removes a named space (after confirmation). The default space is shown locked.
- The existing security rules of feature 04 (loopback only, token, CSRF) apply to every new action.

### FR-16: Migration
- On the first run of the new version:
  - The personal store becomes the default space with the same folder, remote and push mode.
  - An existing team store becomes a space named `team` with the same folder, remote and submit mode, **on everywhere**, so every session loads exactly what it loaded before.
  - A read-only personal host stays read-only.
- Entry files are not rewritten; their stored scope is read as the space they live in.
- Visible changes are limited to: section headings that use the space display names, the precedence line, and an identifier used in both personal and team, which today stops compile and from now on is listed in both sections and reported by `doctor` (FR-10). Headings and the precedence line are reserved guidance (FR-07), so no entry that fitted before is dropped.
- The configuration is backed up before migration and written in one step. Migration is recorded as done only after the first compile with the new configuration succeeds; until then it runs again on the next start, with the same result.
- The global index keeps the same entries; its section headings change to the space display names, and the precedence line is added once.
- `init --undo` and `reset` work as before and also remove project blocks and files the tool created.
- Migration runs once, is recorded in the configuration, and prints a short note naming `faber-memory space list` and the guide.

### FR-17: Status and health
- `doctor` adds a spaces check: unreachable remotes, unpushed commits per space, stale project blocks for the current project (FR-08), duplicate identifiers across active spaces (FR-10), pending moves (FR-13), and a project identified by path only (FR-05). *Amended 2026-12-24 (approved by owner):* a space whose remote is empty (no HEAD commit, no remote-tracking ref) is a WARN with a one-line hint to push a first commit, not a FAIL; a missing folder or a folder that is not a Git repository still FAILs.
- `faber-memory space list` and the web UI show the same state.
- `stats` counts lookups per space.

### FR-18: Documentation
- `docs/guide.md` explains spaces, the default space, everywhere versus enabled projects, the write target, precedence, moving, export and import, and migration.
- A `docs/how-it-works.md` page explains, step by step, how a session gets its rules: global index, project index per engine, search and fetch, approve and sync. The README stays user-focused and links to it.
- `docs/master-prd.md` and `docs/architecture.md` replace personal and team with spaces.

### FR-19: Alignment with feature 10
- Feature 10 applies per space: each space may hold its own tree file; category identifiers become `cat:<space>:<slug>`; tree budgets are shared among the spaces of the index that shows them (FR-07); `tree build|update|status` take a space name instead of `personal|team`; auto-update is a per-space setting (off for `pr` spaces); the `init` tree question asks auto-update for the default space and for each `auto` space on everywhere.
- Feature 10's PRD and acceptance criteria are amended in the same change that approves this spec or before feature 10 is built, whichever comes first.

---

## 5. Primary User / Execution Flow

```mermaid
flowchart TD
    A["init: folder and remote of the default space"] --> B["space add acme: folder, remote, submit mode, everywhere?"]
    B -->|everywhere| G["Global index: everywhere spaces + default"]
    B -->|enabled projects| C["In a project: faber-memory space, enable acme"]
    C --> P["Project index for this project (per engine)"]
    G --> S["Session: agent sees global index + project index"]
    P --> S
    S --> W["memory_propose: default space unless the user chooses another"]
    W --> R["review / approve by the target space's submit mode"]
    R --> X["compile and sync refresh global and project indexes"]
```

---

## 6. Edge Cases & Failure Modes

| Condition | Expected System Response |
| :--- | :--- |
| **Session outside a Git repository** | Only the default space and everywhere spaces are active; no project index. |
| **Project without a remote** | Identified by path; works; `doctor` notes the enables will not follow a move or another machine. |
| **Same project cloned in two folders** | Same identity, same enables; both folders get their index files. |
| **Remembered project folder deleted or moved** | Deleted: forgotten silently. Moved: re-remembered the next time a command runs inside it. |
| **Folder's remote changed to another project** | Its managed blocks and tool-created files are removed with a warning; the new identity's enables apply when a command runs there. |
| **Target instruction file is tracked by Git** | Not written; that engine fetches the project index by tool call; `doctor` names the file. |
| **MCP server cannot tell the project** | Only default and everywhere spaces are active; the project index request returns empty with "no project detected". |
| **Target pull request closed without merge** | The move is cancelled; the entry stays in the source. |
| **Remote URL holds a token** | Export writes it without the credentials. |
| **Space remote unreachable during sync** | The other spaces sync; the failure names the space; the index uses that space's last committed content. |
| **Agent proposes to a space not active in this project** | Refused with a message listing the active spaces. |
| **Dictated memory with a non-default target** | Goes to review, marked "user asked". |
| **Identifier present in two active spaces** | Both shown with space prefix; `doctor` reports a possible conflict. |
| **Move target is a `pr` space** | Both sides show "moving, pending" until the pull request merges; `sync` completes it. |
| **Move target already has the identifier** | Refused. |
| **Import names a space that exists with another remote** | That space is skipped and reported; the rest are imported. |
| **Import on a machine without some engines** | Engine wiring is not imported; `init` wires the engines present. |
| **Codex session in a project** | Global block tells the agent to fetch the project index once; until it does, only the global index is known. |
| **Existing `CLAUDE.local.md` or rule file written by the user** | Only the managed block is touched; the file is never removed when it holds other text. |
| **Many spaces enabled in one project** | The project budget is shared; dropped content gets the closing line of feature 10 FR-02; `doctor` warns. |
| **`scope: personal` or `scope: team` from an old agent** | Refused with a message naming the `space` field. |

---

## 7. Open Questions & Dependencies

| ID | Question / Dependency | Impact | Status |
| :--- | :--- | :--- | :--- |
| **OQ-01** | Codex project index. **Answer:** (a) one `memory_get` call at session start, told by the global block (FR-08). | Compatibility, safety | `Answered (owner, 2026-12-04)` |
| **OQ-02** | Default space name. **Answer:** internal name `personal`, shown as "Personal (default)" (FR-01). | Naming | `Answered (owner, 2026-12-04)` |
| **OQ-03** | Precedence of spaces on everywhere. **Answer:** they rank with enabled spaces, above the default space (FR-10). | Precedence | `Answered (owner, 2026-12-04)` |
| **OQ-04** | Default folder for new spaces. **Answer:** `~/.faber/spaces/<name>` (FR-03). | UX | `Answered (owner, 2026-12-04)` |
| **OQ-05** | Default submit mode for a new space. **Answer:** `auto` (FR-03). | Safety, UX | `Answered (owner, 2026-12-04)` |
| **OQ-06** | Compatibility window for the old `scope` values. **Answer:** no compatibility window; `personal` and `team` are dropped at once and only the `space` field targets a space (FR-09). Pending proposals made before migration keep their target (FR-09). | Compatibility | `Answered (owner, 2026-12-04)` |
| **OQ-07** | Deliver the project index through the MCP server's startup instructions instead of, or besides, files and the Codex call. **Answer:** no; keep files plus the Codex call (FR-06). The test below shows first-request delivery in normal Claude Code and in Codex with a registered tool, but Antigravity caches the instructions without giving them to the model, so one delivery path cannot serve every engine. | Compatibility, cost | `Answered (owner, 2026-12-05)` |
| **OQ-08** | Old project block after a checkout's remote changes. **Answer:** owner left it to the author; the window is accepted (rare, the block names its project and warns the agent, cleanup is automatic on the next Memory command or MCP server start), FR-08. | Security, cost | `Decided (author, owner delegated, 2026-12-04)` |
| **DEP-05** | In the tested CLI modes, every local stdio process starts in the session directory. Claude Code reports both repositories for a two-directory workspace, Antigravity reports them after root-change notifications, and Codex reports no roots, so the working-directory fallback applies. The Memory stdio server requests `roots/list` after initialization and on every root-change notification when the client supports roots; transport tests start the real server (SPC-127). Re-checked per engine before each release, like DEP-01. | Compatibility | `Done (2026-12-05); re-check per release` |
| **DEP-01** | Per-project file behaviour observed on 2026-12-04: Claude Code 2.1.332 loads `CLAUDE.local.md` with `CLAUDE.md`; Antigravity CLI 1.5.24 loads `.agents/rules/*.md` with `trigger: always_on` with other rules (per-file cap 24,000 bytes, rules budget 20,000 tokens); Codex CLI 0.173.0 loads one of `AGENTS.override.md`, `AGENTS.md`, fallback names per folder. Re-checked before each release. | Compatibility | `Open` |
| **DEP-02** | Feature 10 amendments (FR-19): written into feature 10's PRD and acceptance criteria on 2026-12-04, together with this approval. | Scope | `Done` |
| **DEP-03** | Feature 04 web UI security rules cover the new pages and actions. | Security | `Open` |
| **DEP-04** | Feature 08 measures the cost of a project index and of the Codex start-of-session call. | Evidence | `Open` |

### DEP-05 and OQ-07 CLI evidence (2026-12-05)

A synthetic stdio server ran from a subdirectory of one temporary Git repository, with a second Git repository passed via `--add-dir` in the multi-directory run. The probe requested `roots/list` after initialization and again on each root-change notification. The server returned a unique marker as its initialization instructions. Claude Code and Codex were pointed at local capture endpoints to inspect the first outbound model request before any tool call. Antigravity has no local model endpoint and stops at Google OAuth in a fresh profile, so its model-level check used the signed-in user profile: the probe server was registered for the duration of the run only and the configuration file was restored byte for byte afterwards.

| CLI | Server working directory | Roots with one / two directories | Initialization marker |
|---|---|---|---|
| Claude Code 2.1.332 | Session subdirectory in both runs | Session subdirectory / session subdirectory and added repository | Present in the first model request in normal print mode, including with zero tools. Absent in the tested `--bare` run. |
| Codex CLI 0.173.0 | Session subdirectory in both runs | Empty / empty, including after `--add-dir` | Present in the first model request with an exposed tool in both runs. Absent in the zero-tool control. |
| Antigravity CLI 1.5.24 and 1.5.25 | Session subdirectory in all runs | Initially empty. After root changes, the session subdirectory / both directories. In the two-directory run the added repository appeared first. | Written to `instructions.md` in the CLI MCP cache. Absent from the model's context in a signed-in 1.5.25 run, single and two-directory: the model replied ABSENT. The instructions of an already configured server were absent too. |

At the time of the test the Spaces implementation did not request client roots over stdio, so only the working-directory fallback was in use. It now requests `roots/list` after `notifications/initialized` and after each `notifications/roots/list_changed`, keeps the working-directory fallback when the client has no roots or answers with an error or an empty list, and is covered by stdio transport tests.

---

## 8. Review & Approval Record

> One row per event, appended at the end, never rewritten. The record starts with the 2026-12-24 change; earlier approvals predate it.

| Date | Kind | Scope | Author model | Reviewer model | Outcome | Ledger |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| 2026-12-24 | waiver | `FR-05` project identity, `FR-14` import folder checks, `SPC-150`–`SPC-162` | — | — | discussion waived by owner: the change was already reviewed in several cross-model rounds | — |
| 2026-12-24 | approval | `FR-05` project identity, `FR-14` import folder checks, `SPC-150`–`SPC-162` | — | — | approved by owner | — |
| 2026-12-24 | waiver | `FR-12` and `FR-17` empty space remote, `SPC-163`–`SPC-165` | — | — | discussion waived by owner: small change to how an empty remote is reported | — |
| 2026-12-24 | approval | `FR-12` and `FR-17` empty space remote, `SPC-163`–`SPC-165` | — | — | approved by owner | — |
