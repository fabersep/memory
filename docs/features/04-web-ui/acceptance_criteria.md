---
id: feature.web-ui.acceptance_criteria
type: acceptance_criteria
feature: web-ui
status: approved
last_updated: 2026-12-05
---

# FaberSEP Memory v0.4: Local Web UI — Acceptance Criteria (BDD)

> **Approved 2026-11-30.** Defines the testable behavioral contract for `04-web-ui` ([prd.md](prd.md)) using atomic **GIVEN / WHEN / THEN** scenarios. Scenario IDs use the prefix `WUI-`.

---

## 1. Scenario Coverage & Traceability Matrix

| Scenario ID | Requirement | Group | Summary | Status |
| :--- | :--- | :--- | :--- | :--- |
| `WUI-01` | `FR-01` | Happy Path | `review --web` and `web` bind to `127.0.0.1` on an ephemeral port and print the auth URL | `Passed` |
| `WUI-02` | `FR-01` | Error Handling | Invalid `--port` or `--idle-timeout` exits with status 1 before binding | `Passed` |
| `WUI-03` | `FR-01` | Happy Path | Server shuts down cleanly after idle timeout expires | `Passed` |
| `WUI-04` | `FR-01` | Happy Path | Authenticated Stop server action shuts down the server cleanly | `Passed` |
| `WUI-05` | `FR-02` | Happy Path | Valid `/auth?token=...` sets `HttpOnly; SameSite=Strict` cookie and redirects to `/` | `Passed` |
| `WUI-06` | `FR-02` | Error Handling | Missing or invalid token/cookie returns `401 Unauthorized` | `Passed` |
| `WUI-07` | `FR-02` | Error Handling | Non-loopback `Host` header is rejected with `403 Forbidden` (DNS rebinding guard) | `Passed` |
| `WUI-08` | `FR-02` | Error Handling | Mutating `POST` without matching `Origin` and `X-Faber-Request` header returns `403 Forbidden` | `Passed` |
| `WUI-09` | `FR-02`, `FR-07` | Happy Path | HTML responses include strict CSP and contain zero external CDN URLs | `Passed` |
| `WUI-10` | `FR-03` | Happy Path | Review endpoint lists pending proposals and includes current entry context for updates | `Passed` |
| `WUI-11` | `FR-03` | Happy Path | Editing a clean proposal saves updated fields to `pre-memory` | `Passed` |
| `WUI-12` | `FR-03` | Error Handling | Editing a proposal with a secret or machine path is blocked by hygiene with redacted findings | `Passed` |
| `WUI-13` | `FR-03` | Happy Path | Batch commit approves selected proposals in one commit, deletes rejected, keeps skipped, and recompiles L0 once | `Passed` |
| `WUI-14` | `FR-03` | Happy Path | Batch commit on a remote-backed personal root respects `pushMode` (`auto` pushes; `ask` offers push endpoint) | `Passed` |
| `WUI-15` | `FR-04` | Happy Path | Browse endpoint returns active entries from committed `HEAD` with scope/type/status/L0 filters | `Passed` |
| `WUI-16` | `FR-04` | Happy Path | Search endpoint queries BM25 index and entry detail returns full L2 Markdown and metadata | `Passed` |
| `WUI-17` | `FR-05` | Happy Path | Health endpoint returns compact status, L0 token budget usage, read-only doctor checks, and stats summary | `Passed` |
| `WUI-18` | `FR-06` | Error Handling | `--read-only` mode blocks all mutating endpoints with `403 Forbidden` and leaves disk unchanged | `Passed` |
| `WUI-19` | `FR-06` | Error Handling | Configured read-only personal root automatically enforces read-only mode even without `--read-only` | `Passed` |
| `WUI-20` | `FR-01`, `FR-07` | Edge Case | Launching `review --web` with zero pending proposals starts cleanly and serves empty-state data | `Passed` |
| `WUI-21` | `FR-04` | Happy Path | Editing an active personal memory from Browse commits the update and recompiles the startup index | `Passed` |
| `WUI-22` | `FR-04` | Error Handling | Editing an active memory with a secret or machine path is blocked by hygiene with no Git commit | `Passed` |
| `WUI-23` | `FR-04` | Happy Path | Deleting an active personal memory from Browse removes the file, commits, and updates the startup index | `Passed` |
| `WUI-24` | `FR-04`, `FR-06` | Error Handling | Read-only mode blocks Browse memory edit and delete endpoints with `403 Forbidden` | `Passed` |
| `WUI-25` | `FR-08` | Happy Path | Part of a word finds the entry | `Passed` |
| `WUI-26` | `FR-08` | Edge Case | Partial search ignores case and accents | `Passed` |
| `WUI-27` | `FR-08` | Edge Case | BM25 matches come before partial matches | `Passed` |
| `WUI-28` | `FR-04`, `FR-05` | Happy Path | Every entry says how it reaches a new session; the budget figure counts the entries only | `Passed` |
| `WUI-29` | `FR-04`, `FR-05` | Happy Path | Browse filters by how entries load, and Health leads to the ones that do not fit | `Passed` |

