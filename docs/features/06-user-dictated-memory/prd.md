---
id: feature.user-dictated-memory.prd
type: prd
feature: user-dictated-memory
status: approved
last_updated: 2026-12-04
---

# FaberSEP Memory: User-Dictated Memory — Product Requirements Document (PRD)

> **Approved 2026-12-02.** **Purpose:** Defines a second write path for `memory_propose`: when the **user** explicitly tells the agent to remember something, it is saved to personal active memory at once, with no review step, and always lands in the startup index (L0). Memories the **agent** decides to save on its own still go to `pre-memory` and wait for approval, as defined in `01-core-memory` `FR-05` (**WHAT** and **WHY**). Verification scenarios live in [acceptance_criteria.md](acceptance_criteria.md) (`UDM-` prefix).
>
> This feature amends `01-core-memory` (`FR-04` tool schema, `FR-05` approval, `FR-08` instruction line), `02-metrics-and-stats` (proposal funnel) and `04-web-ui` (Browse badge, Review badge). Where this document and those specs differ, this document wins for the cases it names.

---

## 1. Capability Scope Matrix

| Capability | Target Release | Priority | Primary User / Caller | Status |
| :--- | :--- | :--- | :--- | :--- |
| **`memory_propose` `source: "user"` + `user_quote`** | next minor | `P0 (Must Have)` | AI coding agents | `Implemented` |
| **Direct save to personal memory (one commit + L0 recompile)** | next minor | `P0 (Must Have)` | AI coding agents on the user's word | `Implemented` |
| **User-dictated entries always in L0 (`l0: line` floor)** | next minor | `P0 (Must Have)` | Every later session | `Implemented` |
| **Off switch, per-session cap, undo, visibility** | next minor | `P1 (Should Have)` | Solo developer | `Implemented` |
| **Funnel metrics for direct saves** | next minor | `P1 (Should Have)` | `faber-memory stats` | `Implemented` |

---

## 2. Problem Statement & Value

### 2.1 Problem

1. **Approving your own command is busywork.** When a user says "remember this rule for all my future sessions", the agent proposes it and the user must then open `review` or the web UI and approve the very sentence they just typed. The review step exists to catch what the *agent* infers; it adds nothing when the user dictated the text.
2. **A dictated rule can end up search-only.** `memory_propose` lets the agent pick `l0: none`. An agent did exactly that for a rule the user asked to keep "for all future sessions": after approval the entry was only searchable, the next session never searched for it, and the rule was not applied.

### 2.2 Expected Outcome

- A rule the user dictates is active from the next session, with no extra step, and is listed in the startup index.
- What the agent decides to save by itself is still reviewed by a human.
- A direct save is visible (status, doctor, web UI) and can be undone with one command.

---

## 3. Explicit Non-Goals

- **Proving who spoke.** The MCP server cannot verify that the user said the quoted words. This feature limits the damage of a false claim (`FR-06`); it does not detect one.
- **Direct saves to team or project memory.** Team memory affects other people and project memory lives in a working tree the user controls; both stay on the review path.
- **Changing the running session.** A direct save never edits the prompt prefix of the session that made it.
- **A new MCP tool.** The server keeps exactly 3 tools (`01` `FR-04`).
- **Model calls or network calls** beyond the existing personal `pushMode` push.

---

## 4. Functional Requirements

### FR-01: `memory_propose` gains `source` and `user_quote`

- New optional field `source`: `"agent"` (default when omitted) or `"user"`.
- New field `user_quote` (string): the user's own words that asked for the memory, verbatim. Required and non-empty when `source` is `"user"`; at most 1,000 characters; ignored when `source` is `"agent"`.
- Any other `source` value is a validation error.
- The tool description says: use `source: "user"` only when the user explicitly asked to remember or add something; things you decide to save yourself use the default.
- All `01` `FR-04`/`FR-05` validation still applies (action, scope, type, `target_id`, near-duplicate check with `force_new` + `reason`).

### FR-02: Direct save path

A `source: "user"` call is **saved directly** when all of these hold: scope is `personal`; direct save is on (`FR-05`); the personal root is not read-only; the per-session cap is not reached (`FR-06`). Then the server:

