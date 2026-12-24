# How FaberSEP Memory Works

This page follows one rule from the moment an agent learns it to the moment every tool on every machine knows it. It is for readers who want the mechanics; to install and use FaberSEP Memory, the [README](../README.md) is enough. Every command and option is in the [User guide and reference](guide.md).

```mermaid
flowchart LR
    A["Agent learns a rule<br/>(or you dictate one)"] -->|memory_propose| P["pre-memory<br/>(waiting proposals)"]
    P -->|"review / approve"| S["Space<br/>(Git repository)"]
    A -.->|"you asked: saved at once"| S
    S -->|compile| I["Startup index<br/>(MEMORY.md, small)"]
    I -->|"read at session start"| T["Every connected tool"]
    S -->|"memory_search / memory_get"| T
    S <-->|"git push / pull"| R["Your private remote<br/>(other machines, team)"]
```

## 1. An agent proposes a rule

Agents never write active memory. When an agent learns something worth keeping (a decision, a lesson, a preference), it calls the MCP tool `memory_propose`. The proposal is a small Markdown file in `pre-memory`, a staging folder outside your memory repository, and it waits there for you.

There is one exception: when **you** explicitly tell the agent to remember something, it calls `memory_propose` with `source: "user"` and your exact words. Because you asked, it is saved at once in your default space: one Git commit with your words in the commit message, and the agent tells you how to undo it (`faber-memory undo <id>`).

## 2. You review and approve

`faber-memory review` (in the terminal) or `faber-memory web` (a local page on `127.0.0.1`) lists the waiting proposals grouped by space. For each one you approve, edit, reject or move it to another space. Approved proposals land in one Git commit.

Each space has a **submit mode**:

- **`auto`** commits and pushes straight to the space's remote. If branch protection refuses the push, it opens a pull request instead.
- **`pr`** always pushes a proposal branch, so someone reviews it before it goes live. Use this for a shared team space.

## 3. Rules are stored in spaces (plain Git)

A **space** is a Git repository of small Markdown files, one rule per file. Git is the single source of truth: only committed files count, every change has a history, and any change can be undone.

- **Personal (default)** is created by `faber-memory init` at `~/.faber/memory`. It goes with you everywhere and cannot be turned off.
- **Named spaces** (`faber-memory space add acme`) hold rules for a team, a company or a client. A named space is either **on everywhere** or **enabled only in the projects you choose** (`faber-memory space enable acme`, run inside the project).
- **Project rules** can live in the project itself, in `<repo>/.faber/memory/`. They are searchable in that project only.

In one sentence: Personal (default) goes with you everywhere, a space opens only in the projects you enable it in, project rules live in that repository.

When rules disagree, the more specific one wins: project rules, then enabled and everywhere spaces, then Personal (default). If two named spaces disagree, the agent asks you.

## 4. The global startup index is compiled

After each approval (and on `faber-memory compile` or `sync`), FaberSEP Memory compiles a short **startup index**, `~/.config/faber-memory/state/MEMORY.md`. It lists what exists in Personal (default) and every space that is on everywhere, one line per rule, within a budget of about 1,500 tokens by default.

Each one-line entry is only the summary of a fuller entry. When the index lists any, it opens with one fixed note that says so and tells the agent to fetch the full text of the entries that govern its task, together in one `memory_get` call, before acting. Large bodies stay out of the index; only the ones a task needs are read.

The index is deterministic: the same rules always produce the same bytes. It contains no timestamps, counters or machine paths. That keeps the start of every chat identical, so your AI provider's prompt cache keeps working, and it is the same in every project.

When the rules no longer fit the budget, a space can switch from **flat mode** to **tree mode**:

- **Flat mode** (the default): one line per rule. When there are too many, the index lists as many as fit and says that the rest are reachable through search. From 80% of the budget, `compile`, `doctor` and `approve` suggest building a tree.
- **Tree mode**: `faber-memory tree build` asks your own AI tool to group the rules into categories, and you review that tree like any other proposal. The index then shows the categories instead of every rule; the agent opens a category with `memory_get` when it needs it. Rules you pin (`l0: always` or `body`) are always printed in both modes. A visual walkthrough: [Category tree explainer](category-tree-explainer.md).

## 5. Every tool reads the index at session start

`faber-memory init` connects each AI tool once. It adds one marked block to the tool's global instruction file and registers the MCP server `faber-memory` in the tool's MCP settings. Every touched file gets a `.bak` backup, and `init --undo` removes both again.

For Claude Code, the block in `~/.claude/CLAUDE.md` looks like this:

```markdown
<!-- faber-memory:start -->
@/Users/you/.config/faber-memory/state/MEMORY.md
Use the faber-memory MCP tools: memory_get for the full text of entries the startup index lists as one line, memory_search for topics it does not list; when you learn a durable rule, decision, lesson or preference, call memory_propose (the user approves it later; never edit memory files directly). When the user explicitly asks you to remember something, call memory_propose with source "user" and their exact words in user_quote; it is saved at once.
<!-- faber-memory:end -->
```

