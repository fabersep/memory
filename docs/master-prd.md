---
id: project.faber-memory.master-prd
type: master-prd
status: approved
last_updated: 2026-12-24
---

# FaberSEP Memory (`@fabersep/memory`) — Master PRD

## 1. Product Vision

`@fabersep/memory` is Layer 0 of the FaberSEP engineering context stack (`@fabersep/memory` -> `@fabersep/spec` -> `@fabersep/atlas`). It gives solo developers and engineering teams a single, engine-agnostic, Git-backed Markdown memory layer that maximizes LLM prompt-cache reuse while keeping active memory strictly read-only for AI agents.

## 2. Personas

- **Solo Developer:** Uses multiple AI coding engines (Claude Code/Desktop, Antigravity, Cursor, Codex) across projects and wants one portable, Git-versioned personal memory without database overhead.
- **Engineering Team Member:** Shares team-wide architectural decisions and rules via a private Git repository, using PR review and CI checks (`compile --check`) as the governance gate.
- **AI Coding Agent:** Reads a stable L0 prefix at session start, retrieves deeper L1/L2 memory on demand via 3 minimal MCP tools, and proposes new or updated memories to `pre-memory` without mutating active state.

## 3. Core Capabilities (v0.1)

1. **Multi-scope Git-backed storage:** `personal` (auto-git solo folder), `team` (read-only serving clone of a shared private repo), and `project` (`.faber/memory/` in a project repo).
2. **Deterministic L0 compiler:** Compiles active spaces from committed `HEAD` trees into an uncommitted local-state `MEMORY.md` with strict ordering and no dates, paths, or counts. The startup index size is the flat budget (`tokenBudget`, default 1,500 estimated tokens) plus, in tree mode, the tree slice (`treeBudget`, default 1,500 estimated tokens).
3. **3-tool pure-JS BM25 MCP server:** `memory_search`, `memory_get`, `memory_propose` over stdio with zero native addons and automatic `HEAD`-change reindexing.
4. **Human-gated `pre-memory` workflow:** Proposals live in a UUID-keyed local state directory; humans `review` (with batching), `approve` (personal commit / team throwaway worktree direct push or PR fallback / project uncommitted file), or `reject`.
5. **Deterministic hygiene scan:** Blocks secrets and machine-specific absolute paths on `propose`, `approve`, and `compile --check` with redacted diagnostics.
6. **Multi-engine `init` & zero-LLM `import`:** Non-destructive user-level wiring that applies by default with `.bak` backup, `--preview` diff, and `--undo`; deterministic import from `markdown-dir`, `claude-memory`, `agents-md`, and `cursor-rules`.

## 4. Non-Goals (v0.1)

- No external databases, vector stores, graph DBs, or native addons (SQLite/FTS5 deferred).
- No engine-specific lifecycle auto-capture daemons or background sync timers.
- No hosted UI or custom RBAC (Git host PR + branch protection is the review gate).
- No LLM API key requirement for any CLI operation.

## 5. Feature Index

- [01-core-memory](features/01-core-memory/prd.md) — Core v0.1 specification (`FR-01`–`FR-09`, 56 BDD scenarios).
- [02-metrics-and-stats](features/02-metrics-and-stats/prd.md) — Local observability, prompt-cache measurement, anonymized benchmark card, and read-only `doctor` v0.2 specification (`FR-01`–`FR-06`, 36 BDD scenarios).
- [03-personal-remote](features/03-personal-remote/prd.md) — Personal Git remote linking, push-after-approve, unpushed reminders, and read-only host mode v0.3 (`FR-01`–`FR-05`, 33 BDD scenarios).
- [04-web-ui](features/04-web-ui/prd.md) — Optional loopback-only local web UI (`review --web` / `web`) for proposal review, active memory browsing/search, and health summary v0.4 (`FR-01`–`FR-07`, 20 BDD scenarios).
- [10-category-tree-index](features/10-category-tree-index/prd.md) — Category tree index keeping every listed entry reachable from the startup index at any store size, backed by a reusable summary tree library.
- [18-pending-review-analysis](features/18-pending-review-analysis/prd.md) — Marks and optional model labels for pending proposals in the web review view, and a Settings page for the model of each job.
- [11-spaces](features/11-spaces/prd.md) — Named spaces (default space plus named spaces enabled everywhere or per project), project indexes, move, and portable settings export/import.