1. Runs the hygiene scan (`01` `FR-09`) over `summary`, `body` **and** `user_quote`; any finding blocks the call with the usual redacted error and nothing is written.
2. Runs the same near-duplicate check as a staged `create`.
3. Pulls the personal root before committing when it has an upstream (`03` `FR-04`).
4. Writes the entry file exactly as `approve` would (`create`, `update`, `supersede`, including marking the superseded entry), with `l0` set by `FR-03`.
5. Makes **one** Git commit in the personal root. Subject: `memory(<action>): <entry-id> [user]`. Body: `User asked: "<user_quote>"`. The quote lives in Git history, not in the entry's frontmatter (the entry schema of `01` `FR-02` is unchanged).
6. Recompiles L0 once (atomic write, as after `approve`).
7. Pushes per `pushMode` (`03` `FR-02`): `auto` pushes (a failure is recorded and shown by the unpushed reminder; the save stays); `ask` and `never` leave the commit local and the unpushed reminder shows it, because the MCP server cannot ask mid-session.
8. Returns `status: "saved"`, `entry_id`, `scope`, `commit` (short SHA), `l0`, `push` (`pushed` / `local` / `push_failed`), the cache note (`FR-07`), and `tell_user`: one line the agent should relay, naming what was saved and the undo command.

**L0 budget (amended by feature 10 OQ-3):** if pinned entries (`always` and `body`) alone would exceed the flat token budget, the commit is undone (the root is left as before the call), and the entry is staged in `pre-memory` instead (`FR-04`) with `staged_reason: "l0_budget"`, so the user can trim pinned entries and approve it. Listed (`line`) overflow does not block a direct save: the entry is saved directly and, when not printed in the startup index, the reply tells the user it is reachable through `memory_search` (and in tree mode, that `faber-memory tree update` may place it in a shown category).

**Read-only host:** the call fails with the existing read-only message; nothing is staged.

### FR-03: User-dictated entries always reach L0

- For `source: "user"` in `personal` or `team` scope, `l0: none` and a missing `l0` both become `line`; `always` and `body` are kept. The result names any change (`l0_note`).
- **Amendment (feature 10 OQ-3, approved 2026-12-04):** a user-dictated entry stays `l0: line` and is printed in the startup index, reachable through a shown category, or—when the index is full—reachable through `memory_search`.
- This floor applies to direct saves and to user-dictated proposals that are staged.
- `project` scope keeps its current default (`none`), since project entries are outside the global L0.
- **Amendment (approved 2026-12-03): agent rules and preferences reach L0 too.** For `source: "agent"` in `personal` or `team` scope, a proposal with `type: rule` or `type: preference` and `l0: none` is staged with `l0: line`, and the result names the change (`l0_note`). It still goes to review, where the owner can lower it; the existing L0 token budget and its warning still apply. `decision`, `lesson` and `reference` keep the agent's choice, and `project` scope keeps `none`. Why: a rule the user states in passing (without "remember") comes in as an agent proposal; in the benchmark (`05-benchmark`, stage `s1-implicit`) the agent often chose `l0: none`, so after approval the rule was search-only and the next session never searched for it.
- **Amendment (approved 2026-12-03): the tool schema describes `l0`.** `memory_propose`'s `l0` field says that `line` lists the entry in the startup index every session (for rules and preferences that must always hold) and `none` makes it findable only by search.

### FR-04: Staged user-dictated proposals

A `source: "user"` call that is not saved directly (team or project scope, direct save off, cap reached, or L0 budget full) is staged in `pre-memory` like any proposal, but the proposal also stores `source: "user"`, `userQuote` and, when set, `stagedReason` (`scope`, `disabled`, `session_cap`, `l0_budget`, or `compile_error` when L0 fails to compile for another reason). The result is `status: "staged"` with `staged_reason`. `faber-memory review` and the web UI Review page show these proposals with a "user asked" label and the quote.

### FR-05: On/off switch

- New config key `directUserSave` (boolean, default `true`).
- `faber-memory config set-direct-save <on|off>` sets it; `faber-memory status` shows it.
- When off, every `source: "user"` call is staged (`FR-04`, reason `disabled`), with the `FR-03` floor still applied.

### FR-06: Limiting a false claim

- **Personal scope only** (`FR-02`).
- **Per-session cap:** at most 5 direct saves per MCP server process; later `source: "user"` calls in the same process are staged (reason `session_cap`).
- **Hygiene stays blocking**, including over the quote.
- **Visible:** each direct save is appended to the local log `state/direct-saves.jsonl` (timestamp, action, entry id, commit SHA, quote). `faber-memory status` and `faber-memory doctor` (info, never a failure) show how many direct saves were made in the last 7 days; the web UI Browse list shows an "added directly" badge on those entries, with the quote in the entry detail.
- **Undo:** `faber-memory undo <entry-id>` reverts the latest direct-save commit for that entry with `git revert` (one new commit), recompiles L0 and pushes per `pushMode` as `approve` does. It refuses, changing nothing, when the entry has no direct save in the log, when a later commit touched the same file, or on a read-only host. The web UI entry detail offers the same undo.

