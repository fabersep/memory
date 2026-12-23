---
id: feature.17-memory-audit.prd
type: prd
feature: 17-memory-audit
status: draft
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
- **NG-04:** No audit of pending proposals (they are not active memory) or of entries with status `deprecated` or `superseded`, except as targets of references.
- **NG-05:** No new MCP tool.

---

## 4. Functional Requirements

### FR-01: Read-only `audit` command
- `faber-memory audit [--json] [--stale-days <n>] [--strict]` audits the active entries of every space enabled for the current folder's project, plus the project's own entries, as committed in Git HEAD (the same view agents get).
- It writes no file, makes no Git commit, fetch or push, and calls no model.
- Exit code is `0`, also when findings exist. With `--strict` it is `1` when there is at least one finding. A missing configuration is an error with exit `1` and the usual setup hint.
- `--stale-days` takes a positive whole number (default 90, see `FR-05`); anything else is an error with exit `1`. Other options are an error.

### FR-02: Near-duplicate findings
- Two active entries whose combined summary and body score at least `0.7` in the same similarity score that feature 01 `FR-04` uses are reported as one `duplicate` finding naming both entries (id, space or scope) and the score.
- Two active entries with the same id in different spaces or project are also reported as `duplicate` with reason `same-id`.
- Findings are sorted by score, highest first, then by ids.

### FR-03: Possible-contradiction findings
- Two active entries that are not reported as duplicates are reported as one `contradiction` finding when their summaries talk about the same thing (share at least 40% of their search words) and exactly one of the two summaries carries a negation cue (`never`, `not`, `n't`, `avoid`, `no longer`, `without`, `stop`).
- The negation words are not counted as shared words.
- The finding says `possible` and names both entries; the user decides.

### FR-04: Broken references
- A `broken-reference` finding is reported for an entry of any status when:
  - its `superseded_by` names an id that no loaded entry has;
  - its status is `superseded` and `superseded_by` is empty;
  - its body links to another entry as a bare `<id>.md` or `./<id>.md` target and no loaded entry has that id.
- Web addresses, anchors and paths with a folder part are not checked.

### FR-05: Stale entries
- An active entry whose `last_verified` date is more than the stale-day limit (default 90, the feature 02 limit) before today is reported as `stale` with its age in days.
- An entry with no `last_verified`, or one that is not a valid date, is not reported as stale.
- Oldest first, then by id.

### FR-06: Optional `review_at`
- An entry may carry `review_at: YYYY-MM-DD` in its frontmatter. It must be a real calendar date; any other value makes the entry invalid, like other bad frontmatter values, and shows under feature 02's schema check.
- An active entry whose `review_at` is today or earlier is reported as `review-overdue`, sorted oldest `review_at` first, then by id.
- The field is kept when the web UI saves an entry. `review_at` never appears in L0, in search results' ranking or in compiled output.

### FR-07: Output
- Text output starts with a one-line summary count per kind, then lists findings grouped by kind in this order: `broken-reference`, `duplicate`, `contradiction`, `review-overdue`, `stale`; an empty store or no findings prints one line saying so.
- `--json` prints one object: `schemaVersion` (`1`), `today` (UTC date used), `staleDays`, `entriesChecked`, `counts` per kind, and `findings`, each with `kind`, `entries` (list of `{id, scope, space?}`), `message` and kind-specific fields (`similarity`, `ageDays`, `reviewAt`, `reason`).
- Order and content are fixed for the same store and day.

### FR-08: Doctor line
- When at least one active entry is due for review, `faber-memory doctor` adds one check `Entries due for review` with status `PASS`, listing up to five ids oldest first and the count of the rest, and a hint to run `faber-memory audit`. It never changes the overall status or exit code. Without due entries the check is absent.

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
| **Large store** | Pair checks are bounded: only the first 2,000 active entries (by space order then id) are compared pairwise, and the report says so if cut. |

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

---

## 9. Review & Approval Record

> One row per event, appended at the end, never rewritten. **Kind:** `discussion`, `waiver` or `approval`. **Scope:** the requirement and scenario IDs covered, an ID-less item by section and first words, or `whole spec`. **Outcome** of a discussion: `done`, `cap`, `budget`, `stalemate`, `stopped` or `error` (only `done` qualifies); a waiver holds the owner's reason, an approval the approver. **Ledger:** a publishable reference, or `private`. Rules: `rules/documentation-rules.md` §6.

| Date | Kind | Scope | Author model | Reviewer model | Outcome | Ledger |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
