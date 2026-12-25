---
id: project.faber-memory.architecture
type: architecture
status: verified
last_updated: 2026-12-04
---

# FaberSEP Memory (`@fabersep/memory`) — Architecture

## 1. Design Principles

- **Zero runtime dependencies & zero native addons:** Pure TypeScript/Node (>=20) using Node built-ins (`node:fs`, `node:path`, `node:child_process`, `node:crypto`, `node:readline`).
- **Committed `HEAD` tree as sole source of truth:** Both L0 compilation and BM25 indexing read from Git `HEAD` (`git ls-tree` / `git show`), never from uncommitted working-tree files.
- **UUID-keyed local state:** Config lives at `~/.config/faber-memory/config.json` (overridable via `FABER_MEMORY_HOME`). Generated `MEMORY.md`, per-root `pre-memory/` proposals, and lockfiles live under `<stateDir>/` keyed by root UUID, keeping all Git repositories clean and allowing root relocation without losing state.
- **Prefix-cache-first:** Compiled L0 contains only deterministic `team` + `personal` entries (no dates, no pending counts, no absolute paths). Updates are written atomically (`tmp` + `rename` under lock) and take effect on the next session only; MCP never emits list-change notifications mid-session.

## 2. Module Layout

```text
src/
  types.ts        # Shared data types (Config, RootConfig, MemoryEntry, Proposal, etc.)
  config.ts       # User config load/save, state directory layout, UUID management, lockfile
  git.ts          # Safe Git helpers (init, clone, HEAD reading, ls-tree, worktree, pull --ff-only)
  frontmatter.ts  # Deterministic YAML frontmatter parser & serializer
  hygiene.ts      # Secret pattern & machine-specific path scanner with redaction
  store.ts        # Reading entries from HEAD, uncommitted-edit detection, project root resolution
  compiler.ts     # Deterministic multi-space L0 compiler, N-space fair budget split, precedence & hygiene guards
  spaces.ts       # Space CRUD, validation, project identity normalization, legacy personal/team migration (feature 11)
  project-index.ts # Per-engine project index files (CLAUDE.local.md, .agents/rules), git exclude & worktree cleanup (feature 11)
  move.ts         # Cross-space entry move ledger, PR-mode reconciliation, conflict & lost-entry detection (feature 11)
  config-export.ts # Portable settings export/import with credential stripping & remote conflict checks (feature 11)
  bm25.ts         # Pure-JS in-memory BM25 search index & near-duplicate similarity check
  proposals.ts    # pre-memory CRUD, collision-free IDs, awaiting_commit / push_failed lifecycle, batch approve
  direct-save.ts  # User-dictated personal memory: direct commit + L0 recompile, rollback, log, undo (feature 06)
  sync.ts         # Non-blocking pull --ff-only with 5s timeout, dirty-clone refusal, recompile
  importer.ts     # Deterministic zero-LLM import (markdown-dir, claude-memory, agents-md, cursor-rules)
  engines.ts      # Engine specs (instruction file, MCP config, managed block markers) shared by init and history
  instruction-history.ts # Local instruction-file versions, baseline and damage rules, per-home history lock, restore promotion (feature 07)
  history-command.ts     # `history` and `restore` CLI commands with confirmation and post-confirmation rechecks (feature 07)
  init.ts         # Multi-engine delivery matrix, apply-by-default with --preview diff, managed blocks, .bak backup, --undo
  mcp.ts          # Stdio JSON-RPC 2.0 MCP server exposing exactly 3 tools (memory_search, memory_get, memory_propose)
  metrics.ts      # Privacy-first local append-only metrics.jsonl ledger, 90d/10MB pruning, non-blocking lock
  cache-logs.ts   # Opt-in read-only numeric prompt-cache log parser (Claude Code, Antigravity) & L0 correlation
  stats.ts        # Context efficiency, retrieval quality, entry temperature, funnel, and allowlist --share card
  doctor.ts       # Read-only 6-category health diagnostics (PASS/WARN/FAIL) with zero disk or Git index mutations
  web.ts          # Loopback-only local HTTP server (review --web / web), token/cookie auth, CSRF/CSP, idle shutdown
  web-assets.ts   # Self-contained HTML/CSS/JS assets for the local web UI (zero runtime deps, zero external CDNs)
  tree.ts         # Memory adapter for category trees (memory-tree.json from HEAD, tree proposals, status/build/update)
  model-settings.ts # Client, model and effort per job (tree, pending analysis), Settings page values, one-call test (feature 18)
  proposal-analysis.ts # Fixed checks and optional model labels for pending proposals, background job, saved result (feature 18)
  tree-command.ts # CLI subcommands for `tree`, `config set-tree-*`, and interactive `init` tree questions (feature 10)
  summary-tree/   # Reusable, memory-agnostic summary tree library (types, validation, fingerprints, deterministic rendering, CLI clients, build/update) — imports zero memory modules
  cli.ts          # CLI entrypoint (init, compile, sync, review, web, approve, reject, status, stats, doctor, import, history, restore, tree, serve, config, reset)
  index.ts        # Public library exports
```

### Module Boundary: `src/summary-tree/`

`src/summary-tree/` is a standalone, zero-dependency reusable library for hierarchical category trees over generic items (`id`, `summary`, `text`, `sortKey`). It has **zero imports** from any memory-specific module (`src/*.ts`) and knows nothing about memory entries, spaces, Git, or MCP. Memory integrates with it strictly through `src/tree.ts` (supplying the item line renderer, token estimator, and hygiene checker). Rendering, validation, and fingerprinting never call a model.

## 3. Data Flow

1. **Read / Search path:** MCP server checks `HEAD` SHA of each configured root on each tool call -> rebuilds in-memory BM25 index if any SHA changed -> returns L0/L1 summaries (`memory_search`) or L2 full content (`memory_get`).
2. **Write / Approval path:** Agent calls `memory_propose` -> hygiene scan + near-duplicate check -> writes proposal JSON/Markdown to `<stateDir>/pre-memory/<rootUuid>/<id>.json` -> human runs `faber-memory review` or `approve` -> hygiene re-scan -> applies per scope (solo commit / team throwaway worktree push or PR branch / project uncommitted `.faber/memory/` file) -> atomic L0 recompile.
3. **User-dictated path (feature 06):** Agent calls `memory_propose` with `source: "user"` + `user_quote` -> same validation, hygiene (quote included) and duplicate checks -> for personal scope (switch on, under the per-session cap): pull, write entry, one commit with the quote in its body, atomic L0 recompile (commit rolled back and proposal staged if L0 fails), push per `pushMode`, append `<stateDir>/direct-saves.jsonl`. Other scopes are staged with `source: "user"`. `faber-memory undo <id>` reverts the commit.
4. **Instruction-file history (feature 07):** MCP server start, `init` / `init --undo`, `restore` and `history --accept` take the history lock (`<home>.instruction-history-locks`, outside the reset tree) -> read `~/.claude/CLAUDE.md` and `~/.gemini/GEMINI.md` -> compare with the pinned baseline (managed block missing, size below half, deleted) -> store changed bytes in `<stateDir>/history/<engine>/` (newest `history.keep`, baseline pinned) -> while damaged, the `initialize` instructions and the first tool response carry the warning. Versions never enter a Git repository.