### FR-07: Prompt cache

A direct save rewrites the compiled `MEMORY.md` on disk, exactly like `approve`. The running session's prompt prefix is not touched: it already loaded the old L0, and no MCP response re-sends L0. The new L0 applies from the next session; the result's cache note says so. The running agent should simply follow the rule from now on because the user just said it.

### FR-08: Metrics

- `propose` metric events gain `origin: "user" | "agent"` (absent in old events means `agent`).
- New propose outcome `direct_saved` for a direct save; staged user-dictated calls use `staged`.
- `faber-memory stats` shows the funnel with direct saves counted separately: `direct saves` next to `staged / dupes / hygiene`, and user-dictated staged proposals counted inside `staged`.
- `faber-memory undo` records `review_outcome` `undone` for personal scope.

### FR-09: Instruction line

The fixed tool guidance line that `init` writes into user-level instruction files (`01` `FR-08`) changes once, to:

> Use the faber-memory MCP tools: memory_search and memory_get for the details behind these lines; when you learn a durable rule, decision, lesson or preference, call memory_propose (the user approves it later; never edit memory files directly). When the user explicitly asks you to remember something, call memory_propose with source "user" and their exact words in user_quote; it is saved at once.

The rest of the managed block stays byte-identical. Existing installs pick it up on the next `init`; until then the tool description (`FR-01`) carries the same guidance.
- Amended by [feature 16](../16-layered-index-guidance/prd.md) `FR-03`: the first clause of the line now reads "memory_get for the full text of entries the startup index lists as one line, memory_search for topics it does not list"; the propose text is unchanged.

---

## 5. Primary User / Execution Flow

1. User: "Remember this rule for all my future sessions: unit test files are named `<module>.check.ts`."
2. Agent calls `memory_propose` with `source: "user"`, `user_quote` = that sentence, `scope: personal`, `type: rule`.
3. Server checks hygiene and duplicates, commits, recompiles L0 with the entry as a line, pushes if `pushMode` is `auto`, logs the save, and returns `saved` + `tell_user`.
4. Agent tells the user: saved, applies from the next session, undo with `faber-memory undo <id>`; and follows the rule now.
5. Next session: the rule is in the startup index.

If the agent instead learns something on its own (a lesson from a failed build), it calls `memory_propose` without `source`; the proposal waits in `pre-memory` for review as today.

---

## 6. Edge Cases & Failure Modes

| Case | Behaviour |
| :--- | :--- |
| `source: "user"` without `user_quote` | Validation error; nothing written. |
| Secret or machine path in the quote | Hygiene error; nothing written. |
| Near-duplicate of an active entry | Same error as today; agent should use `update`. |
| Personal root has uncommitted edits | Same as `approve` today: only the entry's own file is committed; existing uncommitted-edit warnings still show. |
| Pull before commit fails or times out | Commit locally, warning in the result (`03` `FR-04`). |
| L0 budget full | No commit; staged with reason `l0_budget`. |
| L0 fails to compile for another reason | No commit; staged with reason `compile_error`, compile errors in `warnings`. |
| Read-only host | Read-only error; nothing staged. |
| 6th direct save in one session | Staged with reason `session_cap`. |
| Undo after the entry was edited again | Refused, with the newer commit named. |
| Prompt injection makes the agent claim the user spoke | At most 5 personal entries per session, no secrets or machine paths, each logged, visible, and undoable; the user can turn direct save off. |

---

## 7. Open Questions & Dependencies

| ID | Question | Recommended default | Status |
| :--- | :--- | :--- | :--- |
| **OQ-1** | Direct save only for personal scope (team and project via review)? | Yes | `Resolved` |
| **OQ-2** | Per-session cap of 5 direct saves, the rest staged? | Yes | `Resolved` |
| **OQ-3** | With `pushMode: ask`, keep the commit local and rely on the unpushed reminder? | Yes | `Resolved` |
| **OQ-4** | Direct save on by default, with `config set-direct-save off`? | Yes | `Resolved` |
| **OQ-5** | Undo as `faber-memory undo <entry-id>` plus a web UI button and "added directly" badge? | Yes | `Resolved` |
