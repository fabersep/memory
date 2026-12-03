---
id: feature.user-dictated-memory.acceptance_criteria
type: acceptance_criteria
feature: user-dictated-memory
status: approved
last_updated: 2026-12-03
---

# FaberSEP Memory: User-Dictated Memory — Acceptance Criteria (BDD)

> **Approved 2026-12-02.** Defines the testable behavioural contract for `06-user-dictated-memory` ([prd.md](prd.md)) using atomic **GIVEN / WHEN / THEN** scenarios. Scenario IDs use the prefix `UDM-`.

---

## 1. Scenario Coverage & Traceability Matrix

| Scenario ID | Requirement | Group | Summary | Status |
| :--- | :--- | :--- | :--- | :--- |
| `UDM-01` | `FR-01` | Error Handling | `source: "user"` without `user_quote`, or an unknown `source`, is a validation error | `Passed` |
| `UDM-02` | `FR-01`, `FR-09` | Happy Path | Tool schema lists `source` and `user_quote`; server still has exactly 3 tools | `Passed` |
| `UDM-03` | `FR-02` | Happy Path | Personal `create` with `source: "user"` commits once, recompiles L0 once, returns `saved` + `tell_user` | `Passed` |
| `UDM-04` | `FR-02` | Happy Path | Commit subject ends `[user]` and body holds the verbatim quote; entry frontmatter has no quote | `Passed` |
| `UDM-05` | `FR-02` | Happy Path | Direct `update` and `supersede` write files exactly as `approve` would | `Passed` |
| `UDM-06` | `FR-02`, `FR-06` | Error Handling | Secret or machine path in summary, body or quote blocks the call; no commit, nothing staged | `Passed` |
| `UDM-07` | `FR-02` | Error Handling | Near-duplicate of an active entry is blocked as for a staged create | `Passed` |
| `UDM-08` | `FR-02` | Error Handling | Read-only personal root returns the read-only message; nothing written or staged | `Passed` |
| `UDM-09` | `FR-02` | Edge Case | L0 budget overflow undoes the commit and stages the entry with `staged_reason: "l0_budget"` | `Passed` |
| `UDM-10` | `FR-02` | Happy Path | `pushMode: auto` pushes after a direct save; `ask`/`never` keep it local and the unpushed reminder shows it | `Passed` |
| `UDM-11` | `FR-03` | Happy Path | `l0: none` or missing becomes `line` for user-dictated personal/team entries; `body` is kept; `l0_note` says so | `Passed` |
| `UDM-12` | `FR-03` | Happy Path | `source: "agent"` `lesson` with `l0: none` still stages `none` | `Passed` |
| `UDM-13` | `FR-04` | Happy Path | User-dictated team and project calls are staged with `source`, quote and `staged_reason: "scope"` | `Passed` |
| `UDM-14` | `FR-04` | Happy Path | `review` and the web UI Review list show a "user asked" label and the quote | `Passed` |
| `UDM-15` | `FR-05` | Happy Path | `config set-direct-save off` makes user-dictated calls stage with reason `disabled`; `status` shows the setting | `Passed` |
| `UDM-16` | `FR-06` | Edge Case | The 6th user-dictated personal call in one server process is staged with reason `session_cap` | `Passed` |
| `UDM-17` | `FR-06` | Happy Path | Each direct save appends to `state/direct-saves.jsonl`; `status` and `doctor` show the 7-day count | `Passed` |
| `UDM-18` | `FR-06` | Happy Path | Web UI Browse marks directly added entries with an "added directly" badge and shows the quote in detail | `Passed` |
| `UDM-19` | `FR-06` | Happy Path | `faber-memory undo <entry-id>` reverts the direct-save commit in one commit and recompiles L0 | `Passed` |
| `UDM-20` | `FR-06` | Error Handling | `undo` refuses for an entry with no direct save, a later commit on its file, or a read-only host | `Passed` |
| `UDM-21` | `FR-07` | Happy Path | A direct save leaves no L0 text in the MCP response and states the new L0 applies from the next session | `Passed` |
| `UDM-22` | `FR-08` | Happy Path | Metrics record `origin` and outcome `direct_saved`; `stats` shows direct saves apart from staged | `Passed` |
| `UDM-23` | `FR-09` | Happy Path | `init` writes the new guidance line; the rest of the managed block is byte-identical | `Passed` |
| `UDM-24` | `FR-01` | Happy Path | A call without `source` stages in `pre-memory` exactly as before | `Passed` |
| `UDM-25` | `FR-03` | Happy Path | Agent `rule`/`preference` with `l0: none` in personal or team scope is staged as `line` with `l0_note`; other types, `body` and `project` scope are unchanged | `Passed` |
| `UDM-26` | `FR-03` | Happy Path | The `memory_propose` schema describes `l0` `line` and `none` | `Passed` |

