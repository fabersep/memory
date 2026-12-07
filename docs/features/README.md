# Features

| # | Feature | PRD | Acceptance Criteria | Status |
| :--- | :--- | :--- | :--- | :--- |
| `01` | Core Memory (`@fabersep/memory` v0.1) | [prd.md](01-core-memory/prd.md) | [acceptance_criteria.md](01-core-memory/acceptance_criteria.md) | `Approved` |
| `02` | Metrics, Stats & Doctor (`@fabersep/memory` v0.2) | [prd.md](02-metrics-and-stats/prd.md) | [acceptance_criteria.md](02-metrics-and-stats/acceptance_criteria.md) | `Approved` |
| `03` | Personal Remote, Push After Approve, Unpushed Reminder (`@fabersep/memory` v0.3) | [prd.md](03-personal-remote/prd.md) | [acceptance_criteria.md](03-personal-remote/acceptance_criteria.md) | `Approved` |
| `04` | Local Web UI (`review --web` / `web`) (`@fabersep/memory` v0.4) | [prd.md](04-web-ui/prd.md) | [acceptance_criteria.md](04-web-ui/acceptance_criteria.md) | `Approved` |
| `05` | Benchmark v1: no memory vs built-in memory vs FaberSEP Memory (maintainer tool) | [prd.md](05-benchmark/prd.md) | [acceptance_criteria.md](05-benchmark/acceptance_criteria.md) | `Approved` |
| `06` | User-dictated memory: direct save on the user's word, always in L0 | [prd.md](06-user-dictated-memory/prd.md) | [acceptance_criteria.md](06-user-dictated-memory/acceptance_criteria.md) | `Approved` |
| `07` | Instruction-file history and recovery | [prd.md](07-instruction-file-history/prd.md) | [acceptance_criteria.md](07-instruction-file-history/acceptance_criteria.md) | `Approved` |
| `08` | Benchmark evidence: model-driven scale, cache, cost and portability (protocol v2 on 0.7.0) | [prd.md](08-benchmark-evidence/prd.md) | [acceptance_criteria.md](08-benchmark-evidence/acceptance_criteria.md) | `Approved` |
| `09` | Search and lookup efficiency: aliases, weighted ranking, bounded results, inline index for engines without file import | [prd.md](09-search-and-lookup-efficiency/prd.md) | [acceptance_criteria.md](09-search-and-lookup-efficiency/acceptance_criteria.md) | `Approved` |
| `10` | Category tree index: every listed entry reachable from the startup index at any store size, reusable summary tree library | [prd.md](10-category-tree-index/prd.md) | [acceptance_criteria.md](10-category-tree-index/acceptance_criteria.md) | `Approved` |
| `11` | Spaces: default space plus named spaces on everywhere or per project, write target, precedence, move, settings export/import | [prd.md](11-spaces/prd.md) | [acceptance_criteria.md](11-spaces/acceptance_criteria.md) | `Approved` |
| `12` | Single-turn retrieval & resilient tree build: multi-query search (up to 20 queries; short top-match bodies since feature 14, paged per query with explicit more-results signal), singular `memory_get` id, preserved BM25 stemming with category-context boost, item-bounded tree batching and omitted-item repair | [prd.md](12-single-turn-retrieval-and-resilient-tree/prd.md) | [acceptance_criteria.md](12-single-turn-retrieval-and-resilient-tree/acceptance_criteria.md) | `Approved` |
| `13` | Progressive full-body L0 expansion: small stores fill the unused index budget with whole entries in a deterministic order, with no cliff as the store grows | [prd.md](13-progressive-l0-expansion/prd.md) | [acceptance_criteria.md](13-progressive-l0-expansion/acceptance_criteria.md) | `Approved` |
| `14` | Fewer round-trips per task: Codex project-index hint only where needed, short bodies in multi-query search, smaller default page, category search note, request-level benchmark evidence on Codex and Antigravity | [prd.md](14-fewer-round-trips/prd.md) | [acceptance_criteria.md](14-fewer-round-trips/acceptance_criteria.md) | `Approved` |
