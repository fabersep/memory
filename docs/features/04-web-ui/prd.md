---
id: feature.web-ui.prd
type: prd
feature: web-ui
status: approved
last_updated: 2027-01-02
---

# FaberSEP Memory v0.4: Local Web UI (`review --web` / `web`) — Product Requirements Document (PRD)

> **Approved 2026-11-30.** Defines the intended behavior, user goals, functional requirements (`FR-01`–`FR-08`), boundaries, and edge cases for the optional local web UI (**WHAT** and **WHY**). Builds on `01-core-memory` (`FR-04`, `FR-05`, `FR-06`), `02-metrics-and-stats` (`FR-03`, `FR-06`), and `03-personal-remote` (`FR-02`, `FR-03`, `FR-05`). Verification scenarios live in [acceptance_criteria.md](acceptance_criteria.md) (`WUI-` prefix).

---

## 1. Capability Scope Matrix

| Capability | Target Release | Priority | Primary User / Caller | Status |
| :--- | :--- | :--- | :--- | :--- |
| **Local HTTP server & CLI launch (`review --web`, `web`)** | `v0.4` | `P0 (Must Have)` | Solo developer, team member | `Built` |
| **Loopback-only security (token, HttpOnly cookie, CSRF, CSP)** | `v0.4` | `P0 (Must Have)` | Solo developer, team member | `Built` |
| **Proposal review queue with edit & single batch commit** | `v0.4` | `P0 (Must Have)` | Solo developer, team member | `Built` |
| **Active memory browser & BM25 search across scopes** | `v0.4` | `P0 (Must Have)` | Solo developer, team member | `Built` |
| **Compact status, doctor & stats health summary** | `v0.4` | `P0 (Must Have)` | Solo developer, team member | `Built` |
| **Read-only mode (`--read-only` and read-only host enforcement)** | `v0.4` | `P1 (Should Have)` | Solo developer, CI/server operator | `Built` |
| **Auto-shutdown on idle timeout & explicit stop control** | `v0.4` | `P1 (Should Have)` | Solo developer | `Built` |

---

## 2. Problem Statement & Value

### 2.1 Problem
The terminal `faber-memory review` flow works well for quick keyboard-driven sessions, but reviewing longer Markdown proposals, comparing proposed updates against existing entries, browsing active memories across scopes, and inspecting `doctor` / `stats` output in a single place is tiring in a plain terminal. Users who prefer a visual interface currently have no built-in way to review proposals or browse their memory store without installing third-party tools or opening raw files in an editor.

### 2.2 Expected Outcome
- Running `faber-memory review --web` or `faber-memory web` launches a fast, clean, self-contained local web UI in the user's default browser with zero extra packages to install.
- Users can review, edit, approve, reject, or skip pending proposals visually and commit all decisions in a single batch (preserving L0 prompt-cache stability and existing hygiene/Git rules).
- Users can browse and search active `team`, `personal`, and `project` memories and inspect a compact health/status/stats dashboard in the same window.
- Security is safe by default: strictly loopback-only (`127.0.0.1`), authenticated with a per-launch random token exchanged for an `HttpOnly` `SameSite=Strict` cookie, protected against DNS rebinding and CSRF, with automatic idle shutdown.

---

## 3. Explicit Non-Goals

- **NG-01:** No runtime dependencies and no external CDN assets (fonts, scripts, stylesheets, or icons). Everything is served from Node's built-in HTTP module and local package assets.
- **NG-02:** No network exposure, remote hosting, multi-user accounts, or custom RBAC. The server never binds to `0.0.0.0` or non-loopback interfaces.
- **NG-03:** No background daemon or persistent auto-start service. The server runs only for the duration of the command and exits on idle timeout, signal, or user stop action.
- **NG-04:** No bypassing of Git history or hygiene rules when modifying memories: every edit or deletion from Browse runs the same hygiene scan, Git commit/worktree workflow, and atomic startup-index recompile as proposal approvals.
- **NG-05:** No change to compiled L0 format, MCP tool contracts, or existing terminal `faber-memory review` behavior when `--web` is not passed.

---

## 4. Functional Requirements

### FR-01: CLI Entry Points & Server Lifecycle
- Two CLI entry points launch the local web UI:
  - `faber-memory review --web` opens the UI focused on the **Review** view.
  - `faber-memory web` opens the UI focused on the **Review** view when pending proposals exist, or the **Browse** view when the proposal queue is empty.
