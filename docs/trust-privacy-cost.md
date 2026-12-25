# Trust, privacy and cost

Read this before you install FaberSEP Memory or connect it to your AI tools. It answers: who can read your memory, what changes on your machine, what it costs, what stays after removal, and what teammates get. It describes version 0.14.0.

**Short answer.** FaberSEP Memory has no account, no server and no telemetry. Your memory is a folder of Markdown files in Git on your computer. Your AI tool's provider sees the part of it that the tool loads into a chat, the same way it sees everything else in that chat. Your Git host sees only what you push to a remote you added. Setup changes global files in the AI tools you connect, for every project, and you can preview and undo it.

## Who can read your memory

| Where | Who can read it | When |
| :--- | :--- | :--- |
| Your computer (`~/.faber/memory`, `~/.config/faber-memory`) | You, and any program running as your user, including your AI tools | Always |
| Your AI tool's provider (Anthropic, Google, OpenAI, Cursor and so on) | What the tool sends them | The startup index at the start of each chat, plus whatever the agent fetches with `memory_search` and `memory_get` during it |
| The Git host of a remote you add | Everyone who has access to that repository | Once you push (`remote add`, `push`, approvals in `auto` mode, pull-request mode, and a rule you dictated when the push mode is `auto`) |
| The model behind `tree build` | Rule IDs, types and one-line summaries, plus existing category titles | Only when you build or update a category tree; see below |
| The model behind **Analyze** on the review page | The full text of pending proposals and of the active rules they are compared with, from every space or project that has a pending proposal, and from Personal (default) | Only when you press Analyze; see below |
| GitHub or GitLab (web service) | The repository name from the remote URL | One read-only request when you run `remote add`, to check that the repository is not public |

Notes:

- **Memory text is not secret from your AI provider.** Anything the agent reads from your memory goes to the provider your tool already uses. Do not put in a rule what you would not paste into that tool's chat.
- **The startup index** (`~/.config/faber-memory/state/MEMORY.md`) holds one line per rule, within a budget of about 1,500 tokens by default. While your memory is small, the compiler also spends unused budget on full rule bodies, so the start of every chat can carry whole rules, not only summaries; the index shrinks back to one line per rule as memory grows. Set `"l0Expand": false` in `config.json` to keep one line per rule. Claude Code imports it by path; Antigravity and Codex get a copy inside their global instruction file. Cursor and Claude Desktop get no index file and see memory only through the MCP tools.
- **Hygiene scan.** Before a proposal is saved, a scan refuses secrets and keys. It is a pattern scan and can miss values, so keep secrets out of your rules.
- **Tree building** is optional. `faber-memory tree build` (and, once a space has a valid tree, auto-update when you approve entries; on by default, off for pull-request spaces) starts your own AI tool's command line (default order: Claude Code, Antigravity, Codex) in an empty temporary folder, signed in with that tool's account. It sends rule IDs, types, summary lines and existing category titles and descriptions. Rule bodies, file paths, settings and credentials are not sent, and the outgoing prompt goes through the hygiene scan first. The tool's own limits differ: Claude Code runs without built-in tools or MCP servers, Antigravity runs in its sandbox, and Codex runs in its read-only sandbox, where it can still read files on your machine. Turn auto-update off with `faber-memory config set-tree-auto off [<space>]` (without a space name it changes only Personal (default)) or disable the model with `faber-memory config set-tree-model none`.
- **Analyze** on the review page is optional and starts only when you press it. The page first shows how much goes to which client and model. It uses the same command line tools as tree building, with the same limits on their tools, and leaves out rules and proposals that fail the hygiene scan. Unlike tree building it sends whole rule texts. The last result is kept in `~/.config/faber-memory/state/proposal-analysis.json` on your machine. **Test** on the Settings page sends one fixed sentence and no memory.
- **The review page** (`faber-memory web`) listens on `127.0.0.1` only, accepts only requests with the right Host header, and requires a random token that is printed in your terminal and exchanged for a session cookie. It stops after 15 idle minutes by default.
- **Your AI tool starts the installed `faber-memory` command**, so opening a chat downloads nothing from npm. Setups made with version 0.13.0 or older start it through `npx`, which may contact the npm registry; run `faber-memory init` once to replace that entry (`faber-memory doctor` tells you when it is still there).

## What a Git-backed remote stores

