---
id: feature.17-memory-audit.acceptance_criteria
type: acceptance_criteria
feature: 17-memory-audit
status: approved
last_updated: 2026-12-24
---

# Memory Audit — Acceptance Criteria (BDD)

> **Purpose:** Defines the testable behavioral contract for Memory Audit using atomic **GIVEN / WHEN / THEN** scenarios. Discussions and approvals of these scenarios are recorded in the PRD's **Review & Approval Record** ([prd.md](prd.md)), not here.

---

## 1. Scenario Coverage & Traceability Matrix

| Scenario ID | Requirement | Group | Summary | Status | Evidence |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `MAU-01` | `FR-01` | Happy Path | Audit changes no file and no Git state and exits `0` with findings | `Verified` | `test/v17-memory-audit.test.ts` |
| `MAU-02` | `FR-01` | Error Handling | Missing or corrupt config exits `1` | `Verified` | `test/v17-memory-audit.test.ts` |
| `MAU-20` | `FR-01` | Error Handling | Invalid `--stale-days` and unknown options exit `1` | `Verified` | `test/v17-memory-audit.test.ts` |
| `MAU-03` | `FR-01` | Edge Case | `--strict` exits `1` when findings exist | `Verified` | `test/v17-memory-audit.test.ts` |
| `MAU-21` | `FR-01` | Edge Case | `--strict` exits `0` with no findings | `Verified` | `test/v17-memory-audit.test.ts` |
| `MAU-04` | `FR-02` | Happy Path | Near-duplicate entries across two spaces are reported with a score | `Verified` | `test/v17-memory-audit.test.ts` |
| `MAU-05` | `FR-02` | Edge Case | Same id in two spaces is reported as `same-id` | `Verified` | `test/v17-memory-audit.test.ts` |
| `MAU-06` | `FR-03` | Happy Path | Opposite-polarity entries on one topic are a possible contradiction | `Verified` | `test/v17-memory-audit.test.ts` |
| `MAU-07` | `FR-03` | Edge Case | Same polarity, unrelated topics and duplicates are not contradictions | `Verified` | `test/v17-memory-audit.test.ts` |
| `MAU-08` | `FR-04` | Happy Path | Missing `superseded_by` target, empty superseded link and missing bare link are reported | `Verified` | `test/v17-memory-audit.test.ts` |
| `MAU-09` | `FR-04` | Edge Case | Web links, anchors, folder paths and existing targets are not reported | `Verified` | `test/v17-memory-audit.test.ts` |
| `MAU-10` | `FR-05` | Happy Path | Entry verified long ago is stale; `--stale-days` moves the limit | `Verified` | `test/v17-memory-audit.test.ts` |
| `MAU-11` | `FR-05` | Edge Case | No or invalid `last_verified` is not stale | `Verified` | `test/v17-memory-audit.test.ts` |
| `MAU-12` | `FR-06` | Happy Path | Overdue `review_at` entries are listed oldest first; future ones are not | `Verified` | `test/v17-memory-audit.test.ts` |
| `MAU-13` | `FR-06` | Error Handling | Invalid `review_at` makes the entry invalid | `Verified` | `test/v17-memory-audit.test.ts` (unit and end to end) |
| `MAU-14` | `FR-06` | Compatibility | `review_at` is kept by serialization and absent from L0 | `Verified` | `test/v17-memory-audit.test.ts` |
| `MAU-15` | `FR-07` | Happy Path | `--json` has the documented shape and a stable order | `Verified` | `test/v17-memory-audit.test.ts` |
| `MAU-16` | `FR-07` | Edge Case | Empty store and no-findings text | `Verified` | `test/v17-memory-audit.test.ts` |
| `MAU-17` | `FR-08` | Happy Path | `doctor` lists due entries as `PASS` without changing exit code | `Verified` | `test/v17-memory-audit.test.ts` |
| `MAU-18` | `FR-08` | Edge Case | No due entries: no doctor check | `Verified` | `test/v17-memory-audit.test.ts` |
| `MAU-19` | `FR-01`, `NG-04` | Edge Case | Superseded and deprecated entries are not compared; uncommitted files are not audited | `Verified` | `test/v17-memory-audit.test.ts` |
| `MAU-22` | `FR-05`, `FR-06` | Edge Case | Exact boundaries: age equal to the limit is not stale; `review_at` today is due | `Verified` | `test/v17-memory-audit.test.ts` |
| `MAU-23` | `FR-04` | Edge Case | Self `superseded_by`, `<id>.md#anchor` links and case differences | `Verified` | `test/v17-memory-audit.test.ts` |
| `MAU-24` | `FR-06` | Edge Case | Empty `review_at` is absent; `2026-02-30` is invalid | `Verified` | `test/v17-memory-audit.test.ts` |
| `MAU-25` | `FR-07`, `§6` | Edge Case | More than 2,000 active entries: pair checks are cut and `truncated` is `true` | `Verified` | `test/v17-memory-audit.test.ts` |
| `MAU-26` | `FR-06` | Compatibility | The web UI save keeps `review_at`; search results do not use it | `Pending` | `partial: test/v17-memory-audit.test.ts` (serialization, approved update, search; the web save path is a one-line pass-through, not run) |
| `MAU-27` | `FR-08` | Edge Case | `doctor` lists at most five due ids, counts the rest and gives the audit hint | `Verified` | `test/v17-memory-audit.test.ts` |

