# FaberSEP Memory: User Guide and Reference

The [README](../README.md) gets you started in plain words. This page is the technical side: how it works inside, every setup option, every command and where each file lives.

- [How it works](#how-it-works)
- [Spaces](#spaces)
- [Where files live](#where-files-live)
- [Connecting engines (`init`)](#connecting-engines-init)
- [Importing existing notes](#importing-existing-notes)
- [Reviewing proposals](#reviewing-proposals)
- [Team mode (shared private repo)](#team-mode-shared-private-repo)
- [Writing a memory file by hand](#writing-a-memory-file-by-hand)
- [Health and usage (`doctor`, `stats`)](#health-and-usage-doctor-stats)
- [Updating and cleaning up](#updating-and-cleaning-up)
- [CLI command reference](#cli-command-reference)
- [MCP tools](#mcp-tools)
- [Specs](#specs)

---

## How it works

```mermaid
flowchart LR
    subgraph Git["Git HEAD (source of truth)"]
        T["Named spaces<br/>(team, company, client)"]
        P["Personal (default)<br/>(~/.faber/memory)"]
        PR["Project repo<br/>(.faber/memory/)"]
    end

    T & P -->|"Deterministic compile<br/>(< 1,500 tokens)"| L0["L0: MEMORY.md<br/>(always loaded, cache-warm)"]
    T & P & PR -->|"In-memory BM25<br/>(reindexes on HEAD change)"| L1["L1: memory_search<br/>(compact summaries)"]
    L1 -->|"Fetch exact ID"| L2["L2: memory_get<br/>(full Markdown body)"]

    L0 --> Agent["AI coding agent"]
    L2 --> Agent
```

1. **Git is the single source of truth.** Every active memory entry is a small Markdown file committed to Git (`HEAD`). Uncommitted files are never silently trusted.
2. **Three layers keep context small and prompt-cache friendly:**
   - **L0 (`MEMORY.md`):** a short, deterministic table of contents compiled from Personal (default) and every space that is on everywhere (hard cap: 1,500 estimated tokens). It has no timestamps, pending counts or machine paths, so the prompt prefix stays byte-identical from turn to turn and the provider's prompt cache keeps working. The header names the package version, so the prefix changes once per upgrade.
   - **L1 (`memory_search`):** the agent searches with a built-in pure-JS BM25 index and gets compact summaries back. BM25 matches words, not meanings: "package manager" will not find an entry that only says "pnpm". See [why BM25](why-faber-memory.md#5-why-pure-js-bm25-instead-of-embeddings--semantic-search).
   - **L2 (`memory_get`):** the agent fetches the full Markdown body only for the entry it needs.
3. **Agents propose; humans approve (`pre-memory`).** Active memory is read-only for agents. `memory_propose` stages a proposal in `pre-memory`; you approve it with `review` or `approve`, and approvals land in one Git commit followed by an L0 recompile.
4. **What you dictate is saved at once.** When you explicitly tell the agent to remember something, it calls `memory_propose` with `source: "user"` and your exact words. A memory for the default space is then committed directly (one commit, your words in the commit message), always listed in L0, and applies from the next session. See [Memories you dictate](#memories-you-dictate).
5. **Spaces and project rules:**
   - **Personal (default):** your own rules and preferences in a local Git repo (default `~/.faber/memory`), active everywhere.
   - **Named spaces:** rules for a team, company or client, each in its own Git repo, on everywhere or only in the projects you enable them in. See [Spaces](#spaces).
   - **Project rules:** optional repo-specific memory in `<repo>/.faber/memory/`. It is searchable in that project but never compiled into the global L0.

## Spaces

FaberSEP Memory organizes rules into **spaces**. Each space is a Git repository of memory entries.

### Default space (`Personal (default)`)

`faber-memory init` creates one **default space** (`personal`, shown as **Personal (default)**) at `~/.faber/memory` and optionally links a private Git remote. The default space is always active everywhere and cannot be removed, renamed, or turned off.

### Everywhere versus enabled projects

Add named spaces for a company, client, or team with `faber-memory space add`. On a terminal it asks, one question at a time with a default for each: the name, the folder (`~/.faber/spaces/<name>`), the Git remote (Enter keeps the space on this machine only), whether changes are saved directly or as pull requests, whether the space is on everywhere and, inside a project, whether to turn it on there now. Flags give the answers without questions, for scripts:

```bash
faber-memory space add                                          # interactive
faber-memory space add acme --remote git@github.com:acme/memory.git --yes
faber-memory space set acme everywhere on|off
faber-memory space enable acme    # run inside a project repository
faber-memory space disable acme
faber-memory space list
faber-memory space remove acme
```

- **Everywhere:** compiled into the global startup index loaded in every session.
- **Enabled projects:** loaded only in the projects where you enabled the space (via `CLAUDE.local.md` for Claude Code, `.agents/rules/faber-memory-spaces.md` for Antigravity, or `memory_get("index:project")` for Codex, whose global block lists the project folders that have enabled spaces).

The **Spaces** tab of `faber-memory web` does the same: it lists every space with its entries, where it is on, its remote and sync state; adds, changes and removes spaces; and turns spaces on or off per remembered project. The Browse tab's space filter shows any space's entries, also one that is off in the current folder.

In the **Browse** tab, buttons above the list show which memories every new session starts with (whole or as one line), which are meant for startup but do not fit the budget, and which are found only by search.

### Write target and precedence

- `memory_propose` targets the default space unless `space` (an active space) or `scope: "project"` is passed. The legacy `scope: "personal"` and `scope: "team"` values are rejected with a message naming `space`.
- User-dictated memories (`source: "user"`) save directly only in the default space; dictated to any other space they stage for review marked `user asked`.
- **Precedence:** project rules > enabled and everywhere spaces > Personal (default). If two non-default spaces disagree, the agent asks the user; `faber-memory doctor` reports identifiers present in more than one active space.

### Moving entries between spaces

Move an entry with `faber-memory move <space>:<id> --to <space>` (or from the web UI edit page):
- Moving to a direct (`auto` or default) space completes immediately.
- Moving to a `pr` space stays pending until the target PR merges; `faber-memory sync` then removes the source entry if it is unchanged.
- Cancel a pending move with `faber-memory move --cancel <space>:<id>`.

### Settings export and import

Move your setup to another machine without copying local paths or credentials:

```bash
faber-memory config export              # writes ~/faber-memory-settings.json
faber-memory config import <file>       # previews changes, asks folders, clones & applies
```

Credentials in remote URLs are stripped, and path-only projects or local-path remotes are omitted.

### Migration from personal and team

Existing installations migrate automatically on the first compile: `personal` becomes the default space and an existing `team` store becomes a named space `team` set to **everywhere**, preserving your entries and pending proposals. See [How it works](how-it-works.md) for the full session lifecycle.

## Where files live

| What | Default path |
| :--- | :--- |
| Personal memory repo | `~/.faber/memory` (`init <folder>` or `setup <folder>` to choose another) |
| Config | `~/.config/faber-memory/config.json` |
| Compiled L0 index | `~/.config/faber-memory/state/MEMORY.md` |
| Pending proposals (`pre-memory`) | `~/.config/faber-memory/state/pre-memory/<root-uuid>/` |
| Team serving clone | `~/.config/faber-memory/clones/team` (`setup --team ... --path <dir>` to choose another) |
| Local metrics ledger (v0.2) | `~/.config/faber-memory/state/metrics.jsonl` |
| Project memory | `<repo>/.faber/memory/` |

Set `FABER_MEMORY_HOME` to move everything under `~/.config/faber-memory` somewhere else (useful for tests and sandboxes).

## Connecting engines (`init`)

If no personal or team memory is configured yet, `init` first creates the personal repo at `~/.faber/memory` (or at `<folder>` with `init <folder>`; an existing folder is reused and its files are left alone). It then compiles L0, backs up every touched file as `.bak`, writes a marked `<!-- faber-memory:start --> ... <!-- faber-memory:end -->` block, and registers the `faber-memory` MCP server (`faber-memory serve`, the globally installed command; run `npm install -g @fabersep/memory` first, or `init` stops and says so). `init --undo` removes the block and the server entry and keeps your memory repos and proposals.

`init` prints one line per engine (connected, updated, already connected). Add `--details` to see each touched file with its Before/After lines. To see what would change without writing anything, run `init --preview` (alias `--dry-run`). A repeated `init` leaves files that are already set up untouched. `--apply` is still accepted and does the same as plain `init`.

`init` never overwrites an MCP config it cannot edit safely, such as a JSON file with comments or a Codex `config.toml` that sets `faber-memory` as an inline table. It leaves the file as it is, says which file it skipped and what to do, and still connects the other engines (the exit code stays 0). `init --undo` leaves such a file alone too and asks you to remove the entry by hand.

Without `--engine`, `init` targets the engines it finds (`~/.claude`, `~/.gemini`, `~/.cursor`, `~/.codex`), or Claude Code if it finds none.

```bash
faber-memory init --engine claude-code,antigravity
faber-memory init --engine claude-desktop   # Claude Desktop is not auto-detected
```

| Engine | Instruction file | MCP config | Notes |
| :--- | :--- | :--- | :--- |
| **Claude Code** | `~/.claude/CLAUDE.md` (`@path` include) | `~/.claude.json` | L0 include, tool guidance line and MCP tools |
| **Antigravity** | `~/.gemini/GEMINI.md` (index inlined in the block) | `~/.gemini/config/mcp_config.json` | L0 text in the block, tool guidance line and MCP tools |
| **Claude Desktop** | none | `claude_desktop_config.json` | MCP tools only (`--engine claude-desktop`) |
| **Cursor** | none (gap) | `~/.cursor/mcp.json` | MCP tools only |
| **Codex** (CLI and desktop app) | `~/.codex/AGENTS.md` (index inlined in the block) | `~/.codex/config.toml` (`[mcp_servers.faber-memory]`, read tools pre-approved) | L0 text in the block, tool guidance line, project-index line and MCP tools |

The instruction block includes one fixed line that tells the agent to use `memory_search` / `memory_get` for details, to call `memory_propose` when it learns a durable rule, decision, lesson or preference, and to pass `source: "user"` with your exact words when you explicitly ask it to remember something. The line never changes between sessions, so it does not hurt prompt caching. Run `init` again after an upgrade to refresh it.

### The inlined startup index (Antigravity, Codex)

Claude Code imports the startup index file with `@path`, so its block stays one line. Antigravity and Codex cannot import a file from their instruction file, so for them the managed block holds the compiled startup index text itself, followed by the tool guidance line. The agent starts every session with the index already in context instead of spending a turn reading `MEMORY.md`. Codex's block adds one more line: inside a Git repository, call `memory_get` with `index:project` once at the start (the project index; empty until project spaces exist).

- **Kept current:** `compile`, `sync`, `approve` and a direct save rewrite the block whenever it differs from the block they would write, even if `MEMORY.md` did not change. They only update a file that already holds a FaberSEP block; they never create the file or add a block (that is `init`'s job). Text outside the block is kept byte for byte, and a symlinked file stays a symlink. `compile --check` never writes it.
- **Stale block:** if the file cannot be written (read-only, locked), `MEMORY.md` is still updated and the command prints a warning naming the engine. `doctor` reports a block that differs from the compiled index. Fix the file, then run `faber-memory compile` to repair it.
- **Size:** the block costs about as many tokens as the startup index (the `tokenBudget`, 1,500 estimated tokens by default). `doctor` shows each inlined block's size in bytes and estimated tokens. Antigravity caps each rules file at 24,000 bytes, so `init`, `compile` and `doctor` warn when `~/.gemini/GEMINI.md` grows past it. Codex reads its global `~/.codex/AGENTS.md` whole; its `project_doc_max_bytes` cap (32 KiB by default, cut silently from the end) applies only to project `AGENTS.md` files, which this tool never writes, so Codex gets no size warning.
- **Markers:** an entry listed in the index may not contain the `<!-- faber-memory:start -->` or `<!-- faber-memory:end -->` markers; compile fails with a hygiene error naming the entry.

On a new Codex connection, `init` also pre-approves the two read-only tools (`memory_search`, `memory_get`) in `config.toml`, so lookups never wait for permission; `memory_propose` still asks. An existing `[mcp_servers.faber-memory]` table is left as it is, and `doctor` prints the lines to add.

`init` never changes your engine's own settings. If you use Claude Code and don't want two memory systems at once, see [disabling Claude auto-memory](troubleshooting.md#claude-auto-memory).

Assistants started from a terminal (Claude Code, Antigravity, Codex) get the bare command `faber-memory serve`. GUI apps (Claude Desktop, Cursor) may not share your shell's `PATH`, so their entry holds the absolute path of the command found when `init` ran; if you later move or reinstall it elsewhere, `doctor` warns about the stale path and `init` fixes it. Earlier versions wrote `npx -y @fabersep/memory serve`; `init` replaces that entry in place, and `init --undo` removes both kinds. An entry you wrote yourself (for example a pinned `npx -y @fabersep/memory@<version> serve`) is never changed or removed.

## Importing existing notes

Import is deterministic and spends no LLM tokens. Everything goes to `pre-memory` first.

```bash
# Any folder of Markdown (.md) files
faber-memory import --from markdown-dir ./path/to/notes

# Claude Code auto-memory folder
faber-memory import --from claude-memory ~/.claude/projects/<your-project>/memory

# One AGENTS.md or CLAUDE.md, one entry per # / ## heading
faber-memory import --from agents-md ./AGENTS.md --split-headings

# Cursor rules
faber-memory import --from cursor-rules ./.cursor/rules
```

- Frontmatter (`id`, `type`, `summary`) is inferred. Index files (`MEMORY.md`, `CATALOG.md`, `README.md`, `INDEX.md`) are skipped, and near-duplicates of active entries are skipped.
- With `--split-headings`, a heading that has nothing under it but other headings (such as a `# Rules` title) is not turned into an entry.
- **Hygiene:** items with secrets or machine-specific paths are left out, and the command ends with a `NOT imported: N item(s)` line. Add `--normalize-paths` to turn `/Users/<name>/` and `/home/<name>/` into `~/` in the staged copy (your source files stay untouched). See [machine-specific paths](troubleshooting.md#machine-specific-paths).
- `--scope team|project` imports into another scope. `--approve` approves right away (personal scope only).

## Reviewing proposals

```bash
faber-memory review
```

The review shows a progress line (`[ 1 / 17 ]  Approved: 0 | Rejected: 0 | Skipped: 0`) and one card per proposal:

| Key | Action |
| :--- | :--- |
| `a` | Approve (queued for one batch commit) |
| `e` | Edit the body, then approve |
| `r` | Reject and delete |
| `s` | Skip for now |
| `v` | View the full body of a truncated entry |
| `b` | Back to the previous proposal |
| `q` | Quit and save (`Ctrl+C` also saves) |

A rule or preference the agent proposes on its own (for example one you stated in passing, without "remember") is staged with `l0: line` even if the agent chose `none`, so after approval it is in the startup index of every session; set it back to `none` in the web UI Review page if it only needs to be searchable. Spaces only; project entries keep `none`.

Shortcuts: `review --approve-all`, `approve <id1> <id2>`, `reject <id>`, `reject --all`. The new L0 applies to new sessions; reviewing at the end of a session keeps the running session's prompt cache intact.

### A long queue: marks and Analyze

The Review page of `faber-memory web` marks proposals that need care, without a model: the same text is already saved, a newer proposal updates the same entry, the entry changed or was retired after the proposal was made, or approving would replace a long text with a much shorter one. **Approve all** leaves marked proposals undecided.

**Analyze** asks a model to label every pending proposal, with a short summary and a reason: **Must** (agents go wrong without it), **Worth** (useful), **Revise** (keep, but not as written; often with a suggested text) or **Drop** (duplicate, outdated or of one-time use). Each label is a group you can close; its heading approves the whole group with one click (**Delete all** for Drop). Tick **Approve** on the proposals you want and press **Commit Batch** to save them; the others stay in the queue. **Delete** removes a proposal at once, after a confirmation. With more than one space, each card names its space or project, and a filter shows one of them.

The **Settings** page picks the client, model and effort for the analysis and for the category tree, and the language of the summaries. Antigravity and Codex are asked for their current models; for other clients the page offers known names. **Test** checks the values with one short call. Until you choose a client, the tree uses the first installed one, and the analysis uses the client of the tree with a mid-range model at medium effort.

### Memories you dictate

When you tell the agent "remember this" (in any language), it passes `source: "user"` and your exact words (`user_quote`) to `memory_propose`. For **personal** memory this skips review:

- the hygiene scan still runs, over your words too, and blocks secrets and machine paths; the near-duplicate check still runs;
- the entry is committed in one commit (`memory(create): <id> [user]`, with `User asked: "<your words>"` in the body) and L0 is recompiled; `l0: none` becomes `line`, so the rule is always in the startup index;
- with push mode `auto` it is pushed; with `ask` or `never` it stays local and the unpushed reminder shows it;
- the running session's prompt is not changed; the new L0 applies from the next session.

Limits: memories for a named space or the project, a 6th dictated memory in one session, or a full L0 still go to `pre-memory` (marked "user asked" in `review` and the web UI). A read-only host refuses.

See and undo: `status` and `doctor` count direct saves of the last 7 days, the web UI marks them **added directly**, and `faber-memory undo <entry-id>` (or the web UI's Undo button) reverts the save in one new commit. Turn the feature off with `faber-memory config set-direct-save off`; dictated memories then wait for review like any proposal.

## Personal remote and a second machine

Your personal memory is a plain Git repo, so you can keep it on a Git host too:

```bash
faber-memory remote add git@github.com:<you>/<private-repo>.git
```

- `remote add` links the folder to the remote and sets the upstream. If the remote holds no memory yet (a host-created `README.md` is fine), it also pushes. It refuses a **public** GitHub or GitLab repository unless you pass `--allow-public`, because personal memory often names your machines and projects.
- **Second machine:** run `faber-memory setup --remote <url>` on the new machine, then `faber-memory init`. It takes over the remote's memory on the remote's default branch and sends nothing, so read access is enough.
- **The folder already holds other memory:** the two memories are joined on this machine only. Nothing is sent, and from then on nothing is sent automatically, whatever the push mode. When you are ready, run `faber-memory push` (or use the push button of the web page). It sends the folder's whole history, **including files you deleted**; after that the push mode applies again.
- Linking stops, says why and leaves your files alone when: both sides hold a different version of the same file; either side is not a memory repository (for example a code project); the folder has uncommitted files or lies inside another Git repository; a file that Git ignores would be overwritten; or it is unclear which branch of the remote to follow.
- After `review` or `approve` commits, the push mode decides what happens: `ask` (default) asks `Push N commit(s) to origin now? [Y/n]` on a terminal, `auto` pushes, `never` does nothing. Change it with `faber-memory config set-push-mode <ask|auto|never>`. Scripts and CI never get a prompt; with `ask` they do not push and print a reminder.
- `faber-memory push` pushes on demand. When commits are not pushed, `status`, `doctor` and the first MCP answer of a session say so in one line. The line never goes into L0.
- On two writing machines, approve pulls with rebase before it commits. A rejected push is fetched, rebased once and retried; a conflict leaves your commit in place and tells you how to merge.
- **Read-only hosts** (a server that runs agents, CI) only read: `faber-memory setup --read-only <url> [path]` clones to `~/faber-memory` by default, and `sync` or MCP start pulls and compiles. Proposals, approvals and pushes are refused there; `doctor` checks the clone is clean, on its branch and pulled in the last 7 days. Give that host read-only access (for example a read-only deploy key).

## Team mode (shared private repo)

A team shares rules through a named space whose Git repo the whole team can reach:

```bash
# 1. Add the team's repo as a space that is on everywhere (or leave --everywhere off and enable it per project)
faber-memory space add team --remote https://github.com/your-org/team-memory.git --submit-mode pr --everywhere

# 2. Connect your engines (skip if done already)
faber-memory init

# 3. Review and approve; approvals for the team space follow its submit mode
faber-memory review

# Later: pull teammates' changes
faber-memory sync
```

`faber-memory setup --team <url>` still works and does the same as step 1 with a space named `team`, on everywhere. Existing team setups become that space automatically ([Migration](#migration-from-personal-and-team)).

**How approvals to a shared space are pushed (submit mode):**

- **`auto`:** pushes **straight to the space repo's default branch** from a clean temporary worktree. If branch protection rejects the push, it creates a branch and opens a PR instead.
- **`pr`:** always opens a PR. Choose this if team rules should always get a second pair of eyes. Change it later with `faber-memory space set team submit-mode pr`.

> **Warning:** with `auto` and an unprotected default branch, an approval goes live for the whole team at once. Protect the branch or use `pr` mode for shared teams.

Run `faber-memory compile --check` in the team repo's CI to block schema errors, duplicates, an over-budget L0 and hygiene violations.

## Writing a memory file by hand

```markdown
---
id: no-broad-process-kill
type: rule
scope: personal
summary: Never run pkill or killall by broad pattern; stop only your own PID or task.
tags: [safety, shell]
---

Never kill processes by broad name patterns like `pkill node` or `killall python`.
Always stop only the specific PID or background task you started.
```

Valid `type` values: `rule`, `decision`, `lesson`, `preference`, `reference`. Commit the file with Git, then run `faber-memory compile`.

Optional `aliases` list other ways a user may ask for the same thing, so search finds the entry when the words differ: at most 5 phrases, each at most 60 characters, plain words (no quotes or line breaks). They are scanned for secrets and machine paths like the body.

```markdown
aliases:
  - "requests taking too long"
  - "slow billing calls"
```

## Health and usage (`doctor`, `stats`)

**`doctor`** is a read-only checklist (`PASS` / `WARN` / `FAIL`, each with a fix hint) of: config and Git roots, the compiled L0 (missing, stale or over budget), schema, IDs and hygiene, engine wiring, the `pre-memory` queue (stale or failed proposals), and L0 stability (how often it changed in the last 7 days). It exits `1` on any `FAIL`, or on any `WARN` with `--strict`. `--json` prints the report as JSON.

**`audit`** is a separate, read-only report on the memory itself: `faber-memory audit [--json] [--stale-days <n>] [--strict]`. It reads the committed active entries (global spaces and the project's own) and lists, without changing any file or Git state and without calling a model:

- `broken-reference`: a `superseded_by` that names no entry (or the entry itself), a `superseded` entry with no `superseded_by`, or a body link to a bare `<id>.md` that matches no entry;
- `duplicate`: two active entries with near-identical text (similarity 0.7 or more), or the same id in two spaces;
- `contradiction`: two active entries on the same topic where exactly one summary is negated ("never", "not", "avoid", ...). It is a keyword heuristic, so read it as "possibly";
- `review-overdue`: entries whose optional `review_at: YYYY-MM-DD` frontmatter date is today or earlier, oldest first;
- `stale`: entries whose `last_verified` is more than `--stale-days` (default 90) old.

The exit code is `0` unless `--strict` is given and there are findings. `doctor` adds an information-only line when entries are due for review. `review_at` never reaches the startup index.

**`stats`** reads a local, private metrics ledger (it never leaves your machine) and reports:

- context size: L0 tokens, MCP tool schema tokens, corpus size;
- retrieval: searches, gets, hit rates, and "cold" entries nobody has read lately;
- the proposal funnel: proposed, approved, rejected, blocked by hygiene or duplicates, and memories you dictated (saved directly, staged, undone);
- with `--cache`: the measured prompt-cache hit rate from your engine's local logs (Claude Code, Antigravity);
- with `--share`: an anonymized benchmark card (no IDs, paths, names or models) you can post if you want.

Options: `--days 1..90`, `--engine claude-code|antigravity|all`, `--log-dir <path>`, `--json`.

## Updating and cleaning up

**Update:**

- Global install: `npm install -g @fabersep/memory@latest`, then `faber-memory --version`.
- From source: `git pull && npm install && npm run build`.

Your repos and config keep working. Re-running `init` after an update is safe and idempotent.

**Clean up:**

| Goal | Command |
| :--- | :--- |
| Disconnect engines, keep everything else | `faber-memory init --undo` |
| Clear all pending proposals | `faber-memory reject --all` |
| Forget a root without deleting its files | `faber-memory config unset personal` (or `team`) |
| Full reset: undo wiring and delete `~/.config/faber-memory` (config, L0, proposals, metrics and the team clone) | `faber-memory reset` (add `--include-personal-repo` to also delete `~/.faber/memory`) |

**Global install or source checkout:**

```bash
npm install -g @fabersep/memory
faber-memory --help
```

```bash
git clone https://github.com/fabersep/memory.git
cd memory
npm install
npm test
npm link
```

## CLI command reference

`faber-memory` below is the global command (`npm install -g @fabersep/memory`).

| Command | Description |
| :--- | :--- |
| `setup [path]` | Create a personal memory Git repo only, without connecting engines (`init` does this for you). |
| `setup --team <url\|org/repo> [--path <dir>] [--submit-mode auto\|pr]` | Clone a shared team repo as a space named `team`, on everywhere. |
| `space [list]` | List spaces, their repos and where they are on; inside a project, also whether each is enabled there. |
| `space add [<name>] [--path <dir>] [--remote <url>] [--submit-mode auto\|pr] [--everywhere] [--read-only] [--yes]` | Add a named space (asks name, folder, remote, submit mode, "on everywhere?" and, inside a project, "turn it on here?" when interactive). |
| `space set <name> everywhere on\|off` / `space set <name> submit-mode auto\|pr` | Change where a space is on, or how its approvals are pushed. |
| `space enable\|disable <name>` | Turn a space on or off in the current project. |
| `space remove <name>` | Forget a named space (its files stay). |
| `move <space>:<id> --to <space>` / `move --cancel <space>:<id>` | Move an entry to another space, or cancel a pending move. |
| `config export [file]` / `config import <file> [--yes]` | Carry your spaces, remotes and per-project choices to another machine. |
| `setup [path] --remote <url>` / `init [folder] --remote <url>` | Create the personal repo and link it to a remote in one step. |
| `setup --read-only <url> [path]` | Clone a personal remote on a host that only reads (default `~/faber-memory`). |
| `remote add <url> [--allow-public]` / `remote remove` | Link the personal repo to a remote, or drop the link (files and history stay). |
| `push` | Push the personal repo's unpushed commits. |
| `config set-push-mode <ask\|auto\|never>` | What happens after an approve commits to a remote-backed personal repo. |
| `config set-direct-save <on\|off>` | Save memories you dictate directly (default `on`) or send them to review. |
| `config` | Print `~/.config/faber-memory/config.json`. |
| `config set-path <personal\|team> <new-path>` | Move a configured root, keeping its UUID. |
| `config set-submit-mode <auto\|pr>` | Change how approvals to the `team` space are pushed (same as `space set team submit-mode`). |
| `config unset <personal\|team>` | Forget a root without deleting files. |
| `init [folder] [--preview \| --undo] [--details] [--engine ...] [--project-hint]` | Create the personal memory folder if needed, then connect engines (with `.bak` backups), preview only (`--preview`, alias `--dry-run`), or undo; `--details` adds each file's Before/After. |
| `compile [--check] [--repo <dir>]` | Compile L0 `MEMORY.md`, or validate schema, budget and hygiene (`--check`, for CI). |
| `sync [--timeout <ms>]` | Fast-forward pull remote changes and recompile L0. |
| `status` | Show the compiled L0, configured roots, warnings and pending or stale proposals. |
| `doctor [--json] [--strict]` | Read-only health checklist with fix hints. |
| `audit [--json] [--stale-days <n>] [--strict]` | Read-only report of contradictions, duplicates, broken references, stale and due entries. |
| `stats [--days 1..90] [--json] [--cache] [--engine ...] [--log-dir <path>] [--share]` | Local usage, retrieval and prompt-cache metrics. |
| `review [--approve-all] [--yes]` | Review `pre-memory` proposals interactively; `--yes` skips the push question. |
| `approve <id...> [--mode auto\|pr] [--yes]` | Approve proposals by ID in one batch commit. |
| `reject <id>` / `reject --all [--yes]` | Reject one or all pending proposals. |
| `undo <entry-id> [--yes]` | Revert a memory saved directly on your word (one new commit, L0 recompiled). |
| `reset [--include-personal-repo] [--yes]` | Undo wiring and delete local state. |
| `import --from <type> <path> [--scope ...] [--split-headings] [--normalize-paths] [--approve]` | Import existing notes into `pre-memory`. |
| `serve` | Run the 3-tool stdio MCP server (your engine's MCP config calls this). |
| `--version` | Print the installed version. |

## MCP tools

The server exposes exactly three tools (a few hundred tokens of schema in total) and never sends tool-list change notifications.

| Tool | Purpose |
| :--- | :--- |
| `memory_search` | Field-weighted BM25 search over the spaces active in this project and the project's own entries (identifier, summary, tags and aliases weigh more than the body; plural and `-ed`/`-ing` forms match; filler words are ignored). Returns up to 8 compact summaries (`limit` 1-50 changes it) and `total_matches`; the best match carries its body when it is at most 250 estimated tokens, and so does the second when it scores within 90% of the first. An empty query lists up to 50 entries without bodies. `queries` (1-20 strings, each at most 200 characters) answers several topics in one call: each matching entry appears once in `entries` with its summary, the top match of each query (and a near-tie second) also with its body when it is at most 250 estimated tokens, and each query gets a group with its matches by `ref` in rank order (5 per query by default), its exact `total_matches`, and `has_more` / `next_offset` when more matches exist; `offset` reads the next page. In spaces with a tree, an entry listed in a category whose title or description matches the query ranks a little higher, never above a direct summary match. Reindexes when Git `HEAD` changes. |
| `memory_get` | Full L2 Markdown body, frontmatter and links for one or more IDs (`ids`, or a single `id`). An opened category ends with a note that rules not listed in the startup index are in no category and need a search. |
| `memory_propose` | Stage a `create`, `update` or `supersede` proposal in `pre-memory` for human approval. With `source: "user"` and `user_quote` (only when the user asked), a personal memory is saved directly instead; see [Memories you dictate](#memories-you-dictate). |

## Specs

This repository follows the [FaberSEP Spec](https://github.com/fabersep/spec) standard:

- [Master PRD](master-prd.md) and [Architecture](architecture.md)
- [01 Core memory](features/01-core-memory/prd.md) and its [acceptance criteria](features/01-core-memory/acceptance_criteria.md)
- [02 Metrics and stats](features/02-metrics-and-stats/prd.md) and its [acceptance criteria](features/02-metrics-and-stats/acceptance_criteria.md)
- [03 Personal remote](features/03-personal-remote/prd.md) and its [acceptance criteria](features/03-personal-remote/acceptance_criteria.md)
- [06 User-dictated memory](features/06-user-dictated-memory/prd.md) and its [acceptance criteria](features/06-user-dictated-memory/acceptance_criteria.md)
- [07 Instruction-file history](features/07-instruction-file-history/prd.md) and its [acceptance criteria](features/07-instruction-file-history/acceptance_criteria.md)
- [09 Search and lookup efficiency](features/09-search-and-lookup-efficiency/prd.md) and its [acceptance criteria](features/09-search-and-lookup-efficiency/acceptance_criteria.md)
- [10 Category tree index](features/10-category-tree-index/prd.md) and its [acceptance criteria](features/10-category-tree-index/acceptance_criteria.md)
- [11 Spaces](features/11-spaces/prd.md) and its [acceptance criteria](features/11-spaces/acceptance_criteria.md)
- [Category Tree Visual Explainer](category-tree-explainer.md)

## Category tree index

When a store's listed entries fit the flat budget (`tokenBudget`, default 1,500 estimated tokens), the startup index stays in **flat mode** with one line per listed entry. 

**Whole entries in a small store.** In flat mode, the budget the lines leave unused is filled with whole entries: walking spaces in section order and entries by identifier, each `line` or `always` entry whose whole text still fits is shown in full (heading, type and body, like an `l0: body` entry), and an entry that does not fit stays one line. A store of about 20 short rules then needs no tool calls at all; as it grows, entries turn back into lines step by step. `compile` prints how many entries were shown whole in the global index and in the current project's index. To keep one line per entry, set `"l0Expand": false` in `config.json`; any other non-boolean value is ignored (with a `doctor` warning). Stores past the flat budget are not affected.

When listed entries exceed the flat budget:

- **Without a tree:** `compile` still succeeds, prints pinned entries plus as many listed lines as fit in identifier order, writes the closing line (`Some entries are not listed here; use memory_search for anything not covered above.`), and warns with the omitted count. At 80% of the flat budget with no tree, `compile`, `doctor`, and `approve` warn and suggest `faber-memory tree build`.
- **With a committed `memory-tree.json`:** the space switches to **tree mode**. Pinned entries (`always` and `body`) stay in the flat budget; categories, always-open blocks, unplaced entries, and the guidance line use the separate tree slice (`treeBudget`, default 1,500, allowed 500–4,000). Agents open categories with `memory_get` using `cat:<space>:<slug>` identifiers, and `memory_search` also searches category titles and descriptions.

### Entry modes (`l0`)

| Mode | Behavior |
| --- | --- |
| `line` | Default. Printed in flat mode; reached through its category in tree mode. |
| `always` | Pinned one-line entry, always printed in both flat and tree mode (counts against flat budget). |
| `body` | Pinned full-body entry, always printed in both flat and tree mode (counts against flat budget). |
| `none` | Search-only; never printed and never placed in a tree. |

### Building, reviewing, editing, and repairing a tree

- `faber-memory tree build [<space>]` builds a new tree proposal in `pre-memory` using your configured model CLI (default order: Claude Code, Antigravity, Codex, or custom `treeClients`). Pass `--yes` to skip confirmation, `--force` to build when flat fits, `--allow-large` when input exceeds `treeInputCap` (default 100,000 tokens), and `--timeout <seconds>` to change the limit for each model call (default 120). Entries go to the model in batches of at most 150 (and at most 20,000 tokens); the planned call count is a baseline, since repair, retry, merge and split steps may add calls. When the model leaves a few entries out, one repair call places only those; if at most 10% of a batch is still left out, those entries go to an `uncategorized` category and the proposal carries a warning naming them (shown by `review` and on the Web UI Tree tab). A build never saves a proposal that misses an active listed entry.
- `faber-memory review` shows the readable tree diff (categories added/removed/changed, entries placed/moved, and before/after index preview). Approve with `faber-memory approve <id>` or discard with `faber-memory reject <id>`.
- `faber-memory tree update [<space>]` places unplaced entries, removes inactive ones, and refreshes stale descriptions. When auto-update is enabled (`faber-memory config set-tree-auto on|off [<space>]`), approving entries in the default space or an `auto` space updates the tree in the same commit/push.
- **Pull request mode (`pr`):** entry pull requests never carry tree changes, and auto-update is always off. Tree changes go through their own `faber-memory tree update` proposal on a separate `memory/tree-<id>` branch.
- **Manual editing & repair:** edit categories visually on the Tree tab of `faber-memory web` (saving creates a tree proposal), or edit `memory-tree.json` by hand and validate with `faber-memory tree check [file]`. Check health with `faber-memory tree status [<space>]` and `faber-memory doctor`.

### Privacy, limits, and size model

- **What is sent to the model:** only entry identifiers, types, and summary lines, plus existing category titles and descriptions. Entry bodies, file paths, configuration, and credentials are never sent; outgoing prompts pass the hygiene scan, and the CLI runs in an empty temporary directory with its tools limited: Claude Code without built-in tools or MCP servers, Antigravity in its sandbox, Codex in its read-only sandbox (it can still read files). A custom client without `disableToolsArgs` asks for confirmation first.
- **Limits:** `treeBudget` (500–4,000, default 1,500), `leafBudget` (500–3,000, default 1,500), `treeInputCap` (10,000–1,000,000, default 100,000), max 3 levels, max 3 leaves per entry (1 by default), branch view <= 500 tokens.
- **Size model:** up to ~100,000 tokens of entry lines (~2,200–4,000 entries) stays reachable in 2–3 tool calls (~3,000–3,500 tokens per lookup).
- **Inlined engines & Codex:** the default flat budget plus tree slice is about 12 KB inside the global instruction file of engines that inline the index. Codex reads its global `~/.codex/AGENTS.md` (the only Codex file the tool writes) whole; its 32 KiB `project_doc_max_bytes` cap applies only to project instruction files, which the tool never writes, so the inlined index is not cut.

## Recover global instruction files

Each MCP server start checks Claude Code’s `~/.claude/CLAUDE.md`, Antigravity’s
`~/.gemini/GEMINI.md` and Codex’s `~/.codex/AGENTS.md` under the user home (`FABER_USER_HOME` overrides it).
Changed bytes are saved locally in `state/history/<engine>/` under the memory
configuration directory. The personal memory Git repository does not receive them.
Snapshots also run around instruction-file writes by `init` and `init --undo`,
around the rewrite of the inlined index block after a recompile (a recompile is
not damage, though it does not hide damage that was already there),
before a restore, and when you accept the current file. Of two edits between
capture points, only the later one is kept. Files over 1 MiB are skipped. A Codex home moved with `CODEX_HOME` is not tracked.

| Command | Effect |
| --- | --- |
| `faber-memory history` | Show version counts and live damage for every tracked engine. |
| `faber-memory history claude-code` | List versions newest first. Add `--json` for scripts. |
| `faber-memory history claude-code --show 2` | Print version 2. Use `--diff 2` to compare it with the live file. |
| `faber-memory restore claude-code` | Preview the diff and confirm to recover the baseline. Add `--version 2` to select another saved version. |
| `faber-memory history claude-code --accept` | Make the current file or its deletion the new baseline. |
| `faber-memory history claude-code --clear` | Confirm deletion of this engine’s history. |

The last healthy version is the baseline. A missing file, a missing managed
block that was present in the baseline, or a file below half its baseline size
(for baselines of at least 200 bytes) triggers a session warning and a failing
`doctor` check. Repair, restore, or accept the change to clear it. After accepting
a deletion, select a numbered content version to restore. Restore preserves
the replaced bytes and follows the instruction file’s symlink. For unattended
restore or clear, pass `--yes`. Reset removes every engine’s local history.

Set `"history": {"keep": 10}` in `config.json` to change retention. Valid values
are integers from 1 to 100. The baseline is kept even when older than that window.

History writers take turns through a small lock directory next to the memory
configuration directory, for example `~/.config/faber-memory.instruction-history-locks`.
It sits outside that directory so `reset` can hold the lock while it deletes the
configuration directory, and it stays after `reset`. It holds only empty ticket
files. The parent directory must be writable: if the lock cannot be created,
session start still warns about damage but saves no version, and `restore`,
`--accept` and `--clear` fail until it can.