A remote receives the commits of the repository you pushed: one Markdown file per rule (its text, summary, tags and metadata), the category tree file if you built one, and the commit history. Commit messages from a rule you dictated contain your own words (`User asked: "…"`). Pending proposals (`pre-memory`) and the startup index live outside the repository and are never pushed.

- Whoever can read the remote can read all of it, including old versions of deleted rules, because Git keeps history.
- If the folder and the remote already hold different memories, `remote add` joins them on your machine only and sends nothing. Automatic pushes stay off until you run `faber-memory push` yourself, which sends the folder's whole history.
- `remote add` refuses a public GitHub or GitLab repository unless you pass `--allow-public`, because personal memory often names your machines and projects. The check is a best effort: a host it cannot ask counts as unknown.
- Use a **private** repository. Give a server that only reads a read-only deploy key.

## What the MCP server reads and writes

The server is a small process your AI tool starts for each chat (stdio). It exposes exactly three tools and stops with the chat. On start it:

- pulls your spaces from their remotes (a failed pull is only a warning);
- saves a version of `~/.claude/CLAUDE.md`, `~/.gemini/GEMINI.md` and `~/.codex/AGENTS.md` if they changed, so an overwritten instruction file can be restored (see below);
- writes the project index files for the current project, if a space is enabled only there.

During the chat:

| Tool | Reads | Writes |
| :--- | :--- | :--- |
| `memory_search` | The spaces active in this project and the project's own rules | A line in the local metrics ledger |
| `memory_get` | The full text of the rules you name | A line in the local metrics ledger |
| `memory_propose` | Existing rules (duplicate check) | A proposal file in `pre-memory`, waiting for your approval. When you explicitly asked the agent to remember something, one Git commit in your Personal (default) space instead, which the agent tells you how to undo; that save also recompiles the startup index (refreshing the copies inside the Antigravity and Codex instruction files), and with push mode `auto` the server pushes it to your remote. Every call also adds a line to the local metrics ledger |

The agent never edits active memory directly. Approved proposals land in one Git commit.

## Which files change on my computer?

| Step | What changes |
| :--- | :--- |
| `npm install -g @fabersep/memory` | The global npm package and the `faber-memory` command |
| `faber-memory init` | Creates `~/.faber/memory` (a Git repository) if you have none; writes the config and compiled index under `~/.config/faber-memory/`; for each connected tool adds a marked block to its global instruction file and registers the MCP server in its settings (table below); on a new Codex connection it also pre-approves the read-only tools `memory_search` and `memory_get` in `~/.codex/config.toml`, while `memory_propose` still asks; writes a one-time `.bak` copy of each file it touched |
| Using it | Proposals under `~/.config/faber-memory/state/pre-memory/`; a local metrics ledger (`state/metrics.jsonl`); saved versions of your instruction files (`state/history/`); commits in your spaces |
| A space enabled only in some projects | In each such project: `CLAUDE.local.md` (Claude Code) and `.agents/rules/faber-memory-spaces.md` (Antigravity), listed in the repository's `.git/info/exclude` so `git status` stays clean; a file you track in Git is never overwritten |
| `faber-memory space add`, `remote add`, `setup` | Another Git repository (default folder `~/.faber/spaces/<name>`, or the folder you give), and your Git remotes |

| Tool | Instruction file | MCP settings |
| :--- | :--- | :--- |
| Claude Code | `~/.claude/CLAUDE.md` | `~/.claude.json` |
| Antigravity | `~/.gemini/GEMINI.md` | `~/.gemini/config/mcp_config.json` |
| Codex | `~/.codex/AGENTS.md` | `~/.codex/config.toml` |
| Cursor | none | `~/.cursor/mcp.json` |
| Claude Desktop (only with `--engine claude-desktop`) | none | `claude_desktop_config.json` |

Before you connect:

- Run `faber-memory init --preview` to see what would change without writing anything, or `--details` for each touched file.
- The global instruction block applies to **every project** you open in those tools.
- Without `--engine`, `init` connects every tool it finds under `~/.claude`, `~/.gemini`, `~/.cursor` and `~/.codex`, or Claude Code if it finds none. Name one with `--engine claude-code` to connect just that tool.
- To try it without touching your real setup, use a throwaway home folder, in a separate terminal: `tmp="$(mktemp -d)" && export HOME="$tmp" FABER_USER_HOME="$tmp" FABER_MEMORY_HOME="$tmp/cfg"`.

Check the result with `faber-memory doctor`, then start a new chat in your tool.

## Your instruction files are watched