---

## 2. Detailed BDD Scenarios

### Group A: Core Behavior (Happy Path)

#### Scenario MAU-01: Read-only
- **GIVEN:** a configured store with committed entries that have findings
- **WHEN:** `faber-memory audit` runs
- **THEN:** it prints the findings, exits `0`, and every memory file, the Git HEAD of each root and the Git status are identical before and after

#### Scenario MAU-04: Near-duplicates
- **GIVEN:** two active entries in two spaces with almost the same summary and body
- **WHEN:** `audit --json` runs
- **THEN:** one `duplicate` finding names both entries with a `similarity` of at least `0.7`

#### Scenario MAU-06: Possible contradiction
- **GIVEN:** an active entry "Always use tabs for indentation" and another "Never use tabs for indentation"
- **WHEN:** `audit --json` runs
- **THEN:** one `contradiction` finding names both entries

#### Scenario MAU-08: Broken references
- **GIVEN:** an entry whose `superseded_by` names a missing id, a `superseded` entry with no `superseded_by`, and an entry linking `[x](gone.md)` with no entry `gone`
- **WHEN:** `audit --json` runs
- **THEN:** three `broken-reference` findings are reported, each with its reason

#### Scenario MAU-10: Stale
- **GIVEN:** an active entry with `last_verified: 2000-01-01` and one verified today
- **WHEN:** `audit --json` runs, then `audit --json --stale-days 100000` runs
- **THEN:** the first run reports one `stale` finding with `ageDays`; the second reports none

#### Scenario MAU-12: Review due
- **GIVEN:** entries with `review_at` 2001-01-01, 2000-06-01 and 2999-01-01
- **WHEN:** `audit --json` runs
- **THEN:** two `review-overdue` findings are listed, 2000-06-01 first; the 2999 entry is not listed

#### Scenario MAU-15: JSON shape
- **GIVEN:** a store with findings of every kind
- **WHEN:** `audit --json` runs twice
- **THEN:** both outputs are identical, with `schemaVersion` `1`, `today`, `staleDays`, `entriesChecked`, `counts` and `findings` ordered by kind as in `FR-07`

#### Scenario MAU-17: Doctor line
- **GIVEN:** an otherwise healthy store with one entry whose `review_at` is past
- **WHEN:** `doctor --json` runs
- **THEN:** the check `Entries due for review` is `PASS`, names the entry, the overall status and exit code are unchanged

### Group B: Boundary & Edge Cases

#### Scenario MAU-03: Strict with findings
- **GIVEN:** a store with at least one finding
- **WHEN:** `audit --strict` runs
- **THEN:** exit `1`

#### Scenario MAU-21: Strict without findings
- **GIVEN:** a store without findings
- **WHEN:** `audit --strict` runs
- **THEN:** exit `0`

#### Scenario MAU-05: Same id
- **GIVEN:** active entries with the same id in two spaces whose text differs
- **WHEN:** `audit --json` runs
- **THEN:** a `duplicate` finding with reason `same-id` is reported

