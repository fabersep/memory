---
id: feature.17-memory-audit.prd
type: prd
feature: 17-memory-audit
status: approved
last_updated: 2026-12-24
---

# Memory Audit — Product Requirements Document (PRD)

> **Purpose:** Gives the user a read-only report of internal problems across the active memory (possible contradictions, near-duplicates, broken references, stale entries and entries due for review) and an optional `review_at` date on an entry, without editing memory, touching Git or calling a model (**WHAT** and **WHY**). Verification scenarios live in [acceptance_criteria.md](acceptance_criteria.md) (`MAU-` prefix).

---

## 1. Capability Scope Matrix

| Capability | Target Release | Priority | Primary User / Caller | Status |
| :--- | :--- | :--- | :--- | :--- |
| **`audit` command with text and `--json` output** | `v0.14` | `P0 (Must Have)` | Memory owner | `Planned` |
| **Near-duplicate and possible-contradiction findings across active spaces and project** | `v0.14` | `P0 (Must Have)` | Memory owner | `Planned` |
| **Broken `superseded_by` and entry-link findings** | `v0.14` | `P0 (Must Have)` | Memory owner | `Planned` |
| **Stale-entry findings from `last_verified`** | `v0.14` | `P1 (Should Have)` | Memory owner | `Planned` |
| **Optional `review_at` field, overdue list oldest first** | `v0.14` | `P1 (Should Have)` | Memory owner | `Planned` |
| **Overdue-review line in `doctor`** | `v0.14` | `P2 (Nice to Have)` | Memory owner | `Planned` |

### Checked Concerns

| Concern | Mark | Evidence or Reason |
| :--- | :--- | :--- |
| Existing `last_verified` field and staleness threshold | `None` | Feature 02 reports stale L0 entries after 90 days; the audit reuses that threshold. |
| Existing near-duplicate scoring | `None` | Feature 01 `FR-04` scores proposals against active entries; the audit reuses the same score for entry pairs. |
| Model-based judgement | `N/A` | The audit is deterministic by design (`NG-01`). |

---

## 2. Problem Statement & Value

### 2.1 Problem
Memory grows by many small saves over time. Nothing looks at the whole store at once: two entries can say opposite things, the same rule can live in two spaces, an entry can point at a superseding entry that no longer exists, and old facts stay in the index with no prompt to re-check them. The user finds out only when an agent acts on the wrong one.

### 2.2 Expected Outcome
- One command lists the likely problems with the entry ids involved, so the user can fix them with the usual review flow.
- The command only reads: no file, Git state or memory changes, and no model is called.
- The same store and the same day give the same report.

---

## 3. Explicit Non-Goals

- **NG-01:** No model or network call; contradiction detection is a keyword heuristic and says "possible".
- **NG-02:** No automatic fix, merge, supersede or delete; the audit only reports.
- **NG-03:** No change to compiled L0, search ranking or what agents see; `review_at` never reaches L0.
- **NG-04:** No audit of pending proposals (they are not active memory). Entries with status `deprecated` or `superseded` are left out of the duplicate, contradiction, stale and review checks; they are only checked for broken references (`FR-04`) and count as valid reference targets.
- **NG-06:** No editing of `review_at` in the web UI; the web UI only keeps the value when it saves an entry (`FR-06`).
- **NG-05:** No new MCP tool.

---

## 4. Functional Requirements

### FR-01: Read-only `audit` command
- `faber-memory audit [--json] [--stale-days <n>] [--strict]` audits the active entries of every space enabled for the current folder's project, plus the project's own entries, as committed in Git HEAD (the same view agents get).
- It writes no file, makes no Git commit, fetch or push, and calls no model.
- Exit code is `0`, also when findings exist. With `--strict` it is `1` when there is at least one finding. A missing or unreadable configuration is an error with exit `1` and the usual setup hint. A space folder that is missing or not a Git repository is skipped, as everywhere else.
- Dates are read as UTC calendar days. Today is the current UTC day.
- `--stale-days` takes a positive whole number (default 90, see `FR-05`); anything else is an error with exit `1`. Other options are an error.