`init` writes into the same global files that hold your own rules, so FaberSEP Memory keeps a local history of `~/.claude/CLAUDE.md`, `~/.gemini/GEMINI.md` and `~/.codex/AGENTS.md` in `~/.config/faber-memory/state/history/` (the last 10 versions plus the last healthy one). These copies contain whatever is in those files. They stay on your machine and never go into a memory repository or remote.

## What does it cost?

FaberSEP Memory itself is free and open source and runs no paid service. Cost means the tokens your AI tool spends on it, billed (or counted against your plan) by your tool's provider.

- **At the start of every chat (measured, 0.14.0, empty memory).** The compiled index was about 62 estimated tokens, and the three MCP tool descriptions about 1,232 estimated tokens (`faber-memory stats` reports both; the estimate is UTF-8 byte length divided by four, so the real count depends on the model). The index grows with your rules up to its budget of about 1,500 tokens (the default `tokenBudget`); beyond that, a category tree or search keeps it there.
- **During a task.** Each `memory_search` or `memory_get` result adds its text to the chat. A search returns up to 8 summaries by default, and a rule body is included only when it is at most 250 estimated tokens.
- **As memory grows (measured).** In our [benchmark](benchmark.md), the cost per task stayed about the same from 100 to 1,000 rules. One big rules file cost 3.7 times as much at 300 rules, and Claude Code's own memory about 1.4 times as much from 100 rules up. That cost is a token measure, not a bill, from a single task, and results will differ with your rules and tools.
- **Tree building (not measured).** Each build makes several model calls through your own AI tool, in batches of at most 150 entries; `faber-memory tree build` shows the planned call count and asks for confirmation unless you pass `--yes`. The calls use that tool's account and allowance.
- **Analyze (one measurement).** One call per 40 pending proposals, and a second one when the answer is incomplete. The page shows the estimated size before you start; 31 proposals against 35 rules were about 21,600 estimated input tokens.
- **Git and the web page** otherwise cost nothing beyond your Git host's own plan.

Run `faber-memory stats` to see your own numbers. Its ledger is local and private.

## What remains after removal

| Command | What it removes | What stays |
| :--- | :--- | :--- |
| `faber-memory init --undo` | The instruction blocks, the registered MCP servers and the project index files FaberSEP Memory wrote | Your memory repositories, pending proposals, config, metrics, saved instruction-file versions and the `.bak` copies (not restored; check them before deleting) |
| `faber-memory reset` | The above, plus `~/.config/faber-memory` (config, compiled index, proposals, metrics, saved instruction-file versions and the team clone) | `~/.faber/memory` and other space folders, unless you add `--include-personal-repo` for the personal one; the `.bak` copies and an empty `~/.config/faber-memory.instruction-history-locks` folder also stay |
| `npm uninstall -g @fabersep/memory` | The global command | Everything above |

Also stays: commits you pushed to any remote (delete the repository on the host to remove them), and your AI provider's own chat history, which its account settings govern. Spaces you added in other folders are never deleted by FaberSEP Memory; remove the folders yourself. If you ever used `npx`, its cache stays in npm's cache folder.

## What do teammates get?

Only what you share on purpose, through a **space**: a Git repository the team can reach. Teammates who add it with `faber-memory space add` read the same rules in every tool they use. Nothing in your Personal (default) space, your pending proposals or your instruction-file history is shared.

- A space in `auto` mode commits and pushes straight to its remote (if branch protection refuses the push, it pushes a proposal branch and prints a link for you to open a pull request). In `pr` mode every change goes to a proposal branch so someone reviews it first. Use `pr` for a shared team space.
- Everyone with access to the space's repository can read every rule in it and its history, so keep secrets out and use a private repository.
- Teammates who do not use FaberSEP Memory can still read the rules as plain Markdown in the repository.
- A rule that applies only in some projects is enabled per project with `faber-memory space enable`. The project index files stay local and are not committed.

## Problems and security reports

Open a [public issue](https://github.com/fabersep/memory/issues) for ordinary bugs, with a small made-up example; [Contributing](../CONTRIBUTING.md#report-a-bug) has a short template. Report security problems and anything sensitive [privately](https://github.com/fabersep/memory/security/advisories/new), never in a public issue; see the [security policy](../SECURITY.md).

## More detail

- [How it works](how-it-works.md): from a proposal to every tool, and what is sent where.
- [User guide](guide.md): every command, where files live, updating and removing.
- [Benchmark](benchmark.md): how the cost numbers were measured.