#### Scenario MAU-07: No false contradiction
- **GIVEN:** two entries that both say "never", two entries on unrelated topics where one says "never", and two duplicates with opposite polarity
- **WHEN:** `audit --json` runs
- **THEN:** no `contradiction` finding is reported for them

#### Scenario MAU-09: Unchecked links
- **GIVEN:** an entry linking a web address, `#anchor`, `docs/gone.md` and an existing `<id>.md`
- **WHEN:** `audit --json` runs
- **THEN:** no `broken-reference` finding is reported

#### Scenario MAU-11: Unknown verification
- **GIVEN:** an entry with no `last_verified` and one with `last_verified: soon`
- **WHEN:** `audit --json` runs
- **THEN:** neither is `stale`

#### Scenario MAU-14: Field kept, never in L0
- **GIVEN:** an entry with `review_at`
- **WHEN:** it is serialized and the index is compiled
- **THEN:** the serialized file keeps `review_at`; compiled `MEMORY.md` does not contain the date

#### Scenario MAU-16: Empty store
- **GIVEN:** a configured store with no entries
- **WHEN:** `audit` runs, with and without `--json`
- **THEN:** text says nothing to audit; JSON has `entriesChecked` `0` and no findings; exit `0`

#### Scenario MAU-18: No due entries
- **GIVEN:** entries with only future or no `review_at`
- **WHEN:** `doctor --json` runs
- **THEN:** no `Entries due for review` check is present

#### Scenario MAU-19: Only active, committed entries
- **GIVEN:** a duplicate pair where one entry is `superseded`, another pair where one file is uncommitted
- **WHEN:** `audit --json` runs
- **THEN:** neither pair is reported, and the `superseded` entry with a missing `superseded_by` target is still reported as `broken-reference`

### Group C: Validation & Error Handling

#### Scenario MAU-02: Configuration errors
- **GIVEN:** no configuration, or a corrupt configuration file
- **WHEN:** `audit` runs
- **THEN:** it prints a clear error, exits `1` and changes nothing

#### Scenario MAU-20: Option errors
- **GIVEN:** a configured store
- **WHEN:** `audit --stale-days 0` runs, and `audit --nope` runs
- **THEN:** each prints a clear error, exits `1` and changes nothing

#### Scenario MAU-13: Invalid `review_at`
- **GIVEN:** an entry with `review_at: 2026-13-45` or `review_at: tomorrow`
- **WHEN:** the store is loaded by `audit` or `doctor`
- **THEN:** the entry is not loaded and `doctor`'s schema check names it with the invalid value

#### Scenario MAU-22: Boundaries
- **GIVEN:** an entry verified exactly the limit's number of days ago and one verified one day earlier than that, and an entry with `review_at` today
- **WHEN:** `audit --json` runs
- **THEN:** only the second entry is `stale` and the `review_at` entry is `review-overdue`

#### Scenario MAU-23: Reference edge cases
- **GIVEN:** an entry whose `superseded_by` is its own id, an entry linking `[x](other.md#part)` where `other` exists, and one linking `[x](Other.md)`
- **WHEN:** `audit --json` runs
- **THEN:** the first is `self-superseded-by`, the second is not reported and the third is `missing-link`

#### Scenario MAU-24: Empty and impossible dates
- **GIVEN:** an entry with `review_at:` empty and one with `review_at: 2026-02-30`
- **WHEN:** the store is loaded
- **THEN:** the first loads with no review date and the second is invalid

#### Scenario MAU-25: Pair limit
- **GIVEN:** more than 2,000 active entries
- **WHEN:** `audit --json` runs
- **THEN:** `pairwiseChecked` is `2000`, `pairwiseLimit` is `2000`, `truncated` is `true` and the text report says so

#### Scenario MAU-26: Web save and search
- **GIVEN:** an entry with `review_at`
- **WHEN:** the web UI saves it, and a search runs for its date
- **THEN:** the saved file still has `review_at`, and the search does not match on it

#### Scenario MAU-27: Doctor with many due entries
- **GIVEN:** seven active entries with past `review_at`
- **WHEN:** `doctor --json` runs
- **THEN:** the check `review-due` lists five ids oldest first, says two more, and hints at `faber-memory audit`