### FR-02: Near-duplicate findings
- Two active entries whose combined summary and body score at least `0.7` in the same similarity score that feature 01 `FR-04` uses are reported as one `duplicate` finding naming both entries (id, space or scope) and the score.
- Two active entries with the same id in different spaces or project are also reported as `duplicate` with reason `same-id`.
- A `same-id` pair is one finding even when its text also scores `0.7` or more: reason `same-id`, with the score of the pair.
- Reasons are exactly `similar-text` or `same-id`. Within a pair, the entries are ordered by space order (as the index lists them, project last), then id. Findings are sorted by score, highest first, then by the ids of the first and second entry.

### FR-03: Possible-contradiction findings
- Two active entries that are not reported as duplicates are reported as one `contradiction` finding when their summaries talk about the same thing and exactly one of the two summaries carries a negation cue.
- A negation cue is, in the lowercased summary, a whole word `never`, `not`, `avoid`, `without` or `stop`, the phrase `no longer`, or a word ending in `n't`.
- "The same thing" means: delete every negation cue (the whole word or phrase, including the whole `...n't` word) from each lowercased summary, take the search words of what is left (feature 09 `FR-03`: filler removed, stemmed), and require `|A ∩ B| / min(|A|, |B|)` of at least `0.4`; the test is false when either set is empty.
- The finding says `possible`, names both entries in the order of `FR-02`, and is sorted by ids; the user decides.

### FR-04: Broken references
- A `broken-reference` finding is reported for an entry of any status (a source), against all loaded entries of any status (the targets), when:
  - its `superseded_by` names an id that no loaded entry has (reason `missing-superseded-by`), or names the entry's own id (reason `self-superseded-by`);
  - its status is `superseded` and `superseded_by` is empty (reason `empty-superseded-by`);
  - its body links to another entry as a bare `<id>.md` or `./<id>.md` target, with an optional `#anchor` that is ignored, and no loaded entry has that id (reason `missing-link`). Ids are matched exactly, case-sensitive.
- Web addresses, pure anchors and paths with a folder part are not checked.
- Findings are sorted by the source entry's space order and id, then by reason.

### FR-05: Stale entries
- An active entry whose `last_verified` date is more than the stale-day limit (default 90, the feature 02 limit) before today is reported as `stale` with its age in days; exactly the limit is not stale.
- `last_verified` counts only when it is a real calendar date written `YYYY-MM-DD`. An entry with no `last_verified`, or one that is not such a date, is not reported as stale.
- Oldest first, then by id.

### FR-06: Optional `review_at`
- An entry may carry `review_at: YYYY-MM-DD` in its frontmatter. It must be a real calendar date (so `2026-02-30` is invalid); an empty value counts as absent; any other value makes the entry invalid, like other bad frontmatter values, and shows under feature 02's schema check.
- An active entry whose `review_at` is today or earlier is reported as `review-overdue` (today itself is due), sorted oldest `review_at` first, then by space order and id.
- The field is kept when the web UI saves an entry and when an approved update rewrites the entry. `review_at` never appears in L0, in search, in search ranking or in compiled output.

### FR-07: Output
- Text output starts with a one-line summary count per kind, then lists findings grouped by kind in this order: `broken-reference`, `duplicate`, `contradiction`, `review-overdue`, `stale`; an empty store or no findings prints one line saying so.
- `--json` prints one object: `schemaVersion` (`1`), `today` (UTC date used), `staleDays`, `entriesChecked` (the number of loaded entries of any status), `pairwiseChecked` (the number of active entries compared pairwise), `pairwiseLimit` (`2000`), `truncated` (`true` when active entries beyond the limit were not compared), `counts` per kind, and `findings`, each with `kind`, `entries` (list of `{id, scope, space?}`), `message` and kind-specific fields (`similarity`, `ageDays`, `reviewAt`, `reason`).
- The kind names are exactly `broken-reference`, `duplicate`, `contradiction`, `review-overdue` and `stale`.
- Order and content are fixed for the same store and day. The text report states when `truncated` is `true`.

