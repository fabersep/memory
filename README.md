<h1><img src="docs/assets/logo.svg" alt="" width="28" height="28" align="absmiddle"> FaberSEP Memory</h1>

[![npm](https://img.shields.io/npm/v/@fabersep/memory.svg)](https://www.npmjs.com/package/@fabersep/memory)
[![tests](https://github.com/fabersep/memory/actions/workflows/test.yml/badge.svg?branch=main)](https://github.com/fabersep/memory/actions/workflows/test.yml)
[![License: Apache-2.0](https://img.shields.io/badge/License-Apache--2.0-blue.svg)](LICENSE)

**One memory for every AI tool you use.** Claude Code, Antigravity, Codex and Cursor on your computer work from the same approved rules, on every machine you use. Working in a team? Share the same memory with everyone on it. Agents propose, you approve, Git keeps it.

<p align="center">
  <img src="docs/assets/one-memory-hero.svg" alt="One memory for every AI tool: FaberSEP Memory in the center, connected to Claude Code, Antigravity, Cursor, Codex, Claude Desktop, agents on a server, teammates and any MCP client." width="920">
</p>

---

## Why it exists

AI coding agents remember things now. Claude Code writes its own memory files, Antigravity keeps its own knowledge, Cursor has rules. But each one remembers **for itself, for one person, on one machine**.

So a rule you settle with one tool stays unknown to the others. The agents on your server drift away from the ones on your laptop. And your teammate's agent repeats the mistake yours has already learned not to make.

FaberSEP Memory gives all of them **one** memory. A rule approved once reaches every tool on every machine, and through a shared space every person on the team, whatever tool each of them uses. Nothing becomes a rule until someone approves it.

## How it differs from an agent's built-in memory

| | Built-in agent memory | FaberSEP Memory |
| :--- | :--- | :--- |
| **Who can read it** | The one tool that wrote it | Claude Code, Antigravity, Codex, Cursor, Claude Desktop |
| **Who shares it** | One person | You alone, or your whole team through a shared space, on everywhere or only in the projects you choose |
| **Where it lives** | One machine | A Git repo you can clone to any machine, a server included (read-only there) |
| **Who writes it** | The agent, silently | What you tell it to remember is saved at once; what the agent decides on its own waits for your approval |
| **History and undo** | Usually none | Every change is a Git commit |
| **Context loading** | Depends on the agent and its memory layout | A short index at the start of each chat; details only when needed |
| **Recover an overwritten instruction file** | Depends on the tool | Restore a saved local version with one command |

If you use one tool on one machine and are happy with its memory, you don't need this.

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

## One memory for the whole team

Your own rules live in **Personal (default)** and go with you everywhere. Rules for a team, a company or a client go in a **space** of their own: a Git repository the whole team shares. Each space is on either everywhere or only in the projects where it applies.

```bash
faber-memory space add             # asks for a name, a folder and the team's Git remote, with defaults
faber-memory space enable acme     # inside a project: acme rules apply here only
```

You can do the same in the **Spaces** tab of `faber-memory web`. A shared space can require a pull request for every change, so one approved rule reaches every teammate, whatever tool each person uses. See [Spaces](docs/guide.md#spaces).

## Everyday commands

| You want to | Run |
| :--- | :--- |
| Approve what agents proposed | `faber-memory web` or `faber-memory review` |
| Take back something saved on your word | `faber-memory undo <id>` |
| Get rules from your other machines | `faber-memory sync` |
| Check that everything is connected | `faber-memory doctor` |
| Bring back an instruction file an agent overwrote | `faber-memory restore <tool>` |

## More than one machine

Your memory is a Git repository, so push it to a **private** remote and use it anywhere:

```bash
faber-memory remote add git@github.com:<you>/<private-repo>.git   # on your main machine
faber-memory setup --read-only <repo-url>                          # on a server that runs agents
faber-memory init                                                  # then connect that machine's agents
```

A server only reads; you approve on your main machine. To move your list of spaces to a new machine, use `faber-memory config export` and `config import`. See [Personal remote and a second machine](docs/guide.md#personal-remote-and-a-second-machine).

## Also included

- **Your instruction files are backed up.** If an agent overwrites or empties `~/.claude/CLAUDE.md` or `~/.gemini/GEMINI.md`, FaberSEP Memory keeps the earlier versions on your machine, tells you at the next session, and `faber-memory restore claude-code` brings the file back. [Recover global instruction files](docs/guide.md#recover-global-instruction-files)
- **It scales with you.** A short index helps an agent find the right rules as your memory grows. The benchmark results below show where that helps, and where a plain file is still cheaper.

## What the benchmarks show

At 1,000 rules, a full Markdown rules file hits Codex's instruction document cap. In the 0.10.1 targeted run, flat FaberSEP Memory answered both test questions in 40,141 input tokens, and the product tree builder covered all 995 listed entries (the other five are search-only) with zero warnings in 8 calls. In the 0.11.0 rerun, both 100- and 300-rule product trees passed with full listed-entry coverage and zero warnings: 95/95 in 1 call and 12,736 input tokens at 100 rules, and 295/295 in 6 calls and 77,771 tokens at 300 rules. The flat and tree setups answered both test questions at both sizes with matching reachability.

At 300 rules, flat FaberSEP Memory passed both test questions in the 0.11.0 rerun, with a median of 39,690.5 input tokens across two attempts. Tree mode also passed both questions, using 80,133 input tokens for the task after a separate product-tree build that used 77,771 input tokens across 6 calls. In the 0.10.0 and 0.9.1 full runs, space rules had zero leaks across the index, search, fetch and global views, and a staged rule stayed pending without becoming active, compiled or applied.

There are limits. At 20 rules, B2 used fewer input tokens in this run: 24,395 versus FaberSEP Memory's median of 31,447 across two attempts. After cache weighting, the Memory index was 0.93x B2 with a 0.1 cache-read weight and 0.98x with a 0.2 weight. The 1-request target was missed on both attempts, so the request budget status is failed. The 0.11.0 run did not include the 1,000-rule cells; in 0.10.1, the tree setup missed the search-only billing rule (1/2) after choosing a similarly named billing rule without searching. Results use Codex gpt-6-luna at low effort; this rerun used two attempts for the 20- and 300-rule C cells. [Method and full results](docs/benchmark.md)

---

## Learn more

- **[How it works](docs/how-it-works.md):** step by step, from a proposal to every tool on every machine, and what is sent where.
- **[User guide and reference](docs/guide.md):** every command, the MCP tools, where files live, updating and removing.
- **[Why FaberSEP Memory?](docs/why-faber-memory.md):** comparisons with built-in memory, one big `AGENTS.md` and vector databases.
- **[Troubleshooting](docs/troubleshooting.md)**, **[Contributing](CONTRIBUTING.md)**, **[Changelog](CHANGELOG.md)**.

Free and open source, runs on your computer, no account or API key. Part of [FaberSEP](https://github.com/fabersep).

## License

[Apache-2.0](LICENSE)