---

## 2. Detailed BDD Scenarios

### Group A: API (`FR-01`, `FR-09`)

#### `UDM-01`
- **GIVEN** a configured personal root
- **WHEN** `memory_propose` is called with `source: "user"` and no or empty `user_quote`, or with `source: "boss"`
- **THEN** the call returns an error, the metric outcome is `validation_error`, and no file, commit or proposal is created.

#### `UDM-02`
- **WHEN** a client lists tools
- **THEN** there are exactly 3 tools and the `memory_propose` schema has `source` (enum `agent`, `user`) and `user_quote` (string), and its description says when to use `source: "user"`.

#### `UDM-24`
- **GIVEN** a call without `source`
- **WHEN** `memory_propose` runs
- **THEN** it returns `status: "staged"` and writes only to `pre-memory`, as before this feature.

### Group B: Direct save (`FR-02`)

#### `UDM-03`
- **GIVEN** a personal root with direct save on
- **WHEN** `memory_propose` is called with `action: create`, `scope: personal`, `source: "user"` and a quote
- **THEN** the entry file exists in the personal root's `HEAD`, exactly one new commit was made, compiled `MEMORY.md` lists the entry's summary line, no proposal is left in `pre-memory`, and the result has `status: "saved"`, `entry_id`, `commit`, `l0: "line"` and a `tell_user` line naming `faber-memory undo <entry-id>`.

#### `UDM-04`
- **GIVEN** a direct save
- **THEN** the commit subject is `memory(create): <entry-id> [user]`, the commit body contains `User asked: "<quote>"`, and the entry's frontmatter has only the `01` `FR-02` fields.

#### `UDM-05`
- **GIVEN** an active personal entry `X`
- **WHEN** a user-dictated `update` targets `X`, and separately a user-dictated `supersede` targets `X`
- **THEN** the update rewrites `X` in one commit, and the supersede writes the new entry and marks `X` `superseded` with `superseded_by` in one commit, matching what `approve` writes.

#### `UDM-06`
- **WHEN** a user-dictated call has a secret or a machine path in `summary`, `body` or `user_quote`
- **THEN** it returns the hygiene error with redacted findings, the outcome is `hygiene_blocked`, and the personal root's `HEAD` and `pre-memory` are unchanged.

#### `UDM-07`
- **GIVEN** an active entry with near-identical text
- **WHEN** a user-dictated `create` repeats it without `force_new`
- **THEN** it returns the near-duplicate error and nothing is committed.

#### `UDM-08`
- **GIVEN** a read-only personal root
- **WHEN** a user-dictated personal call runs
- **THEN** it returns the read-only message and nothing is written or staged.

#### `UDM-09`
- **GIVEN** an L0 so close to the token budget that one more line overflows it
- **WHEN** a user-dictated personal `create` runs
- **THEN** the personal root's `HEAD` and working tree are as before the call, compiled `MEMORY.md` is unchanged, and the entry is staged in `pre-memory` with `staged_reason: "l0_budget"`.

#### `UDM-10`
- **GIVEN** a personal root with an `origin` remote
- **WHEN** a direct save runs with `pushMode: auto`
- **THEN** the remote has the commit and the result has `push: "pushed"`;
- **AND WHEN** it runs with `pushMode: ask` or `never`
- **THEN** the remote lacks the commit, the result has `push: "local"`, and the next tool response carries the unpushed reminder.

### Group C: L0 floor (`FR-03`)