- Supported flags for both commands:
  - `--port <number>`: bind to a specific port on `127.0.0.1` (default `0`, OS-assigned ephemeral port). Non-numeric or out-of-range ports (`< 0` or `> 65535`) exit with status `1` and a clear error.
  - `--no-open`: print the authenticated launch URL to stdout without attempting to open a system browser.
  - `--idle-timeout <minutes>`: shut down automatically after `<minutes>` of HTTP inactivity (default `15`; `0` disables idle timeout). Negative or non-numeric values exit with status `1`.
  - `--read-only`: start the UI in read-only mode regardless of root configuration (`FR-06`).
- On startup, the CLI prints the local URL (including the one-time auth path), the active mode (writable or read-only), and the idle timeout, then attempts to open the default browser (macOS, Linux, Windows) unless `--no-open` is passed or the session is non-interactive. Browser launch failure is non-fatal; the server keeps running and the printed URL remains usable.
- The server shuts down cleanly with exit code `0` on `SIGINT`, `SIGTERM`, idle timeout expiration, or an authenticated **Stop server** action from the UI.

### FR-02: Loopback Security, Token Auth, Cookie, CSRF & CSP
- The HTTP server binds strictly to `127.0.0.1`. It never binds to `0.0.0.0`, `::`, or a user-specified host.
- On each launch, the server generates a cryptographically random 256-bit (32-byte hex) session token.
- Initial browser entry uses `/auth?token=<token>`:
  - If `<token>` matches (constant-time comparison), the server sets `Set-Cookie: faber_session=<token>; HttpOnly; SameSite=Strict; Path=/` and responds with `302 Found` to `/` (or the requested initial view), removing the token from the browser URL bar and history.
  - If `<token>` is missing or invalid, the server responds with `401 Unauthorized` and does not set a cookie.
- Every HTML and `/api/*` request (except `/auth`) requires a valid `faber_session` cookie; otherwise the server responds with `401 Unauthorized`.
- **DNS rebinding protection:** Every request must carry a `Host` header matching `127.0.0.1:<port>` (or `localhost:<port>` rejected in favor of strict `127.0.0.1:<port>`). Requests with any other `Host` header are rejected with `403 Forbidden`.
- **CSRF protection:** Every mutating request (`POST` to `/api/*`) must carry both:
  - an `Origin` header matching exactly `http://127.0.0.1:<port>`, and
  - a custom request header `X-Faber-Request: 1`.
  Missing or mismatched headers are rejected with `403 Forbidden`.
- **Content Security Policy:** All HTML responses include `Content-Security-Policy: default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self' data:; connect-src 'self'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'` and `X-Content-Type-Options: nosniff`.

### FR-03: Proposal Review Queue & Single Batch Commit
- The **Review** view lists all reviewable pending proposals (reconciling `awaiting_commit` project proposals on load, matching terminal `review`).
- Each proposal card displays: entry ID, scope (`team` / `personal` / `project`), type, action (`create` / `update` / `supersede` + target ID when present), summary, tags, L0 mode, full Markdown body, and any `force_new` reason or prior `push_failed` error.
- For `update` or `supersede` proposals, the UI also displays the current committed entry's summary and body alongside the proposed content so the user can compare before deciding.
- For each proposal, the user can stage a local review decision in the UI: **Approve** (off by default), **Delete** it at once after a confirmation, or **Edit** the proposal's summary, type, tags, L0 mode, and body.
- Saving an edit persists the updated proposal to `pre-memory` after running the deterministic hygiene scan; if hygiene detects secrets or machine-specific paths, the save is blocked and redacted diagnostics with fix hints are displayed inline.
- Decisions are not committed until the user clicks **Commit Batch** (with a clear summary of counts: N approved of M):
  - All approved proposals are committed in a single batch using the same approval pipeline as CLI `review` (hygiene re-scan, per-scope Git commit / team worktree / project file, and a single atomic L0 recompile).
  - The other proposals remain untouched in `pre-memory`. (`POST /api/review/commit` still accepts `reject`, which removes the proposal; the page does not send it.)
  - After a personal-root commit on a remote-backed root: if `pushMode` is `auto`, the server pushes automatically and displays the push outcome; if `pushMode` is `ask` (or a push fails), the UI displays an explicit **Push to origin** action with the unpushed count or failure diagnostic; if `pushMode` is `never`, no push is attempted.
- A batch commit displays the exact result summary (commit messages, PR/compare links for team proposals, cache guidance note, and any errors) without losing remaining failed proposals.

