---
id: feature.spaces.prd
type: prd
feature: spaces
status: draft
last_updated: 2026-12-04
---

# FaberSEP Memory: Spaces — Product Requirements Document (PRD)

> **Purpose:** Replaces the fixed personal and team stores with **spaces**: one default space that is always on, plus any number of named spaces (a company, a client, a team) that the user turns on everywhere or only in the projects they choose (**WHAT** and **WHY**). Verification scenarios live in [acceptance_criteria.md](acceptance_criteria.md) (`SPC-` prefix). The category tree of [feature 10](../10-category-tree-index/prd.md) becomes per space (FR-19).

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
- A space is a Git repository of memory entries with: a name, a local folder, an optional remote, a submit mode (`auto`: commit and push directly, falling back to a pull request when the push is refused; `pr`: always a pull request), a read-only flag, and an activation: **everywhere** or **enabled projects**.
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

### FR-03: Adding a space (`faber-memory space add <name>`)
- Asks, as numbered questions on an interactive terminal:
  1. Folder; Enter takes `~/.faber/spaces/<name>`.
  2. Git remote; Enter skips it (a local-only space).
  3. Submit mode: `auto` (default) or `pr`.
  4. On everywhere? Default **no**.
- When the remote holds entries, the space is cloned; when the folder is already a Git repository, it is reused; otherwise an empty space repository is created and, with a remote, linked and pushed.
- Flags `--path`, `--remote`, `--submit-mode`, `--everywhere`, `--read-only` and `--yes` give the answers without questions.
- An invalid or duplicate name, a remote that cannot be reached, or a folder that is a Git repository holding something other than memory entries stops the command with a message; nothing is registered.
- A space added with "on everywhere" is compiled into the global startup index at once.

### FR-04: Managing spaces
- `faber-memory space list` shows every space: name, folder, remote, submit mode, read-only, activation, and the projects where it is enabled.
- `faber-memory space set <name> everywhere on|off` and `faber-memory space set <name> submit-mode auto|pr` change a named space.
- `faber-memory space remove <name>` forgets a named space on this machine (after confirmation; `--yes` skips it). Its folder and history stay. Its per-project enables are dropped and its index blocks removed.
- All of these refuse the default space where FR-01 forbids the change, with a message.

### FR-05: Project identity
- A project is the Git repository that contains the current working directory (or the folder the engine reports as its root).
- It is identified by the URL of its `origin` remote (or, without `origin`, its first remote), normalised so that the HTTPS and SSH forms and a trailing `.git` give the same identity. So the same project is recognised in another folder and after a fresh clone.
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
- The global index and each project index have their own budgets with the defaults of feature 10 (flat budget and tree slice); within an index the budget is shared among its spaces as feature 10 shares it between scopes (even split, unused share rolls over).
- Index content depends only on committed space content, the space list and the enables; the same inputs give byte-identical output on every machine.

### FR-08: Where the project index is written, per engine
Placement was checked with the engines' current versions on 2026-12-04 (DEP-01).
- **Claude Code:** a managed block in the project's `CLAUDE.local.md`, which Claude Code loads in addition to the project's `CLAUDE.md`. The file is created when needed and listed in the repository's local exclude list (`.git/info/exclude`) so `git status` stays clean.
- **Antigravity:** a dedicated rule file `.agents/rules/faber-memory-spaces.md` with `trigger: always_on`, which Antigravity loads in addition to the project's other rules, listed in `.git/info/exclude`.
- **Codex:** Codex loads only one project instruction file per folder (`AGENTS.override.md` replaces `AGENTS.md`), so no additive project file exists. The global Codex block tells the agent to call `memory_get` with the identifier `index:project` once at the start of a session in a project; that call returns the project index for the current project (empty when none). (Alternative in OQ-01.)
- An engine with no known per-project file uses the same tool-call path as Codex.
- The block or file is written by `space enable/disable`, and refreshed by `compile`, `sync`, `approve` and direct saves for every remembered project folder that still exists and still has the same identity. A folder that no longer exists is forgotten silently; a folder whose identity changed is skipped with a warning.
- Only text inside the managed block is changed; a file the tool created and whose block becomes empty is removed, together with its exclude line.
- `doctor` run inside a project reports a missing or stale project block per engine and suggests `compile`.

### FR-09: Write target
- `memory_propose` takes a `space` field naming the target space. Without it the target is the default space.
- An agent may target another space only when that space is active in the current project; the tool description says to do so only when the user asked or agreed, and to ask when unsure.
- The existing `scope` field stays accepted for one minor-version cycle: `personal` means the default space, `team` means the space named `team` (created by migration, FR-16), `project` is unchanged. Using both fields with different meanings is an error.
- A memory the user dictates ("remember this", feature 06) is saved directly only in the default space. Dictated to any other space it goes to review, marked "user asked".
- Review (CLI and web UI) shows each proposal's target space and lets the user change it before approving.

### FR-10: Precedence
- When rules disagree, the more specific wins: **project rules, then rules of spaces enabled in the project or on everywhere, then the default space.** Each index states this in one line.
- Between two non-default spaces there is no order; `doctor` reports an identifier used in more than one active space for the current project as a possible conflict.

### FR-11: Search and fetch
- `memory_search` and `memory_get` cover the project scope and the spaces active in the current project (default, everywhere, enabled). Entries of other spaces are not returned.
- A `space` filter on `memory_search` limits results to one active space; the old `scope` filter maps as in FR-09.
- Each result names its space.
- `memory_get` accepts `<space>:<id>`; a bare identifier held by several active spaces returns each, labelled.