#### `UDM-11`
- **WHEN** a user-dictated personal or team call has `l0: none` or no `l0`
- **THEN** the saved or staged entry has `l0: line` and the result has an `l0_note`;
- **AND WHEN** it has `l0: body`
- **THEN** `body` is kept.

#### `UDM-12`
- **WHEN** a call without `source` has `type: lesson` (or `decision`, `reference`) and `l0: none`
- **THEN** the staged proposal keeps `l0: none`.

#### `UDM-25`
- **WHEN** a call without `source` in `personal` or `team` scope has `type: rule` or `type: preference` and `l0: none`
- **THEN** it returns `status: "staged"` with an `l0_note`, and the staged proposal has `l0: line`;
- **AND WHEN** the same call has `l0: body`, or `type: decision`, or `scope: project`
- **THEN** the proposal keeps the given `l0` (`project` keeps `none`) and the result has no `l0_note`.

#### `UDM-26`
- **WHEN** the agent lists the MCP tools
- **THEN** `memory_propose`'s `l0` field has a description saying `line` is listed in the startup index every session, for rules and preferences, and `none` is found only by search.

### Group D: Staged user-dictated proposals and the switch (`FR-04`, `FR-05`)

#### `UDM-13`
- **WHEN** a user-dictated call targets team or project scope
- **THEN** it returns `status: "staged"`, `staged_reason: "scope"`, and the stored proposal has `source: "user"` and `userQuote`.

#### `UDM-14`
- **GIVEN** a staged user-dictated proposal
- **THEN** `faber-memory review` prints a "user asked" label and the quote, and the web UI review endpoint returns `source: "user"` and the quote and the page shows the label.

#### `UDM-15`
- **GIVEN** `faber-memory config set-direct-save off`
- **WHEN** a user-dictated personal call runs
- **THEN** it is staged with `staged_reason: "disabled"` and `l0: line`, and `faber-memory status` shows direct save off; `set-direct-save on` restores direct saves.

### Group E: Limits, visibility, undo (`FR-06`)

#### `UDM-16`
- **GIVEN** one MCP server process that already made 5 direct saves
- **WHEN** a 6th user-dictated personal call runs
- **THEN** it is staged with `staged_reason: "session_cap"`.

#### `UDM-17`
- **GIVEN** two direct saves today
- **THEN** `state/direct-saves.jsonl` has two lines with timestamp, action, entry id, commit and quote, and `faber-memory status` and `faber-memory doctor` say 2 direct saves in the last 7 days; doctor's result for this check is never a failure.

#### `UDM-18`
- **GIVEN** a direct save of entry `X`
- **THEN** the web UI Browse data marks `X` as added directly and its detail includes the quote and an undo action.

#### `UDM-19`
- **GIVEN** a direct `create` of `X` and a direct `update` of `Y`
- **WHEN** `faber-memory undo X` and `faber-memory undo Y` run
- **THEN** each makes one revert commit, `X` is gone from `HEAD`, `Y` is back to its previous text, compiled `MEMORY.md` reflects both, and a `review_outcome` `undone` metric is recorded for each.

#### `UDM-20`
- **WHEN** `faber-memory undo` names an entry with no direct save in the log, or an entry whose file changed in a later commit, or runs on a read-only host
- **THEN** it exits non-zero with a clear message and `HEAD` is unchanged.

### Group F: Cache, metrics, instruction line (`FR-07`–`FR-09`)

#### `UDM-21`
- **WHEN** a direct save runs
- **THEN** the MCP response contains no compiled L0 text and includes the note that the updated L0 applies to new sessions.

#### `UDM-22`
- **GIVEN** one direct save, one staged user-dictated call and one agent call
- **THEN** `metrics.jsonl` has propose events with `origin` `user`, `user`, `agent` and outcomes `direct_saved`, `staged`, `staged`, and `faber-memory stats --json` reports 1 direct save and 2 staged.

#### `UDM-23`
- **WHEN** `init` wires `claude-code` or `antigravity`
- **THEN** the managed block contains the new guidance line from `FR-09`, and apart from that line it is byte-identical to the block written before this feature.