### FR-04: Active Memory Browser & BM25 Search
- The **Browse** view loads active entries from committed `HEAD` across all configured roots (`team`, `personal`, and active `project` when launched inside a project repo).
- Users can filter entries by scope (`all`, `team`, `personal`, `project`), type (`rule`, `decision`, `lesson`, `preference`, `reference`), status (`active`, `deprecated`, `superseded`), and, with one click, by how an entry reaches a new session.
- How an entry reaches a new session comes from the compiled startup index, not from its setting alone: **Full text at startup**, **One line at startup**, **Does not fit** (meant for startup, but the budget is full), **In a category** (tree mode), **With its project**, or **Search only**. Each list entry carries this as a colored badge, and buttons above the list filter by it and show the number of entries in each.
- A search input queries the same pure-JS BM25 index used by MCP `memory_search`, returning ranked matches with scope, type, summary, tags, and shadowed/pending badges.
- Since feature 11, the scope filter is a space filter: "Active here (all spaces)", each space by its display name, and "This project". Picking a space shows its entries even when it is not on in the folder the server runs in (11 FR-15).
- Selecting an entry opens a detail view showing its full Markdown content, frontmatter fields (`id`, `scope`, `type`, `status`, startup loading mode, `tags`, `last_verified`, `superseded_by`), outgoing links, and any shadowed warning.
- When not in read-only mode, users can **Edit** or **Delete** an existing entry directly from the Browse detail view:
  - **Edit** (`POST /api/memories/:scope/:id/edit`): updates summary, type, tags, startup loading mode, status, and body; runs the deterministic hygiene scan first (blocking secrets or machine paths with redacted findings), writes and commits per scope (`personal` commit + atomic startup-index recompile + `pushMode` handling; `team` throwaway worktree push or PR branch; `project` uncommitted file in `.faber/memory/` with commit guidance).
  - **Delete** (`POST /api/memories/:scope/:id/delete`): after an explicit UI confirmation, removes the entry file per scope (`personal` `git rm` + commit + atomic startup-index recompile + `pushMode` handling; `team` throwaway worktree removal + push/PR; `project` file removal with commit guidance).
  - Both endpoints return `403 Forbidden` in read-only mode (`FR-06`).

### FR-05: Compact Status, Doctor & Stats Health Summary
- The **Health** view (and a compact top-bar summary) presents three read-only panels backed by existing diagnostics:
  1. **Status:** configured roots (`team`, `personal`, `project`), entry counts per scope, pending proposal count, token estimate of the startup entries vs configured token budget (visual progress bar + percentage), the number of entries that load and that do not fit (with a link to them in Browse), the total size with the fixed text, and any personal-remote unpushed reminder or `push_failed` warning (with a **Push now** button when writable and ahead).
  2. **Doctor:** runs the read-only `doctor` checks and displays each check's status (`PASS`, `WARN`, `FAIL`), category, summary, and actionable hint without modifying disk or Git state.
  3. **Stats:** displays a compact summary of the local metrics ledger (windowed retrieval/search counts, L0 token budget trend, proposal approval funnel, and entry temperature summary) or a clean empty-state note when no metrics have been recorded yet.
- Users can trigger a **Refresh** action to re-read `HEAD`, `pre-memory`, `doctor`, and `stats` state without restarting the server.

### FR-06: Read-Only Mode & Read-Only Host Enforcement
- The UI enters read-only mode when either `--read-only` is passed on the CLI OR the configured personal root has `readOnly: true` (from feature 03 `FR-05`).
- In read-only mode:
  - A visible **Read-only** badge appears in the header.
  - All mutating endpoints (`POST /api/proposals/:id/edit`, `POST /api/review/commit`, `POST /api/remote/push`) return `403 Forbidden` with a clear JSON error message (`"Read-only mode: mutations are disabled."` or the read-only host message) and perform zero disk or Git changes.
  - Review mutation controls (Approve/Edit/Reject/Commit Batch) and Push buttons are disabled/hidden, while viewing proposals, browsing/searching active memories, viewing health/doctor/stats, and stopping the server remain available.

### FR-07: Self-Contained, Polished & Accessible UI
- All HTML, CSS, and client-side JavaScript are served locally from the package with zero external network requests (`NG-01`).
- Clean, modern visual hierarchy with system font stacks, generous spacing, clear status pills (`PASS`/`WARN`/`FAIL`, scope badges, decision states), responsive layout down to narrow side-by-side windows, and automatic light/dark theme (`prefers-color-scheme`) with a manual theme toggle.
- Plain-language labels throughout the UI: avoid internal jargon such as "L0" (use user-facing terms like "Startup budget" / "Session loading": 1-line at startup, full note at startup, or search only), and provide inline helper descriptions and `?` info tooltips for technical form fields (`Category` / `type` and `Session loading` / `l0`).
- Keyboard shortcuts in the Review view (`a` approve, `d` delete, `e` edit, `j`/`k` next/prev) that never fire while typing inside an input or textarea.
- Every view handles empty states gracefully (e.g., zero pending proposals, zero configured roots, zero metrics recorded) with clear next-step hints.