### FR-12: Review, approve, sync per space
- `faber-memory review` groups pending proposals by target space.
- Approving writes to the target space by its submit mode: the default space by the personal push mode; a named space by `auto` or `pr`. A read-only space refuses approvals with a message.
- `faber-memory sync` pulls every configured space, whether or not it is active in the current folder, then recompiles the global index and refreshes the remembered project indexes.
- `faber-memory push` pushes unpushed commits of every space that has a remote, and names the space of any failure.

### FR-13: Moving an entry between spaces
- The web UI edit page has a space dropdown; the CLI has `faber-memory move <space>:<id> --to <space>`.
- A move adds the entry to the target space by its submit mode and removes it from the source space only after the entry is live in the target (committed, or its pull request merged). Until then both show the move as pending; `sync` completes it when it sees the merge.
- A move into a read-only space, to the same space, or of an identifier that already exists in the target is refused.
- A move to the project scope or between project scopes is out of scope (NG-02).

### FR-14: Settings export and import
- `faber-memory config export [file]` writes the portable settings to a JSON file (default `faber-memory-settings.json` in the current folder): the space list (name, remote, submit mode, read-only, activation), per-project enables keyed by project identity, the budgets, the tree preferences (client, model, auto-update), and the default space's remote.
- It never writes local folders, credentials, tokens, metrics, locks, history backups, installed engines or proposals.
- `faber-memory config import <file>` shows what it will add or change and asks for confirmation (`--yes` skips it). For each space not yet on this machine it asks the folder (Enter takes the default of FR-03) and clones it; then it applies enables, budgets and preferences, compiles, and refreshes project indexes for projects found under remembered folders (none on a new machine; they are written the first time `space` or `compile` runs inside the project).
- An existing space with the same name and the same remote is kept; with a different remote, import stops for that space and reports it. A tree client that is not installed is kept as a preference with a warning.
- The export file may name company repositories; the export command says so.

### FR-15: Web UI
- A sidebar lists the spaces, the default first, each with its number of active entries, where it is on (everywhere, or the number of enabled projects), its remote and its sync state (up to date, unpushed commits, behind).
- Selecting a space shows its entries, grouped by category when it has a feature 10 tree and by type otherwise.
- A Projects page lists remembered projects with their enabled spaces and lets the user toggle them (with the effects of FR-06).
- The review page shows each proposal's target space with a dropdown to change it (FR-09).
- The edit page has the move dropdown of FR-13.
- A Spaces settings page adds a space (the questions of FR-03), changes everywhere and submit mode, and removes a named space. The default space is shown locked.
- The existing security rules of feature 04 (loopback only, token, CSRF) apply to every new action.

### FR-16: Migration
- On the first run of the new version:
  - The personal store becomes the default space with the same folder, remote and push mode.
  - An existing team store becomes a space named `team` with the same folder, remote and submit mode, **on everywhere**, so every session loads exactly what it loaded before.
  - A read-only personal host stays read-only.
- Entry files are not rewritten; their stored scope is read as the space they live in.
- The global index keeps the same entries; its section headings change to the space display names, and the precedence line is added once.
- `init --undo` and `reset` work as before and also remove project blocks and files the tool created.
- Migration runs once, is recorded in the configuration, and prints a short note naming `faber-memory space list` and the guide.

### FR-17: Status and health
- `doctor` adds a spaces check: unreachable remotes, unpushed commits per space, stale project blocks for the current project (FR-08), duplicate identifiers across active spaces (FR-10), pending moves (FR-13), and a project identified by path only (FR-05).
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
| **Folder's remote changed to another project** | Skipped with a warning; its old blocks stay until `space` is run there. |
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
| **`scope: team` from an old agent when no space named `team` exists** | Refused with a message naming the `space` field. |

---

## 7. Open Questions & Dependencies

| ID | Question / Dependency | Impact | Status |
| :--- | :--- | :--- | :--- |
| **OQ-01** | Codex project index: (a) one `memory_get` call at session start, told by the global block (recommended: safe, works for any engine, costs one call per session in projects with enabled spaces); or (b) a managed `AGENTS.override.md` that copies the project's `AGENTS.md` plus the block (no extra call, but Codex then ignores later edits to `AGENTS.md` until `compile` runs, and the copy is easy to get wrong). | Compatibility, safety | `Open (owner)` |
| **OQ-02** | Default space: internal name `personal`, shown as "Personal (default)" (recommended, keeps entry files and old agents working), or another name? | Naming | `Open (owner)` |
| **OQ-03** | Spaces on everywhere rank with enabled spaces in precedence, above the default space (recommended), or between enabled spaces and the default? | Precedence | `Open (owner)` |
| **OQ-04** | Default folder for new spaces `~/.faber/spaces/<name>` (recommended)? | UX | `Open (owner)` |
| **OQ-05** | Default submit mode for a new space `auto` as for today's team store (recommended), or `pr`? | Safety, UX | `Open (owner)` |
| **OQ-06** | Keep the old `scope` field of the MCP tools working for one minor version (recommended), or longer? | Compatibility | `Open (owner)` |
| **DEP-01** | Per-project file behaviour observed on 2026-12-04: Claude Code 2.1.332 loads `CLAUDE.local.md` with `CLAUDE.md`; Antigravity CLI 1.5.24 loads `.agents/rules/*.md` with `trigger: always_on` with other rules (per-file cap 24,000 bytes, rules budget 20,000 tokens); Codex CLI 0.173.0 loads one of `AGENTS.override.md`, `AGENTS.md`, fallback names per folder. Re-checked before each release. | Compatibility | `Open` |
| **DEP-02** | Feature 10 amendments (FR-19). | Scope | `Open` |
| **DEP-03** | Feature 04 web UI security rules cover the new pages and actions. | Security | `Open` |
| **DEP-04** | Feature 08 measures the cost of a project index and of the Codex start-of-session call. | Evidence | `Open` |
