---
id: feature.progressive-l0-expansion.acceptance_criteria
type: acceptance_criteria
feature: progressive-l0-expansion
status: approved
last_updated: 2026-12-07
---

# FaberSEP Memory: Progressive Full-Body L0 Expansion — Acceptance Criteria (BDD)

> **Purpose:** Defines the testable behavioral contract for progressive full-body L0 expansion using atomic **GIVEN / WHEN / THEN** scenarios. Discussions and approvals of these scenarios are recorded in the PRD's **Review & Approval Record** ([prd.md](prd.md)), not here.

---

## 1. Scenario Coverage & Traceability Matrix

| Scenario ID | Requirement | Group | Summary | Status |
| :--- | :--- | :--- | :--- | :--- |
| `PLE-01` | `FR-01` | Happy Path | A small store shows every entry whole | `Pending` |
| `PLE-02` | `FR-01` | Edge Case | Entries set to stay out remain out | `Pending` |
| `PLE-03` | `FR-01` | Happy Path | The project index expands against its own budget | `Pending` |
| `PLE-04` | `FR-01` | Edge Case | An overflowing store is unchanged | `Pending` |
| `PLE-05` | `FR-02` | Happy Path | A store just over the whole-entry size shows most entries whole | `Pending` |
| `PLE-06` | `FR-02` | Edge Case | A long entry stays one line and later entries can still be whole | `Pending` |
| `PLE-07` | `FR-02` | Happy Path | The same store compiles to the same bytes | `Pending` |
| `PLE-08` | `FR-02` | Edge Case | Adding one entry does not turn all whole entries back into lines | `Pending` |
| `PLE-09` | `FR-02` | Edge Case | The index never exceeds the budget | `Pending` |
| `PLE-10` | `FR-03` | Happy Path | A whole entry has the same form as a pinned whole entry | `Pending` |
| `PLE-11` | `FR-03` | Edge Case | A mixed index adds no new line | `Pending` |
| `PLE-12` | `FR-04` | Happy Path | Expansion off gives the previous output | `Pending` |
| `PLE-13` | `FR-04` | Happy Path | Compile reports the whole-entry count | `Pending` |
| `PLE-14` | `FR-04` | Error Handling | Doctor warns about an invalid setting | `Pending` |
| `PLE-15` | `FR-05` | Error Handling | Pinned entries over budget still stop the compile | `Pending` |
| `PLE-16` | `FR-05` | Happy Path | A whole entry counts as shown for direct save | `Pending` |
| `PLE-17` | `FR-04` | Error Handling | Compile uses the default for an invalid setting | `Pending` |
| `PLE-18` | `FR-04` | Happy Path | Compile reports the whole-entry count for the project index | `Pending` |
| `PLE-19` | `FR-05` | Edge Case | The 80% warning ignores whole entries | `Pending` |
| `PLE-21` | `FR-04` | Edge Case | Compile outside a project reports only the global count | `Pending` |
| `PLE-20` | `FR-05` | Happy Path | A fitting store with expansion on and nothing expanded keeps the flat bytes | `Pending` |

---

## 2. BDD Authoring Rules

1. **Behavior Over Implementation:** Describe observable user, CLI, API, or agent outcomes — never internal variable names, private functions, or class internals.
2. **Atomic Scenarios:** Each scenario verifies **one** concrete outcome. Split multi-step workflows into separate scenarios.
3. **Observable Assertions:** Replace vague assertions (*"works properly"*) with concrete results (*"exits with status 0 and outputs a valid JSON report containing..."*).

---

## 3. Detailed BDD Scenarios

### Group A: Core Behavior (Happy Path)

#### Scenario PLE-01: A small store shows every entry whole
- **GIVEN:** expansion on and 20 one-line entries whose whole texts together fit the 1,500-token budget
- **WHEN:** the global index is compiled
- **THEN:** every entry appears with its heading and body, and no entry appears as a summary line

#### Scenario PLE-03: The project index expands against its own budget
- **GIVEN:** expansion on and a project with a space enabled in it whose few entries fit whole
- **WHEN:** the project index is compiled
- **THEN:** those entries appear whole in the project index

#### Scenario PLE-05: A store just over the whole-entry size shows most entries whole
- **GIVEN:** expansion on, a 1,500-token budget, and 21 entries in one space whose whole texts are each 74 estimated tokens and whose summary lines are each 15
- **WHEN:** the global index is compiled
- **THEN:** the first 20 entries by identifier appear whole and the last appears as a summary line

#### Scenario PLE-07: The same store compiles to the same bytes
- **GIVEN:** expansion on and an unchanged store and budget
- **WHEN:** the global index is compiled twice
- **THEN:** both outputs are byte-identical