---

## 2. Detailed BDD Scenarios

### Group A: CLI Entry Points & Lifecycle (`FR-01`)

#### Scenario WUI-01: `review --web` and `web` bind to `127.0.0.1` on an ephemeral port and print the auth URL
- **GIVEN:** a configured personal memory root
- **WHEN:** the user runs `faber-memory review --web --no-open` (or `faber-memory web --no-open`)
- **THEN:** the HTTP server listens exclusively on `127.0.0.1` with an OS-assigned port, prints `http://127.0.0.1:<port>/auth?token=<64-hex-chars>`, and does not attempt to launch a browser

#### Scenario WUI-02: Invalid `--port` or `--idle-timeout` exits with status 1 before binding
- **GIVEN:** any workspace state
- **WHEN:** the user runs `faber-memory web --port 99999` or `faber-memory web --idle-timeout -5`
- **THEN:** the command exits with status `1`, prints a clear validation error to stderr, and binds no network socket

#### Scenario WUI-03: Server shuts down cleanly after idle timeout expires
- **GIVEN:** a running local web UI server started with a short idle timeout
- **WHEN:** no HTTP requests arrive for the duration of the idle timeout
- **THEN:** the server closes its listener cleanly and exits with status `0`

#### Scenario WUI-04: Authenticated Stop server action shuts down the server cleanly
- **GIVEN:** a running local web UI server and an authenticated session
- **WHEN:** the client sends an authenticated, CSRF-valid `POST /api/server/stop`
- **THEN:** the server responds with `200 OK`, closes its listener, and exits with status `0`

---

### Group B: Security, Auth, CSRF & CSP (`FR-02`, `FR-07`)

#### Scenario WUI-05: Valid `/auth?token=...` sets `HttpOnly; SameSite=Strict` cookie and redirects to `/`
- **GIVEN:** a running local web UI server with a generated launch token
- **WHEN:** a client requests `GET /auth?token=<valid-token>` with `Host: 127.0.0.1:<port>`
- **THEN:** the server responds with `302 Found`, `Location: /`, and a `Set-Cookie` header for `faber_session` containing `HttpOnly`, `SameSite=Strict`, and `Path=/`

#### Scenario WUI-06: Missing or invalid token/cookie returns `401 Unauthorized`
- **GIVEN:** a running local web UI server
- **WHEN:** a client requests `GET /`, `GET /api/proposals`, or `GET /auth?token=wrong` without a valid session cookie
- **THEN:** each request returns `401 Unauthorized` and sets no session cookie

#### Scenario WUI-07: Non-loopback `Host` header is rejected with `403 Forbidden`
- **GIVEN:** a running local web UI server and a valid session cookie
- **WHEN:** a client sends a request with `Host: attacker.example:8080`
- **THEN:** the server responds with `403 Forbidden` without executing the route handler

#### Scenario WUI-08: Mutating `POST` without matching `Origin` and `X-Faber-Request` header returns `403 Forbidden`
- **GIVEN:** a running local web UI server with a pending proposal and a valid session cookie
- **WHEN:** a client sends `POST /api/review/commit` with a missing or foreign `Origin` header, OR without `X-Faber-Request: 1`
- **THEN:** the server responds with `403 Forbidden` and the proposal queue and Git repository remain unchanged

#### Scenario WUI-09: HTML responses include strict CSP and contain zero external CDN URLs
- **GIVEN:** a running local web UI server and a valid session cookie
- **WHEN:** a client requests `GET /` and its linked local stylesheet/script assets
- **THEN:** the HTML response includes `Content-Security-Policy` with `default-src 'none'`, `script-src 'self'`, `style-src 'self'`, and `X-Content-Type-Options: nosniff`, and neither HTML nor assets reference external `http://` or `https://` script/stylesheet/font URLs

