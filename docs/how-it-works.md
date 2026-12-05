# How FaberSEP Memory Works

This page walks step by step through how an AI coding session receives its rules, searches and fetches details, and approves and syncs updates across spaces.

## 1. Global startup index

Every machine has one **default space** (`personal`, shown as **Personal (default)**) plus any number of named spaces (`acme`, `client-b`, `team`).

When `faber-memory compile` runs, it builds the **global startup index** (`~/.config/faber-memory/state/MEMORY.md`) from:
1. Every named space marked **everywhere**, sorted alphabetically by name.
2. **Personal (default)** last.

The global startup index is identical in every project so your LLM provider's prompt cache stays warm across projects. It states the precedence rule once:

> Precedence: project rules > enabled/everywhere spaces > Personal (default). If two non-default spaces disagree, ask the user.

- **Claude Code** imports `MEMORY.md` directly via `@path` in `~/.claude/CLAUDE.md`.
- **Antigravity** and **Codex** inline the compiled global index directly inside their managed block (`~/.gemini/GEMINI.md`, `~/.codex/AGENTS.md`).

## 2. Project index per engine

Spaces that are **not** marked everywhere are enabled only in the projects you choose (`faber-memory space enable <name>`). Each project is identified by its normalized Git remote URL (so HTTPS and SSH clones share the same enables) or by its absolute path if it has no remote.

When a project has at least one enabled space, FaberSEP Memory compiles a **project index** containing only that project's enabled spaces and delivers it per engine:

- **Claude Code:** writes a managed block in `<project>/CLAUDE.local.md` and adds it to `.git/info/exclude` so `git status` stays clean.
- **Antigravity:** writes `<project>/.agents/rules/faber-memory-spaces.md` (`trigger: always_on`) and adds it to `.git/info/exclude`.
- **Codex (and other engines without an additive project file):** the global block instructs the agent to call `memory_get` with `ids: ["index:project"]` once at session start inside a Git repository.

Tracked files (for example a committed `CLAUDE.local.md`) are never overwritten. When the MCP server starts in a fresh clone of a project with enabled spaces, it writes the local files automatically for the next session and cleans up stale blocks if a folder's remote changed.

## 3. Search and fetch (`memory_search` and `memory_get`)

At runtime, the stdio MCP server (`faber-memory serve`) detects the current project from MCP roots (or its working directory) and builds an in-memory BM25 index over:
- The project scope (`.faber/memory/` if present)
- All spaces active in this project (default + everywhere + enabled)

Entries from inactive spaces are never returned. Each result names its `space`. `memory_get` accepts `<space>:<id>`, bare `<id>` (returning all matching active spaces, labelled), or `index:project`.

## 4. Propose, approve, and sync

- **Propose:** `memory_propose` targets the default space unless the agent passes an active `space` or `scope: "project"`. Only user-dictated memories (`source: "user"`) targeting the default space are saved directly; all other proposals wait in `pre-memory`.
- **Approve:** `faber-memory review` and `faber-memory approve` group proposals by space, show the target space and remote, let you retarget before approving, and write according to the space's submit mode (`auto` commits and pushes directly, falling back to a PR branch only on branch protection; `pr` always pushes a proposal branch).
- **Sync:** `faber-memory sync` pulls every configured space, reconciles any pending moves (`faber-memory move`), recompiles the global index, and refreshes every remembered project folder's index files.
