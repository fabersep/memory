# Changelog

All notable changes to `@fabersep/memory`. Versions follow [Semantic Versioning](https://semver.org/).

## [0.15.0](https://github.com/fabersep/memory/compare/v0.14.0...v0.15.0) (2027-01-02)


### Features

* analyze pending proposals and choose the model in the web UI ([#94](https://github.com/fabersep/memory/issues/94)) ([90710bd](https://github.com/fabersep/memory/commit/90710bde387813471cff6e310a65e996e0de1bca))

## [0.14.0](https://github.com/fabersep/memory/compare/v0.13.0...v0.14.0) (2026-12-24)


### Features

* add a read-only memory audit ([#86](https://github.com/fabersep/memory/issues/86)) ([7c5cd9a](https://github.com/fabersep/memory/commit/7c5cd9a916c149d2746d7456dd3e0c89493e6fe7))
* keep a history of the Codex instruction file ([#85](https://github.com/fabersep/memory/issues/85)) ([6db5436](https://github.com/fabersep/memory/commit/6db5436553d42ed623acb2d6b020fc402e2e13a0))


### Bug Fixes

* clear a stale push failure once the commits are pushed ([#81](https://github.com/fabersep/memory/issues/81)) ([27ebb20](https://github.com/fabersep/memory/commit/27ebb20f8bc78c83f5621bbb026c28216043d10f))
* clone memory on a second machine and never push joined memories automatically ([#78](https://github.com/fabersep/memory/issues/78)) ([b87bb8f](https://github.com/fabersep/memory/commit/b87bb8f0319028b16bb9896d9bc43425bf1e30df))
* import folder checks, case-insensitive project identity and Codex models ([#83](https://github.com/fabersep/memory/issues/83)) ([f81842b](https://github.com/fabersep/memory/commit/f81842bf85bcc135a8997fcf4c11f2abb1c4c24c))
* leave assistant configs that init cannot edit safely untouched ([#93](https://github.com/fabersep/memory/issues/93)) ([a9f2484](https://github.com/fabersep/memory/commit/a9f2484d112af47cdffbe781f26c77a8a4c679d4))
* show Codex in the doctor engine wiring check ([#80](https://github.com/fabersep/memory/issues/80)) ([36069d9](https://github.com/fabersep/memory/commit/36069d97c4c91e5b55f2f314809a5083f125f9db))
* start Memory with the global command instead of npx ([#79](https://github.com/fabersep/memory/issues/79)) ([61c6307](https://github.com/fabersep/memory/commit/61c63070f186c4b0f747527f7afe32dc9280f717))
* treat an empty space remote as a known state ([#82](https://github.com/fabersep/memory/issues/82)) ([4dbb315](https://github.com/fabersep/memory/commit/4dbb315b4b5524d50b5ed94a759221b8ffe03694))

## [0.13.0](https://github.com/fabersep/memory/compare/v0.12.0...v0.13.0) (2026-12-17)


### Features

* layered index guidance in the startup index and MCP instructions ([#76](https://github.com/fabersep/memory/issues/76)) ([19308d8](https://github.com/fabersep/memory/commit/19308d8d4eb961553895dd89f0c28e9274c8f9a5))

## [0.12.0](https://github.com/fabersep/memory/compare/v0.11.0...v0.12.0) (2026-12-08)


### Features

* add round-trip and scope guardrails (feature 15) ([#70](https://github.com/fabersep/memory/issues/70)) ([e7c0a7f](https://github.com/fabersep/memory/commit/e7c0a7f6654ca527366c30110e352e93b5954851))

## [0.11.0](https://github.com/fabersep/memory/compare/v0.10.1...v0.11.0) (2026-12-07)


### Features

* fewer model round-trips per task (feature 14) ([#65](https://github.com/fabersep/memory/issues/65)) ([7cdd8ef](https://github.com/fabersep/memory/commit/7cdd8ef947545954feb6f248407293200aab25b3))

## [0.10.1](https://github.com/fabersep/memory/compare/v0.10.0...v0.10.1) (2026-12-07)


### Bug Fixes

* repair SPLIT_LEAF misses and batch small-leaf merges in tree build ([#61](https://github.com/fabersep/memory/issues/61)) ([59e9bd7](https://github.com/fabersep/memory/commit/59e9bd7522e9967f61a096ceabdbecea727fbbb8))

## [0.10.0](https://github.com/fabersep/memory/compare/v0.9.1...v0.10.0) (2026-12-07)


### Features

* fill the unused flat L0 budget with whole entries (feature 13) ([#58](https://github.com/fabersep/memory/issues/58)) ([0a4dc7a](https://github.com/fabersep/memory/commit/0a4dc7aab270a0898b77d14e9556871b856d9c35))


### Bug Fixes

* guide memory_search scope and hint when project scope finds nothing ([#57](https://github.com/fabersep/memory/issues/57)) ([3859d67](https://github.com/fabersep/memory/commit/3859d67f93e9095d791c53c1a02d68d9e7d3772e))
* state length limits in small-leaf merge and split tree prompts ([#55](https://github.com/fabersep/memory/issues/55)) ([3f0fc9f](https://github.com/fabersep/memory/commit/3f0fc9fcdc4ed1f3a225d63df38d87e06de31765))

## [0.9.1](https://github.com/fabersep/memory/compare/v0.9.0...v0.9.1) (2026-12-06)


### Bug Fixes

* serialize concurrent git pulls per space repository ([#52](https://github.com/fabersep/memory/issues/52)) ([eec91c5](https://github.com/fabersep/memory/commit/eec91c5e3d25d50fc55fea8b6f3044ffca731bb6))

## [0.9.0](https://github.com/fabersep/memory/compare/v0.8.0...v0.9.0) (2026-12-06)


### Features

* single-turn retrieval and resilient summary-tree build (Feature 12) ([#50](https://github.com/fabersep/memory/issues/50)) ([7ddc15e](https://github.com/fabersep/memory/commit/7ddc15eb10f8c6cf1ccdd7c9e869662d1ba0cac0))

## [0.8.0](https://github.com/fabersep/memory/compare/v0.7.1...v0.8.0) (2026-12-05)


### Features

* web Spaces tab, interactive space add, partial-word web search ([2f175f4](https://github.com/fabersep/memory/commit/2f175f43fc0ee45d1ea85522815f5d67e5c3536e))
* web Spaces tab, interactive space add, partial-word web search ([997dbca](https://github.com/fabersep/memory/commit/997dbca9afabe07a3cbd36bd76cdd49cfb0d66a3))

## [0.7.1](https://github.com/fabersep/memory/compare/v0.7.0...v0.7.1) (2026-12-05)


### Bug Fixes

* web UI page loads again (client script syntax error) ([073ff1d](https://github.com/fabersep/memory/commit/073ff1db6bb92b1f89a0ffa8f40c3073f099e471))
* web UI page loads again (client script syntax error) ([6c04fa1](https://github.com/fabersep/memory/commit/6c04fa1dfc8e9a0adf10f057a88fc289f3151df7))

## [0.7.0](https://github.com/fabersep/memory/compare/v0.6.0...v0.7.0) (2026-12-05)


### Features

* **benchmark:** add scale benchmarking tool and documentation ([9160b5f](https://github.com/fabersep/memory/commit/9160b5f21084d91b6171abf0693e38b9a28b1570))
* **benchmark:** scale benchmark, Codex pilot and benchmark evidence spec (08) ([b5e62ac](https://github.com/fabersep/memory/commit/b5e62accded57075fa85bdd12eb10c775c226e68))
* category tree index and reusable summary-tree library ([5f38064](https://github.com/fabersep/memory/commit/5f380646a9357c936db8e8a49906ff5b32bd5caf))
* category tree index and reusable summary-tree library ([45bcf53](https://github.com/fabersep/memory/commit/45bcf5369aae0335a66847b7a3cb8ed28734da89))
* category tree index and reusable summary-tree library ([#35](https://github.com/fabersep/memory/issues/35)) ([5f38064](https://github.com/fabersep/memory/commit/5f380646a9357c936db8e8a49906ff5b32bd5caf))
* search and lookup efficiency (aliases, weighted ranking, inlined index) ([8f29432](https://github.com/fabersep/memory/commit/8f2943298f07ed915120af0715b1c2ddc9f70334))
* search and lookup efficiency (aliases, weighted ranking, inlined index) ([6c80fd2](https://github.com/fabersep/memory/commit/6c80fd26b35afd7babfed06d7c4df6c324cdccfc))
* spaces (default space, named spaces, project index, move, export/import) ([ee3e344](https://github.com/fabersep/memory/commit/ee3e344fe68150e6d73e8c0203b44a660366649b))
* spaces (default space, named spaces, project index, move, export/import) ([b48bdb6](https://github.com/fabersep/memory/commit/b48bdb6709078e3ed96226f0fe39b7fbe98cc99f))
* spaces (default space, named spaces, project index, move, export/import) ([#34](https://github.com/fabersep/memory/issues/34)) ([ee3e344](https://github.com/fabersep/memory/commit/ee3e344fe68150e6d73e8c0203b44a660366649b))


### Bug Fixes

* keep space settings on save, find moved entries in subfolders ([b5a64b8](https://github.com/fabersep/memory/commit/b5a64b88c8da88db58dbc4d4ccad9dadc69dafaa))
* make the built-in tree clients run, and keep a failing client from crashing approve ([d254ff5](https://github.com/fabersep/memory/commit/d254ff58d6597883a1868220610e1778271b243c))
* request MCP roots over stdio so the project comes from the client's folders ([1cd3820](https://github.com/fabersep/memory/commit/1cd382028aaa75c45e1950a23b4349b8c87308c6))

## [0.6.0](https://github.com/fabersep/memory/compare/v0.5.2...v0.6.0) (2026-12-04)


### Features

* keep and restore local instruction file history ([#27](https://github.com/fabersep/memory/issues/27)) ([f9b39da](https://github.com/fabersep/memory/commit/f9b39dafd79c90a2217ac4d1121b59f2056dc827))

## [0.5.2](https://github.com/fabersep/memory/compare/v0.5.1...v0.5.2) (2026-12-03)


### Bug Fixes

* connect Codex in init and print a plain summary instead of Before/After ([#25](https://github.com/fabersep/memory/issues/25)) ([72245ad](https://github.com/fabersep/memory/commit/72245addb45fcd2ab5729f961f6eab7b9275998b))

## [0.5.1](https://github.com/fabersep/memory/compare/v0.5.0...v0.5.1) (2026-12-03)


### Bug Fixes

* stage agent rules and preferences in the startup index ([#23](https://github.com/fabersep/memory/issues/23)) ([6fc3d5a](https://github.com/fabersep/memory/commit/6fc3d5a4eaa58ce1b46cd0a2f7a384d7b46f4094))

## [0.5.0](https://github.com/fabersep/memory/compare/v0.4.0...v0.5.0) (2026-12-03)


### Features

* save memories the user dictates directly, always in the startup index ([#19](https://github.com/fabersep/memory/issues/19)) ([edbbc0c](https://github.com/fabersep/memory/commit/edbbc0c209a2c4eea5ebc2952bd9b273b8670193))

## 0.4.0 (2026-12-02)

### Added
- **Local web UI (feature 04):** `faber-memory web` and `faber-memory review --web` open a zero-dependency UI in your browser, bound to `127.0.0.1` only. Review, edit, approve, reject or skip proposals and commit them in one batch; browse, search, edit or delete active memories across scopes; see a compact status, doctor and stats summary.
- Flags: `--port <n>`, `--no-open`, `--idle-timeout <min>` and `--read-only` (read-only hosts are always read-only).
- Security: a per-launch token exchanged for an `HttpOnly` `SameSite=Strict` cookie, CSRF and DNS-rebinding checks, a strict CSP, and shutdown on idle timeout or from the UI.
- Brand logo and favicon in the web UI.

### Changed
- The README installs the package globally and uses `faber-memory`, with a how-it-works animation and a web UI screenshot.

## 0.3.0 (2026-11-29)

### Added
- **Personal remote (feature 03):** `remote add <url>` / `remote remove`, `setup --remote`, `init --remote`. A public GitHub or GitLab repository is refused unless `--allow-public`.
- **Push after approve:** `pushMode` `ask` (default) / `auto` / `never` (`config set-push-mode`); `push` command; `--yes` on `review` and `approve` skips the question.
- **Unpushed reminder** in `status`, the first MCP answer of a session, and a new `doctor` check "Personal remote" (also `WARN` when the personal repo has no remote).
- **Two writing machines:** approve pulls with rebase before committing; a rejected push is rebased and retried once; a conflict keeps the local commit and is reported.
- **`memory_propose` says what the similarity check found:** a staged `create` carries `similar` (entries between `similarityHintFloor`, default `0.25`, and the threshold) and a short note when one is related.
- **Hygiene fix hints:** a blocked machine path says `write ~/ or $HOME instead of /Users/<name>/`; a blocked secret says to store a pointer instead.
- **`doctor` warns about a second memory index** loaded outside the managed block in `~/.claude/CLAUDE.md` or `~/.gemini/GEMINI.md`.
- **Read-only hosts:** `setup --read-only <url> [path]` for servers and CI; proposals, approvals and pushes are refused there.

## 0.2.1 (2026-11-28)

### Fixed
- Docs pointed to `~/.faber/memory-state/` for config and state; the real location is `~/.config/faber-memory/`.
- The MCP server reported version `0.1.0` and the compiled L0 header said `v0.1.0`; both now use the package version.
- `import --split-headings` no longer creates an empty entry for a title heading that has only sub-headings under it.

### Added
- `--version` (also `-v`, `version`).
- The `init` instruction block for Claude Code and Antigravity now tells the agent when to call `memory_propose`; the `memory_propose` tool description says the same for MCP-only engines. Re-run `init` to pick it up.
- `import` ends with a `NOT imported: N item(s)` line when the hygiene check leaves items out.
- `docs/guide.md` (technical guide and full command reference), `CHANGELOG.md`, `CONTRIBUTING.md` and a CI test workflow.

### Changed
- **`setup` is optional for solo use:** `init` creates `~/.faber/memory` when no memory is configured, and `init <folder>` puts it in a folder you choose. `setup` still works, and team mode still starts with `setup --team`.
- Flags that take no value (`--preview`, `--apply`, `--json`, …) no longer swallow the next argument, so `init --preview ~/notes` works.
- **`init` now applies by default** (with `.bak` backups and `--undo`). Use `init --preview` (alias `--dry-run`) to see the diff only. `--apply` still works as an alias.
- The README is now a plain-language, story-first introduction; technical detail moved to `docs/guide.md`.

## 0.2.0 (2026-11-27)

- Local metrics ledger, `stats` (context size, retrieval, proposal funnel), `stats --cache` (prompt-cache hit rate from local engine logs), `stats --share` (anonymized benchmark card) and the read-only `doctor` checklist. Spec: `docs/features/02-metrics-and-stats`.

## 0.1.1 (2026-11-26)

- CLI UX: review progress line, back and view keys, quit-and-save, `reject --all`, `config unset`, `reset`, team URL shorthands, `--normalize-paths`, troubleshooting guide.

## 0.1.0 (2026-11-26)

- Core: Git-backed Markdown memory with `personal`, `team` and `project` scopes, deterministic L0 compiler, 3-tool BM25 MCP server, `pre-memory` review, hygiene scan, multi-engine `init` and zero-LLM `import`. Spec: `docs/features/01-core-memory`.