### FR-08: Doctor line
- When at least one active entry is due for review, `faber-memory doctor` adds one check, id `review-due`, name `Entries due for review`, with status `PASS`, listing up to five ids oldest first and the count of the rest, and a hint to run `faber-memory audit`. It never changes the overall status or exit code. Without due entries the check is absent.

---

## 5. Primary User / Execution Flow

```mermaid
flowchart TD
    A["faber-memory audit"] --> B{"Configured?"}
    B -->|No| C["Error with setup hint, exit 1"]
    B -->|Yes| D["Read active entries from Git HEAD"]
    D --> E["Run reference, duplicate, contradiction, review and stale checks"]
    E --> F["Print text or JSON report, change nothing"]
```

---

## 6. Edge Cases & Failure Modes

| Condition | Expected System Response |
| :--- | :--- |
| **Empty store** | Report says nothing to audit; exit `0`. |
| **Not inside a project** | Only global spaces are audited. |
| **Entry with invalid frontmatter** | It is not loaded (as everywhere); `doctor` reports it. |
| **Entry only in uncommitted files** | Not audited (HEAD only). |
| **Invalid `--stale-days`** | Error, exit `1`, nothing read. |
| **`review_at` in the future** | Not reported. |
| **Large store** | Pair checks are bounded: only the first 2,000 active entries (by space order then id) are compared pairwise (`pairwiseLimit`); `truncated` and the text report say so if cut. |
| **Corrupt configuration** | Error, exit `1`; nothing is read from memory. |
| **Entry linking itself or a missing target** | Reported as `broken-reference` with its reason. |

---

## 7. Decisions & Rejected Alternatives

| Decision | Rejected option(s) | Reason | Link |
| :--- | :--- | :--- | :--- |
| Keyword heuristic for contradictions | Ask a model to judge pairs | The command must stay deterministic, free and offline (`NG-01`). | private |
| `audit` is a separate command | Fold it into `doctor` | `doctor` checks installation health and is fast; the pair checks cost more and report content, not setup. | private |
| `review_at` overdue is info only in `doctor` | Make it a `WARN` | A due date is a reminder, not a fault; it must not fail `--strict` runs. | private |

---

## 8. Open Questions & Dependencies

| ID | Question / Dependency | Impact | Status |
| :--- | :--- | :--- | :--- |
| **OQ-01** | Duplicate threshold `0.7` and contradiction overlap `40%` are first guesses; tune after use. Default taken: as written. | Noise level | `Open (default taken)` |
| **OQ-02** | Contradiction overlap uses the overlap coefficient (minimum set size), not Jaccard, because summaries differ in length. Default taken. | Noise level | `Open (default taken)` |

---

## 9. Review & Approval Record

> One row per event, appended at the end, never rewritten. **Kind:** `discussion`, `waiver` or `approval`. **Scope:** the requirement and scenario IDs covered, an ID-less item by section and first words, or `whole spec`. **Outcome** of a discussion: `done`, `cap`, `budget`, `stalemate`, `stopped` or `error` (only `done` qualifies); a waiver holds the owner's reason, an approval the approver. **Ledger:** a publishable reference, or `private`. Rules: `rules/documentation-rules.md` §6.

| Date | Kind | Scope | Author model | Reviewer model | Outcome | Ledger |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| 2026-12-24 | discussion | whole spec | claude-sonnet-5-5 (medium) | agy / gemini-4-neon-medium | done | private |
| 2026-12-24 | approval | whole spec | claude-sonnet-5-5 (medium) | — | approved by the two-model discussion; the owner decides at the pull request | private |
| 2026-12-24 | approval | whole spec, including the default thresholds of `OQ-01` and `OQ-02` | — | — | approved by owner | — |
