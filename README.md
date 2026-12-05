<h1><img src="docs/assets/logo.svg" alt="" width="28" height="28" align="absmiddle"> FaberSEP Memory</h1>

[![npm](https://img.shields.io/npm/v/@fabersep/memory.svg)](https://www.npmjs.com/package/@fabersep/memory)
[![tests](https://github.com/fabersep/memory/actions/workflows/test.yml/badge.svg?branch=main)](https://github.com/fabersep/memory/actions/workflows/test.yml)
[![License: Apache-2.0](https://img.shields.io/badge/License-Apache--2.0-blue.svg)](LICENSE)

**One memory for every AI coding agent you use, on every machine you use it. Agents propose, you approve, Git keeps it.**

<p align="center">
  <img src="docs/assets/one-memory-hero.svg" alt="One memory for every AI tool: FaberSEP Memory in the center, connected to Claude Code, Antigravity, Cursor, Codex, Claude Desktop, agents on a server, teammates and any MCP client." width="920">
</p>

---

## Why it exists

AI coding agents remember things now. Claude Code writes its own memory files, Antigravity keeps its own knowledge, Cursor has rules. But each one remembers **for itself, on one machine**.

FaberSEP Memory started from a common setup: several AI tools on a workstation, plus agents running unattended on a server. Without a shared layer, a rule settled with one tool stays unknown to the others, and every machine drifts on its own. FaberSEP Memory gives all of them **one** memory: a rule approved once is known to every tool on every machine, and nothing becomes a rule without the owner's approval.

## How it differs from an agent's built-in memory

| | Built-in agent memory | FaberSEP Memory |
| :--- | :--- | :--- |
| **Who can read it** | The one tool that wrote it | Claude Code, Antigravity, Codex, Cursor, Claude Desktop |
| **Where it lives** | One machine | A Git repo you can clone to any machine, a server included (read-only there) |
| **Who writes it** | The agent, silently | What you tell it to remember is saved at once; what the agent decides on its own waits for your approval |
| **History and undo** | Usually none | Every change is a Git commit |
| **Recover an overwritten instruction file** | Depends on the tool | Restore a saved local version with one command |
| **Team use** | Not shareable | Optional private team repo |
| **Context loading** | Depends on the agent and its memory layout | A startup index capped at ~1,500 tokens by default, with details fetched on demand |

If you use one tool on one machine and are happy with its memory, you don't need this.

Suppose an agent overwrites your global Claude instructions. At the next session, FaberSEP Memory tells the agent to let you know. It kept the earlier file on your machine. Run `faber-memory restore claude-code`, review the changes, and confirm to bring it back.

## How memory scales

A local test compared loading every rule from one Markdown file with loading FaberSEP's startup index and tools. Counts are estimated memory tokens.

| Stored rules | Full Markdown | FaberSEP at startup | FaberSEP with one lookup |
| ---: | ---: | ---: | ---: |
| 20 | 1,376 | 977 | 2,261 |
| 100 | 6,926 | 2,156 | 3,666 |
| 300 | 20,876 | 2,156 | 4,233 |

At 300 rules, FaberSEP used about **90% less at startup** and **80% less with one lookup**. At 20 rules, loading the full file used fewer tokens than starting FaberSEP and doing one lookup. Direct keyword queries found the right rule first in all five cases at every size. At 300 rules, none of the five paraphrases found it in the top five. [Method and benchmark results](docs/benchmark.md)

## What `init` changes, and how your agent finds it

For a step-by-step walkthrough of how global and per-project rules load in each session, see [How it works](docs/how-it-works.md).

There is **no background service and no account**. `faber-memory` is a CLI plus a small MCP server that your AI tool starts by itself (stdio) when a chat opens.

`faber-memory init` does three things:

1. **Creates your memory folder** at `~/.faber/memory`: plain Markdown notes in a Git repo.
2. **Adds one marked block** to each tool's global instruction file. For Claude Code, in `~/.claude/CLAUDE.md`:

   ```markdown
   <!-- faber-memory:start -->
   @/Users/you/.config/faber-memory/state/MEMORY.md
   Use the faber-memory MCP tools: memory_search and memory_get for the details behind these lines; when you learn a durable rule, decision, lesson or preference, call memory_propose (the user approves it later; never edit memory files directly). When the user explicitly asks you to remember something, call memory_propose with source "user" and their exact words in user_quote; it is saved at once.
   <!-- faber-memory:end -->
   ```

   `MEMORY.md` is a short index compiled from your notes, so the agent knows what exists from the first message.
3. **Registers the MCP server** `faber-memory` in each tool's MCP config. It gives the agent three tools: `memory_search`, `memory_get` and `memory_propose`. Agents can only propose; they never write active memory.

| Tool | Instruction file | MCP config |
| :--- | :--- | :--- |
| Claude Code | `~/.claude/CLAUDE.md` | `~/.claude.json` |
| Antigravity | `~/.gemini/GEMINI.md` | `~/.gemini/config/mcp_config.json` |
| Cursor | none | `~/.cursor/mcp.json` |
| Claude Desktop | none | `claude_desktop_config.json` (`--engine claude-desktop`) |
| Codex (CLI and app) | `~/.codex/AGENTS.md` | `~/.codex/config.toml` |

Every touched file gets a `.bak` backup. `init` prints one line per tool; `init --details` shows each file change, `init --preview` shows what would change first, and `init --undo` removes the block and the MCP entry and leaves your notes alone. Details: [Connecting engines](docs/guide.md#connecting-engines-init).

## Get started

You need Node.js 20+ and Git.

```bash
npm install -g @fabersep/memory
faber-memory init      # add --preview to see the changes first
faber-memory doctor    # every line should say PASS
```

Open a **new** chat and tell your agent something it would otherwise get wrong, for example *"In this project we run the tests with `make test`. Remember that."* Because you asked, it is saved at once, and the agent tells you how to undo it (`faber-memory undo <id>`).

When the agent learns something on its own (say, from a failed build), it only *proposes* a memory. Approve those in the review page:

```bash
faber-memory web       # local review UI on 127.0.0.1 (or: faber-memory review)
```

Either way, any connected tool knows it from its next new chat.

<p align="center">
  <img src="docs/assets/web-ui-review.png" alt="FaberSEP Memory local Web UI showing pending memory proposals with Approve, Edit, Reject, Skip and Commit Batch controls alongside Browse and Health tabs." width="820">
</p>

Already have rules in `AGENTS.md`, `CLAUDE.md` or Cursor rules? [Import them](docs/guide.md#importing-existing-notes); they go through the same review.

## More than one machine

Your memory is a Git repo, so push it to a **private** remote and clone it elsewhere:

```bash
faber-memory remote add git@github.com:<you>/<private-repo>.git   # on your main machine
faber-memory setup --read-only <repo-url>                          # on a server that runs agents
faber-memory init                                                  # then connect that server's agents
```

A read-only host pulls on start and serves the same memory to its agents; proposals and approvals stay on your main machine. See [Personal remote and a second machine](docs/guide.md#personal-remote-and-a-second-machine).

## Teams

Connect a private team repo and one approved rule reaches every teammate, whatever tool each person uses. See [Team mode](docs/guide.md#team-mode-shared-private-repo).

---

## Learn more

- **[User guide and reference](docs/guide.md):** how it works inside, every command, the MCP tools, where files live, updating and removing.
- **[Why FaberSEP Memory?](docs/why-faber-memory.md):** comparisons with built-in memory, one big `AGENTS.md` and vector databases.
- **[Troubleshooting](docs/troubleshooting.md)**, **[Contributing](CONTRIBUTING.md)**, **[Changelog](CHANGELOG.md)**.

Free and open source, runs on your computer, no account or API key. Part of [FaberSEP](https://github.com/fabersep).

## License

[Apache-2.0](LICENSE)
