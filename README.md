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
| **Team and client rules** | Not shareable | Separate spaces, on everywhere or only in the projects you choose |
| **Context loading** | Depends on the agent and its memory layout | A short index at the start of each chat; details only when needed |

If you use one tool on one machine and are happy with its memory, you don't need this.

## Your instruction files are backed up

Your global instruction files (`~/.claude/CLAUDE.md` for Claude Code, `~/.gemini/GEMINI.md` for Antigravity) hold rules you wrote yourself. If an agent overwrites, empties or deletes one without asking, you don't lose it: FaberSEP Memory keeps earlier versions on your machine and, at the next session, tells the agent to let you know.

```bash
faber-memory history                  # what changed, per tool
faber-memory restore claude-code      # review the difference, confirm to bring it back
```

The copies stay on your computer; they never go into your memory repository. Codex's `~/.codex/AGENTS.md` is not covered yet. Details: [Recover global instruction files](docs/guide.md#recover-global-instruction-files).

## How memory scales

The more rules you keep, the more it saves. At 300 rules, an agent started with about **90% fewer memory tokens** than loading one big rules file, and about **80% fewer** after looking one rule up. With 20 rules, one plain file was still cheaper. [Method and full results](docs/benchmark.md)

## Get started

You need Node.js 20+ and Git.

```bash
npm install -g @fabersep/memory
faber-memory init      # add --preview to see the changes first
faber-memory doctor    # every line should say PASS
```

`init` creates your memory (a private Git folder at `~/.faber/memory`) and connects Claude Code, Antigravity, Codex, Cursor and Claude Desktop. It backs up every file it touches, and `faber-memory init --undo` takes it all back out. There is no account and no background service.

Open a **new** chat and tell your agent something it would otherwise get wrong, for example *"In this project we run the tests with `make test`. Remember that."* Because you asked, it is saved at once, and the agent tells you how to undo it.

When the agent learns something on its own (say, from a failed build), it only *proposes* a memory. Approve those in the review page:

```bash
faber-memory web       # local review page (or: faber-memory review in the terminal)
```

Either way, every connected tool knows it from its next new chat.

<p align="center">
  <img src="docs/assets/web-ui-review.png" alt="FaberSEP Memory local Web UI showing pending memory proposals with Approve, Edit, Reject, Skip and Commit Batch controls alongside Browse and Health tabs." width="820">
</p>

Already have rules in `AGENTS.md`, `CLAUDE.md` or Cursor rules? [Import them](docs/guide.md#importing-existing-notes); they go through the same review.

## Everyday commands

| You want to | Run |
| :--- | :--- |
| Approve what agents proposed | `faber-memory web` or `faber-memory review` |
| Take back something saved on your word | `faber-memory undo <id>` |
| Get rules from your other machines | `faber-memory sync` |
| Check that everything is connected | `faber-memory doctor` |
| Bring back an instruction file an agent overwrote | `faber-memory restore <tool>` |

## Personal, team and client rules

Your own rules live in **Personal (default)** and go with you everywhere. Rules for a company, a team or a client go in a **space** of their own, which you turn on either everywhere or only in the projects where they apply:

```bash
faber-memory space add acme --remote git@github.com:acme/memory.git
faber-memory space enable acme     # inside a project: acme rules apply here only
```

A shared space can require a pull request for every change, so one approved rule reaches every teammate, whatever tool each person uses. See [Spaces](docs/guide.md#spaces).

## More than one machine

Your memory is a Git repository, so push it to a **private** remote and use it anywhere:

```bash
faber-memory remote add git@github.com:<you>/<private-repo>.git   # on your main machine
faber-memory setup --read-only <repo-url>                          # on a server that runs agents
faber-memory init                                                  # then connect that machine's agents
```

A server only reads; you approve on your main machine. To move your list of spaces to a new machine, use `faber-memory config export` and `config import`. See [Personal remote and a second machine](docs/guide.md#personal-remote-and-a-second-machine).

---

## Learn more

- **[How it works](docs/how-it-works.md):** step by step, from a proposal to every tool on every machine, and what is sent where.
- **[User guide and reference](docs/guide.md):** every command, the MCP tools, where files live, updating and removing.
- **[Why FaberSEP Memory?](docs/why-faber-memory.md):** comparisons with built-in memory, one big `AGENTS.md` and vector databases.
- **[Troubleshooting](docs/troubleshooting.md)**, **[Contributing](CONTRIBUTING.md)**, **[Changelog](CHANGELOG.md)**.

Free and open source, runs on your computer, no account or API key. Part of [FaberSEP](https://github.com/fabersep).

## License

[Apache-2.0](LICENSE)
