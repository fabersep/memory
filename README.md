<h1><img src="docs/assets/logo.svg" alt="" width="28" height="28" align="absmiddle"> FaberSEP Memory</h1>

[![npm](https://img.shields.io/npm/v/@fabersep/memory.svg)](https://www.npmjs.com/package/@fabersep/memory)
[![License: Apache-2.0](https://img.shields.io/badge/License-Apache--2.0-blue.svg)](LICENSE)

**Your AI coding tools shouldn't each have their own siloed memory — and your team shouldn't repeat the same rules in every chat. FaberSEP Memory gives every tool and every teammate one shared memory you can read, approve and keep in Git.**

<p align="center">
  <img src="docs/assets/solo-memory.svg" alt="In the morning using Claude Code, you say we use pnpm not npm and approve the proposed memory into your local Git folder ~/.faber/memory. In the afternoon you switch to Antigravity and in the evening to Codex on the same machine — both read use-pnpm automatically and run pnpm commands without being told again." width="920">
</p>

---

## The problem you already know

It's Monday. You tell your AI assistant: *"We use pnpm here, not npm."* It says "Got it!" and does a great job.

Later the same day you open a new chat — or switch from Claude Code to Antigravity, Codex or Cursor — and it runs `npm install`. Meanwhile, your teammate hits the exact same mistake in their editor because every assistant's built-in memory stays trapped inside one tool on one machine.

So teams copy rules into long instruction files that grow to 300 lines nobody maintains, or let tools "remember" things silently until a wrong rule sneaks in.

## What changes with FaberSEP Memory

The same Monday, with FaberSEP Memory:

1. **Your assistant notices a lesson** ("we use pnpm") and *proposes* saving it. Nothing is saved silently.
2. **You approve it with one click** in the local Web UI (`faber-memory web`) — or with one key press in the terminal (`faber-memory review`).
3. **Every tool on your machine knows it**: switch from Claude Code to Antigravity, Codex, Cursor or Claude Desktop — every assistant reads the same local Git-backed memory.

Your memory is a folder of short Markdown notes kept in Git so every change has history and can be undone. Nothing goes to a third-party cloud service, and you don't need an account, a database or an API key.

## Review and browse in the local Web UI

Run `faber-memory web` to open a clean, zero-dependency local UI in your browser (`127.0.0.1` only). Approve, edit, reject or batch-commit proposals in one click, search and edit active memories in **Browse**, and check setup health — all without touching raw files.

<p align="center">
  <img src="docs/assets/web-ui-review.png" alt="FaberSEP Memory local Web UI showing pending memory proposals with Approve, Edit, Reject, Skip and Commit Batch controls alongside Browse and Health tabs." width="920">
</p>

## Share one memory across your whole team

When you connect a private Git repository as a team memory, one approved rule syncs to every teammate — no matter which AI coding tool each person prefers.

<p align="center">
  <img src="docs/assets/team-memory.svg" alt="Maya tells Claude Code that the team uses pnpm. The assistant proposes a memory instead of saving silently. Maya approves it with one click in the local FaberSEP Memory Web UI, committing it to the shared team Git memory. Instantly, Maya in Cursor, Alex in Antigravity, and Sam in Codex all read use-pnpm and run pnpm install." width="920">
</p>

## Why teams use it

- **Works across all your AI tools.** Claude Code, Antigravity, Codex, Cursor, Claude Desktop — switch tools anytime on the same machine without re-explaining your setup.
- **One memory for your whole team.** Share rules through a private Git repository so one approval keeps every teammate's assistant in sync.
- **Simple local Web UI.** Review proposals, browse and search active memories, edit or delete entries, and check health in your browser with `faber-memory web`.
- **Nothing gets in without your OK.** Assistants can only propose. You approve what stays, and secrets or machine-specific paths are blocked automatically.
- **Fast and cheap.** Assistants load a tiny startup index and look up details only when needed, keeping chats fast and prompt caches warm.

---

## Get started (about 2 minutes)

You need **Node.js 20 or newer** and **Git**. To check, run `node -v` and `git --version` in a terminal.

**1. Install it once**

```bash
npm install -g @fabersep/memory
```

This gives you one short command, `faber-memory`, that you can run from any folder. Check it with `faber-memory --version`.

**2. Set it up**

```bash
faber-memory init
```

This creates your memory folder (`~/.faber/memory`, with its own Git history), finds the AI assistants on your computer and connects them. It keeps a backup of every file it touches, and you can undo it at any time with `faber-memory init --undo`.

Want your notes in another folder? Give its path:

```bash
faber-memory init ~/my-notes
```

**3. Check that everything is connected**

```bash
faber-memory doctor
```

You should see `PASS` lines. Each `WARN` or `FAIL` line comes with a one-line hint on how to fix it.

**4. Start a new chat in your assistant**

Tell it something about your project that it would otherwise get wrong, for example:

> *"In this project we run the tests with `make test`, never `npm test`. Please remember that."*

It should suggest saving this as a memory. (If it doesn't, ask it: *"Propose this as a memory."*)

**5. Approve what you want to keep**

```bash
faber-memory web
```

This opens a clean local Web UI in your browser (`127.0.0.1` only) where you can review, edit, approve, or reject proposals in one click — and browse or search your active memories. Prefer the terminal? Run `faber-memory review` instead (`a` to approve, `e` to edit, `r` to reject, `s` to skip, `q` to save and quit).

Now open a **new** chat (in the same tool or a different one) and ask: *"How do I run the tests here?"* Your assistant answers `make test`, without you telling it again.

> **Already have notes?** If you keep rules in an `AGENTS.md`, a `CLAUDE.md`, Cursor rules or a folder of Markdown files, you can bring them in. They go to the same review step first. See [Importing existing notes](docs/guide.md#importing-existing-notes).

---

## A normal day with it

- **While you work:** nothing to do. Every connected assistant reads the same compact memory index at startup and searches details as needed.
- **When it learns something:** it proposes a memory. The proposal waits in a "to review" box (`pre-memory`) and changes nothing yet.
- **When you have a minute:** run `faber-memory web` (or `faber-memory review` in the terminal). All your approvals are saved together in one Git commit.
- **Changed your mind?** Edit or delete any memory right from the Web UI's Browse tab — or edit the Markdown file in `~/.faber/memory` and run `faber-memory compile`. Git keeps the full history.

A memory file looks like this:

```markdown
---
id: use-pnpm
type: rule
summary: Use pnpm, not npm, in this team's projects.
---

Run `pnpm install` and `pnpm test`. Never commit a package-lock.json.
```

---

## Updating

```bash
npm install -g @fabersep/memory@latest
faber-memory --version
faber-memory doctor
```

Your memory repository (`~/.faber/memory`) and configuration stay untouched. If a release updates assistant wiring, re-running `faber-memory init` is safe and idempotent. Open a new chat so your AI tools pick up the updated MCP server.

---

## Common questions

**Doesn't my AI tool already have memory?**
Some do, but it stays inside that one tool, and the tool can write to it without asking you. FaberSEP Memory works across tools, and only you can approve what goes in. More in [Why FaberSEP Memory?](docs/why-faber-memory.md)

**Does it cost anything or send my data anywhere?**
No. It's free and open source (Apache-2.0), and it runs on your computer. Your notes go only where you push them yourself, for example to a private team repository.

**Can I use it on my phone?**
Not directly yet. If you control a computer or server from your phone (for example with Claude Remote Control), memory works in that session.

**How do I update or remove it?**
`npm install -g @fabersep/memory@latest` installs the newest version; `faber-memory --version` shows which one you have. `faber-memory init --undo` disconnects your assistants and leaves your notes in place. `npm uninstall -g @fabersep/memory` removes the command. See [Updating and cleaning up](docs/guide.md#updating-and-cleaning-up).

**Something went wrong.**
Run `faber-memory doctor` first. Then check [Troubleshooting](docs/troubleshooting.md) or [open an issue](https://github.com/fabersep/memory/issues).

---

## Going further

- **[User guide and reference](docs/guide.md):** how it works inside, team setup, importing, every command, the MCP tools and where files live.
- **[Why FaberSEP Memory?](docs/why-faber-memory.md):** comparisons with built-in memory and vector databases, and why the design keeps prompt caching cheap.
- **[Troubleshooting](docs/troubleshooting.md):** every warning, explained.
- **[Contributing](CONTRIBUTING.md)** and **[Changelog](CHANGELOG.md)**.

FaberSEP Memory is part of [FaberSEP](https://github.com/fabersep), open-source tools that help AI coding assistants work with more discipline.

## License

[Apache-2.0](LICENSE)