---

### Group C: Proposal Review & Batch Commit (`FR-03`)

#### Scenario WUI-10: Review endpoint lists pending proposals and includes current entry context for updates
- **GIVEN:** a committed personal entry `api-timeout` and two pending proposals (one `create`, one `update` targeting `api-timeout`)
- **WHEN:** an authenticated client requests `GET /api/proposals`
- **THEN:** the response returns both proposals in order, and the `update` proposal includes the current committed entry's summary and body for side-by-side comparison

#### Scenario WUI-11: Editing a clean proposal saves updated fields to `pre-memory`
- **GIVEN:** a pending proposal in `pre-memory`
- **WHEN:** an authenticated client sends a CSRF-valid `POST /api/proposals/<id>/edit` with an updated summary, type, tags, L0 mode, and body
- **THEN:** the server responds with `200 OK`, persists the edited fields to the proposal file on disk, and leaves committed Git `HEAD` unchanged

#### Scenario WUI-12: Editing a proposal with a secret or machine path is blocked by hygiene
- **GIVEN:** a pending proposal in `pre-memory`
- **WHEN:** an authenticated client sends `POST /api/proposals/<id>/edit` whose body contains a secret token or a machine-specific absolute path
- **THEN:** the server responds with `400 Bad Request` containing redacted hygiene findings and fix hints, and the stored proposal file on disk is unchanged

#### Scenario WUI-13: Batch commit approves selected proposals in one commit, deletes rejected, keeps skipped, and recompiles L0 once
- **GIVEN:** three pending personal proposals (`p1`, `p2`, `p3`)
- **WHEN:** an authenticated client sends `POST /api/review/commit` marking `p1` as approve, `p2` as reject, and `p3` as skip
- **THEN:** `p1` is committed to the personal Git repository in one commit and appears in compiled L0, `p2` is deleted from `pre-memory`, `p3` remains pending in `pre-memory`, and the response includes the commit summary and cache guidance note

#### Scenario WUI-14: Batch commit on a remote-backed personal root respects `pushMode`
- **GIVEN:** a remote-backed personal root with a pending proposal
- **WHEN:** `POST /api/review/commit` approves the proposal under `pushMode: auto` versus `pushMode: ask`
- **THEN:** under `auto` the commit is pushed to the remote automatically and the response reports the push success; under `ask` the commit stays local, the response reports the ahead count, and a subsequent `POST /api/remote/push` pushes it to the remote

---

### Group D: Active Memory Browser & Search (`FR-04`)

#### Scenario WUI-15: Browse endpoint returns active entries from committed `HEAD` with filters
- **GIVEN:** committed `personal` and `project` entries of different types plus an uncommitted Markdown file in the personal working tree
- **WHEN:** an authenticated client requests `GET /api/memories?scope=personal&type=rule`
- **THEN:** only committed `personal` entries of type `rule` are returned, and the uncommitted working-tree file is excluded

#### Scenario WUI-16: Search endpoint queries BM25 index and entry detail returns full L2 Markdown
- **GIVEN:** committed memory entries across scopes
- **WHEN:** an authenticated client requests `GET /api/memories/search?q=<keyword>` and then `GET /api/memories/<scope>/<id>`
- **THEN:** the search returns BM25-ranked matching entries and the detail response returns the entry's full L2 Markdown body, frontmatter fields, and outgoing links

#### Scenario WUI-25: Part of a word finds the entry
- **GIVEN:** an active entry whose summary contains "Turkish" and no entry containing the word "turk" on its own
- **WHEN:** an authenticated client requests `GET /api/memories/search?q=turk`
- **THEN:** the entry is in the results

#### Scenario WUI-26: Partial search ignores case and accents
- **GIVEN:** an active entry whose body contains "Türkçe"
- **WHEN:** an authenticated client searches for `TURK`
- **THEN:** the entry is in the results

#### Scenario WUI-27: BM25 matches come before partial matches
- **GIVEN:** one entry containing the word "deploy" and another containing only "deployment"
- **WHEN:** an authenticated client searches for `deploy`
- **THEN:** both are returned and the first one comes first