### FR-08: Partial-word search in the web UI
- After the BM25 matches, the Browse search adds the entries in which every typed word of two letters or more appears inside the id, summary, tags, aliases or body, also as part of a longer word (`turk` finds "Turkish").
- The comparison ignores letter case and accents (`turk` also finds "Türkçe"; dotless `ı` counts as `i`).
- BM25 matches come first; partial matches follow, those matching in the id, summary, tags or aliases before those matching only in the body. The same filters (space, category) apply. MCP `memory_search` is unchanged.

---

## 5. Primary User / Execution Flow

```mermaid
flowchart TD
    A["faber-memory review --web / web"] --> B["Bind 127.0.0.1 + generate 256-bit token"]
    B --> C["Print URL + open /auth?token=..."]
    C --> D{"Token valid?"}
    D -->|No| X["401 Unauthorized"]
    D -->|Yes| E["Set HttpOnly SameSite=Strict cookie + 302 to /"]
    E --> F["Render Web UI: Review / Browse / Health"]
    F --> G{"User action"}
    G -->|Stage approve/edit/reject| H["Validate Host + Cookie + Origin + CSRF"]
    H --> I{"Read-only mode?"}
    I -->|Yes| Y["403 Forbidden (no disk change)"]
    I -->|No| J["Hygiene scan + single batch commit + L0 recompile"]
    J --> K["Optional push per pushMode + display result"]
    G -->|Browse / Search / Health| L["Read HEAD + BM25 + Doctor + Stats (read-only)"]
    G -->|Idle timeout / Stop / SIGINT| M["Graceful server shutdown (exit 0)"]
```

---

## 6. Edge Cases & Failure Modes

| Condition | Expected System Response |
| :--- | :--- |
| **Requested `--port` already in use** | Exits with status `1` and a clear message naming the busy port; does not leave an orphan process. |
| **Invalid `--port` or `--idle-timeout`** | Exits with status `1` with usage hint before binding any socket. |
| **Missing or wrong auth token / cookie** | Returns `401 Unauthorized` with JSON error on `/api/*` and minimal error page on HTML routes. |
| **DNS rebinding (`Host: evil.test`)** | Rejected with `403 Forbidden` before any route handler runs. |
| **Cross-origin `POST` without matching `Origin` or `X-Faber-Request`** | Rejected with `403 Forbidden`; no proposal, Git repo, or L0 file is modified. |
| **Proposal edited with a secret or absolute path** | Hygiene scan blocks the save with `400 Bad Request` and redacted findings + fix hints; original proposal remains intact. |
| **Two browser tabs commit the same proposal** | Batch commit reconciles current `pre-memory` state under the state lock; already-committed proposals report cleanly without duplicating entries. |
| **No pending proposals when running `review --web`** | Server still starts cleanly (unlike terminal `review` which exits), shows a friendly "All caught up" empty state, and lets the user switch to Browse or Health. |
| **No roots configured yet** | UI loads cleanly and displays setup guidance (`faber-memory setup` / `faber-memory init`) instead of crashing. |
| **Read-only host (`readOnly: true`) runs `web` without `--read-only`** | Server automatically enforces read-only mode (`FR-06`) and refuses all mutating API calls. |
| **Browser cannot be auto-opened (headless / SSH)** | Logs a single dim note and continues serving; user can open the printed URL manually. |

---

## 7. Open Questions (resolved 2026-11-30)

| ID | Question / Dependency | Impact | Status |
| :--- | :--- | :--- | :--- |
| **OQ-01** | Default idle timeout duration? | Default `15` minutes (`--idle-timeout 0` disables). | `Resolved` |
| **OQ-02** | Should `faber-memory review --web` start even when there are 0 pending proposals? | Yes — show an "All caught up" empty state so users can still inspect Browse and Health without restarting. | `Resolved` |
| **OQ-03** | Should editing active committed memories directly from Browse be allowed in v0.4? | No (`NG-04`) — keep all writes flowing through proposals/Git to preserve auditability and hygiene guarantees. | `Resolved` |