#### Scenario PLE-10: A whole entry has the same form as a pinned whole entry
- **GIVEN:** expansion on, an entry that is expanded, and the same entry set to `l0: body` in a second store
- **WHEN:** both global indexes are compiled
- **THEN:** the entry's text in both indexes is identical

#### Scenario PLE-12: Expansion off gives the previous output
- **GIVEN:** expansion turned off and a store that fits
- **WHEN:** the global index is compiled
- **THEN:** the output is byte-identical to the flat output without this feature

#### Scenario PLE-13: Compile reports the whole-entry count
- **GIVEN:** expansion on and a store where 19 of 21 entries fit whole
- **WHEN:** the user runs `faber-memory compile`
- **THEN:** its summary says 19 entries were shown whole in the global index

#### Scenario PLE-18: Compile reports the whole-entry count for the project index
- **GIVEN:** expansion on and a project with a space enabled in it whose 3 entries fit whole
- **WHEN:** the user runs `faber-memory compile` in that project
- **THEN:** its summary says 3 entries were shown whole in the project index

#### Scenario PLE-21: Compile outside a project reports only the global count
- **GIVEN:** expansion on and a folder that is not a project
- **WHEN:** the user runs `faber-memory compile` there
- **THEN:** its summary gives the whole-entry count for the global index and none for any project index

#### Scenario PLE-20: A fitting store with expansion on and nothing expanded keeps the flat bytes
- **GIVEN:** expansion on and a store whose summary lines fit but leave no room for any whole entry
- **WHEN:** the global index is compiled
- **THEN:** the output is byte-identical to the flat output with expansion off

#### Scenario PLE-16: A whole entry counts as shown for direct save
- **GIVEN:** expansion on and a dictated personal memory that fits the index whole
- **WHEN:** it is saved directly
- **THEN:** the save is reported as shown in the index, as for a summary line today

### Group B: Boundary & Edge Cases

#### Scenario PLE-02: Entries set to stay out remain out
- **GIVEN:** expansion on and an entry set to `l0: none` in a small store
- **WHEN:** the global index is compiled
- **THEN:** that entry appears neither whole nor as a summary line

#### Scenario PLE-04: An overflowing store is unchanged
- **GIVEN:** expansion on and a store whose summary lines do not all fit the budget
- **WHEN:** the global index is compiled
- **THEN:** the output is byte-identical to the output with expansion off

#### Scenario PLE-06: A long entry stays one line and later entries can still be whole
- **GIVEN:** expansion on, a first entry in index order whose whole text exceeds what is left of the budget, and shorter later entries that fit
- **WHEN:** the global index is compiled
- **THEN:** the long entry appears as a summary line and the later entries appear whole

#### Scenario PLE-08: Adding one entry does not turn all whole entries back into lines
- **GIVEN:** expansion on, a 1,500-token budget, and 20 entries in one space, each 74 estimated tokens whole and 15 as a summary line, all shown whole
- **WHEN:** one more entry of the same sizes is added and the index is compiled
- **THEN:** 20 of the 21 entries appear whole

#### Scenario PLE-09: The index never exceeds the budget
- **GIVEN:** expansion on and stores of 1 to 30 entries of mixed sizes on the flat path
- **WHEN:** each global index is compiled
- **THEN:** in each output the estimated tokens of the entry texts (pinned entries, summary lines and whole entries) are at or under the budget

#### Scenario PLE-11: A mixed index adds no new line
- **GIVEN:** expansion on and a store where some entries are whole and some are summary lines
- **WHEN:** the global index is compiled
- **THEN:** every line of the output is a heading, the generated-file comment, the title, the precedence line, a whole entry's text or a summary line

#### Scenario PLE-19: The 80% warning ignores whole entries
- **GIVEN:** expansion on, no tree, and summary lines at 50% of the budget that expand to fill it
- **WHEN:** the user runs `faber-memory compile`
- **THEN:** no nearly-full warning is printed

### Group C: Validation & Error Handling

#### Scenario PLE-14: Doctor warns about an invalid setting
- **GIVEN:** the expansion setting holds a value that is not on or off
- **WHEN:** the user runs `faber-memory doctor`
- **THEN:** it prints a warning naming the setting

#### Scenario PLE-17: Compile uses the default for an invalid setting
- **GIVEN:** the expansion setting holds a value that is not on or off
- **WHEN:** the user runs `faber-memory compile`
- **THEN:** it exits with status 0 and the index matches the index for the default setting

#### Scenario PLE-15: Pinned entries over budget still stop the compile
- **GIVEN:** expansion on and pinned entries whose whole texts exceed the budget
- **WHEN:** the global index is compiled
- **THEN:** the compile stops with today's over-budget message listing the largest pinned entries