| Tool | Instruction file | How the index arrives | MCP settings |
| :--- | :--- | :--- | :--- |
| Claude Code | `~/.claude/CLAUDE.md` | Imported by path (`@…/MEMORY.md`) | `~/.claude.json` |
| Antigravity | `~/.gemini/GEMINI.md` | Copied into the block | `~/.gemini/config/mcp_config.json` |
| Codex (CLI and app) | `~/.codex/AGENTS.md` | Copied into the block | `~/.codex/config.toml` |
| Cursor | none | Through the MCP tools only | `~/.cursor/mcp.json` |
| Claude Desktop | none | Through the MCP tools only | `claude_desktop_config.json` (`--engine claude-desktop`) |

The MCP server also sends a short fixed layer note in its start-up instructions, so tools without an instruction file get the same guidance when they show it to the model.

There is no background service. The MCP server is a small process that each tool starts by itself (stdio) when a chat opens, and it stops with the chat.

## 6. Project index per engine

A space that is enabled only in some projects must not appear in the global index, so each such project gets its own small **project index**, delivered the way each tool reads per-project files:

- **Claude Code:** a marked block in `<project>/CLAUDE.local.md`.
- **Antigravity:** `<project>/.agents/rules/faber-memory-spaces.md`, loaded as an always-on rule.
- **Codex and other tools:** the global block names the project folders that have enabled spaces and tells the agent to call `memory_get` with `index:project` once at the start of a session in one of them. With no such folder the block has no such instruction, so other sessions spend no extra call.

The files are listed in the repository's `.git/info/exclude`, so `git status` stays clean, and a file you track in Git is never overwritten. A project is identified by its Git remote (HTTPS and SSH clones of the same repository count as one project), or by its folder when it has no remote. In a fresh clone the MCP server writes the files on its first start.

## 7. The agent searches and fetches details

The index holds one line per rule. For the rest the agent uses two tools:

- **`memory_search`** finds rules by keywords with a built-in BM25 index and returns short summaries. It searches the project's own rules and every space active in this project; rules from other spaces are never returned. BM25 matches words, not meanings: a search for "package manager" will not find a rule that only says "pnpm". Rules can carry aliases for such cases.
- **`memory_get`** returns the full text of one rule, a category in tree mode, or the project index.

The server finds the current project from the folders the tool reports for the chat (MCP roots), and otherwise from the folder the tool starts it in. When the chat spans two different repositories, no project is chosen: only Personal (default) and the spaces that are on everywhere apply.

## 8. Sync across tools and machines

All connected tools on one machine read the same files, so a rule approved once is known to all of them from their next new chat.

Across machines, Git does the work:

- `faber-memory remote add <url>` links Personal (default) to a **private** remote. It refuses a public GitHub or GitLab repository unless you pass `--allow-public`.
- `faber-memory sync` pulls every space, recompiles the index and refreshes every project index. The MCP server also pulls when it starts.
- A server that runs agents uses `faber-memory setup --read-only <url>`: it pulls and reads, but proposals and approvals are refused there.
- `faber-memory config export` and `config import` move your list of spaces, their remotes and your per-project choices to another machine, without local paths or credentials.

## 9. Your instruction files are watched and backed up

`init` writes into the same global instruction files that hold your own hand-written rules, and agents can edit those files too. So FaberSEP Memory keeps a local history of them:

1. **When versions are saved.** Each time the MCP server starts (every new chat), it checks `~/.claude/CLAUDE.md`, `~/.gemini/GEMINI.md` and `~/.codex/AGENTS.md`. If the bytes changed since the last saved version, it saves the new version. It also saves one before and after `init`, `init --undo`, every restore and every rewrite of the index inside the file (a recompile is never reported as damage). A Codex home moved with `CODEX_HOME` is not tracked.
2. **Where they go.** Into `~/.config/faber-memory/state/history/<tool>/` on your machine, never into a memory repository or a remote. The last 10 versions are kept, plus the last healthy one (the baseline).
3. **How damage is noticed.** A missing file, a missing FaberSEP block that the baseline had, or a file that shrank below half its baseline size counts as damage. The session then tells the agent to warn you, and `faber-memory doctor` fails until you act.
4. **How you recover.** `faber-memory restore <tool>` shows the difference and brings the baseline back after you confirm; `--version <n>` picks another saved version. If the change was yours, `faber-memory history <tool> --accept` makes the current file the new baseline.

Two edits between two checks keep only the later one, and files over 1 MiB are skipped. All options: [Recover global instruction files](guide.md#recover-global-instruction-files).

## 10. What is sent where

- **Your memory stays on your machine and your Git remotes.** FaberSEP Memory has no account, no server and no telemetry.
- **Your AI tool's provider** sees what the tool sends anyway: the startup index at session start, plus whatever the agent fetches with `memory_search` and `memory_get` during the chat.
- **Your Git host** receives what you push: your spaces' commits.
- **GitHub or GitLab** gets one read-only request when you add a remote, to check that the repository is not public.
- **Tree building** (`faber-memory tree build`) sends rule IDs, types and summary lines, plus existing category titles, to the AI tool you configured. Rule bodies, file paths, settings and credentials are never sent.
- **Before anything is saved**, a hygiene scan refuses secrets and keys in proposals.