#### Scenario WUI-28: Every entry says how it reaches a new session
- **GIVEN:** entries set to `always`, `line` and `none`, a deprecated one, and a budget that is too small for all lines
- **WHEN:** the client asks for the entries, a search and the health summary
- **THEN:** each active entry carries its state in the compiled startup index, the `always` entry is not left out, the one that does not fit says so, and the health summary counts the entries only, with the fixed text apart

#### Scenario WUI-29: Browse filters by how entries load
- **GIVEN:** entries with different states
- **WHEN:** the user presses one of the buttons above the list, or the link on the Health page
- **THEN:** only the entries with that state are listed, and every button shows its number of entries

---

### Group E: Health, Doctor & Stats (`FR-05`)

#### Scenario WUI-17: Health endpoint returns compact status, L0 token budget usage, read-only doctor checks, and stats summary
- **GIVEN:** a configured personal root with compiled L0 and recorded metrics
- **WHEN:** an authenticated client requests `GET /api/health`
- **THEN:** the response returns configured roots, entry counts, L0 token estimate vs budget, the full list of `doctor` checks (`PASS`/`WARN`/`FAIL` with hints), and a compact `stats` summary, without mutating any file on disk or Git index

---

### Group F: Read-Only Mode & Edge Cases (`FR-06`, `FR-07`)

#### Scenario WUI-18: `--read-only` mode blocks all mutating endpoints with `403 Forbidden`
- **GIVEN:** a web UI server launched with `--read-only` and a pending proposal
- **WHEN:** an authenticated client sends `POST /api/proposals/<id>/edit`, `POST /api/review/commit`, or `POST /api/remote/push`
- **THEN:** each request returns `403 Forbidden`, no proposal or Git state changes, and `GET /api/memories` and `GET /api/health` continue to return `200 OK`

#### Scenario WUI-19: Configured read-only personal root automatically enforces read-only mode
- **GIVEN:** a personal root configured with `readOnly: true` and the server launched via `faber-memory web --no-open` (without `--read-only`)
- **WHEN:** an authenticated client inspects `GET /api/health` and attempts `POST /api/review/commit`
- **THEN:** `/api/health` reports read-only mode as active and `POST /api/review/commit` returns `403 Forbidden` without changing disk state

#### Scenario WUI-20: Launching `review --web` with zero pending proposals starts cleanly
- **GIVEN:** a configured personal root with zero pending proposals in `pre-memory`
- **WHEN:** the user runs `faber-memory review --web --no-open` and an authenticated client requests `GET /api/proposals`
- **THEN:** the server starts cleanly, `GET /api/proposals` returns an empty list with `200 OK`, and Browse and Health endpoints remain available

#### Scenario WUI-21: Editing an active personal memory from Browse commits the update and recompiles the startup index
- **GIVEN:** a committed personal entry `alpha-rule`
- **WHEN:** an authenticated client sends a CSRF-valid `POST /api/memories/personal/alpha-rule/edit` with an updated summary, type, tags, loading mode, and body
- **THEN:** the server responds with `200 OK`, commits the updated Markdown file to the personal Git repository, and updates the compiled startup index

#### Scenario WUI-22: Editing an active memory with a secret or machine path is blocked by hygiene
- **GIVEN:** a committed personal entry `alpha-rule`
- **WHEN:** an authenticated client sends `POST /api/memories/personal/alpha-rule/edit` containing a secret token or machine-specific absolute path
- **THEN:** the server responds with `400 Bad Request` with redacted hygiene findings and leaves Git `HEAD` unchanged

#### Scenario WUI-23: Deleting an active personal memory from Browse removes the file, commits, and updates the startup index
- **GIVEN:** a committed personal entry `alpha-rule` included in the compiled startup index
- **WHEN:** an authenticated client sends a CSRF-valid `POST /api/memories/personal/alpha-rule/delete`
- **THEN:** the server responds with `200 OK`, removes the file with a Git commit, and the entry no longer appears in Browse or the compiled startup index

#### Scenario WUI-24: Read-only mode blocks Browse memory edit and delete endpoints with `403 Forbidden`
- **GIVEN:** a web UI server launched with `--read-only` and a committed personal entry `alpha-rule`
- **WHEN:** an authenticated client sends `POST /api/memories/personal/alpha-rule/edit` or `POST /api/memories/personal/alpha-rule/delete`
- **THEN:** both requests return `403 Forbidden` and the entry and Git repository remain unchanged
