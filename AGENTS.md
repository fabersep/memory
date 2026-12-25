# AGENTS.md

Entry file for AI coding agents working on `@fabersep/memory` (`fabersep/memory`).

## Project

`@fabersep/memory` is Layer 0 of the FaberSEP engineering context stack: a prefix-cache-first, Git-backed Markdown memory system with deterministic L0 compilation, read-only active memory + `pre-memory` staging, a 3-tool pure-JS BM25 MCP server, and deterministic zero-LLM import/migration CLI.

## Map

- **Users:** [README.md](README.md) is the plain-language, story-first entry for non-technical users; technical detail goes in [docs/guide.md](docs/guide.md), not the README.
- **Product:** [docs/master-prd.md](docs/master-prd.md)
- **Architecture:** [docs/architecture.md](docs/architecture.md)
- **Specs:** [docs/features/README.md](docs/features/README.md) (`01-core-memory` v0.1, `02-metrics-and-stats` v0.2, `03-personal-remote` v0.3, `04-web-ui` v0.4, `06-user-dictated-memory`, `07-instruction-file-history`, `09-search-and-lookup-efficiency`, `11-spaces`, `12-single-turn-retrieval-and-resilient-tree`, `13-progressive-l0-expansion`, `14-fewer-round-trips`, `15-round-trip-and-scope-guardrails`, `16-layered-index-guidance`, `17-memory-audit`, `18-pending-review-analysis`)
- **Source:** `src/` (TypeScript, ESM, zero runtime dependencies)
- **Tests:** `test/` (`node:test`, covering `01-core-memory` `AC-01`–`AC-20c`, `02-metrics-and-stats` `02/AC-01`–`02/AC-24b` (with `02/AC-22c` to `02/AC-22e`), `03-personal-remote` `PR-01`–`PR-33`, `04-web-ui` `WUI-01`–`WUI-27`, `06-user-dictated-memory` `UDM-01`–`UDM-24`, `07-instruction-file-history` `IFH-01`–`IFH-88`, `09-search-and-lookup-efficiency` `SLE-01`–`SLE-43`, `11-spaces` `SPC-01`–`SPC-165`, `12-single-turn-retrieval-and-resilient-tree` `STR-01`–`STR-24` except the live benchmark `STR-22`, `13-progressive-l0-expansion` `PLE-01`–`PLE-21`, `14-fewer-round-trips` `FRT-01`–`FRT-44` except the live `FRT-30`/`FRT-31`, `15-round-trip-and-scope-guardrails` `RSG-01`–`RSG-16`, `16-layered-index-guidance` `LIG-01`–`LIG-18` except the live `LIG-19`/`LIG-20`, `17-memory-audit` `MAU-01`–`MAU-27`, and `18-pending-review-analysis` `PRA-01`–`PRA-28` and `PRA-33`–`PRA-35`)

## Gates

- `npm test` must pass (`tsc -p tsconfig.json` + `node --test dist/test/*.test.js`) before any commit or PR.
- Zero runtime dependencies and zero native addons (`NG-01`).
- Every behavioral change must stay aligned with its approved feature `acceptance_criteria.md` (`01-core-memory`, `02-metrics-and-stats` and `07-instruction-file-history`).

## Releases

Releases are automatic (`.github/workflows/release.yml`):

- PR titles and commit subjects are [Conventional Commits](https://www.conventionalcommits.org/): `feat:` for a new capability, `fix:` for a bug fix, `docs:`, `test:`, `ci:` or `chore:` for the rest; a breaking change adds `!` (`feat!:`). Only `feat:` and `fix:` lead to a release.
- After a `feat:` or `fix:` lands on `main`, release-please opens or updates a `chore(main): release x.y.z` PR that bumps the version and writes the `CHANGELOG.md` entry. Do not edit the version or `CHANGELOG.md` by hand.
- Merging that PR publishes the version to npm (Trusted Publishing, with provenance) and creates the `vX.Y.Z` tag and GitHub release.
- If the version in `package.json` is ever not on npm, the next push to `main` publishes it.
