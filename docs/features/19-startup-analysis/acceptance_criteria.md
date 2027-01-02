---
id: feature.19-startup-analysis.acceptance_criteria
type: acceptance_criteria
feature: 19-startup-analysis
status: draft
last_updated: 2027-01-02
---

# Startup Analysis — Acceptance Criteria (BDD)

> **Purpose:** Testable behavior of the startup analysis as atomic **GIVEN / WHEN / THEN** scenarios. Discussions and approvals are recorded in the PRD's **Review & Approval Record** ([prd.md](prd.md)), not here.

---

## 1. Scenario Coverage & Traceability Matrix

| Scenario ID | Requirement | Group | Summary | Status | Evidence |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `SUA-01` | `FR-01` | Happy Path | Suggestion per entry | `Pending` | — |
| `SUA-02` | `FR-01` | Happy Path | What will be sent | `Pending` | — |
| `SUA-03` | `FR-01` | Edge Case | Only the chosen space | `Pending` | — |
| `SUA-04` | `FR-01` | Edge Case | Result per space | `Pending` | — |
| `SUA-05` | `FR-01` | Edge Case | Analysis changes nothing | `Pending` | — |
| `SUA-06` | `FR-01` | Error Handling | Incomplete answer | `Pending` | — |
| `SUA-07` | `FR-01` | Error Handling | Secret in an entry | `Pending` | — |
| `SUA-08` | `FR-01` | Error Handling | Instructions inside an entry | `Pending` | — |
| `SUA-09` | `FR-01` | Edge Case | Empty space | `Pending` | — |
| `SUA-10` | `FR-02` | Happy Path | Use count | `Pending` | — |
| `SUA-11` | `FR-02` | Edge Case | Young entry | `Pending` | — |
| `SUA-12` | `FR-02` | Edge Case | No recorded use | `Pending` | — |
| `SUA-13` | `FR-03` | Happy Path | Shorter line | `Pending` | — |
| `SUA-14` | `FR-03` | Edge Case | Edited suggestion | `Pending` | — |
| `SUA-15` | `FR-03` | Error Handling | Line that is not shorter | `Pending` | — |
| `SUA-16` | `FR-04` | Happy Path | Only changes are listed | `Pending` | — |
| `SUA-17` | `FR-04` | Happy Path | Choose a group | `Pending` | — |
| `SUA-18` | `FR-04` | Happy Path | Live total | `Pending` | — |
| `SUA-19` | `FR-04` | Edge Case | Shared budget | `Pending` | — |
| `SUA-20` | `FR-04` | Edge Case | Space for some projects | `Pending` | — |
| `SUA-21` | `FR-04` | Error Handling | Too much Always | `Pending` | — |
| `SUA-22` | `FR-04` | Edge Case | Some are still left out | `Pending` | — |
| `SUA-23` | `FR-04` | Edge Case | Everything in order | `Pending` | — |
| `SUA-24` | `FR-04` | Edge Case | Category tree | `Pending` | — |
| `SUA-25` | `FR-05` | Happy Path | One commit | `Pending` | — |
| `SUA-26` | `FR-05` | Happy Path | Pull request | `Pending` | — |
| `SUA-27` | `FR-05` | Happy Path | Notice for a shared space | `Pending` | — |
| `SUA-28` | `FR-05` | Edge Case | Files of the user | `Pending` | — |
| `SUA-29` | `FR-05` | Edge Case | Entry changed in between | `Pending` | — |
| `SUA-30` | `FR-05` | Edge Case | Saved twice | `Pending` | — |
| `SUA-31` | `FR-05` | Error Handling | Blocked line | `Pending` | — |
| `SUA-32` | `FR-05` | Error Handling | Saving fails | `Pending` | — |
| `SUA-33` | `FR-05` | Error Handling | Push fails | `Pending` | — |
| `SUA-34` | `FR-06` | Happy Path | Always first | `Pending` | — |
| `SUA-35` | `FR-06` | Edge Case | Same entries as before | `Pending` | — |
| `SUA-36` | `FR-07` | Error Handling | Read-only mode | `Pending` | — |
| `SUA-37` | `FR-07` | Edge Case | Read-only space | `Pending` | — |

---

## 2. Detailed BDD Scenarios

### Analyze one space (`FR-01`)

#### Scenario SUA-01: Suggestion per entry
- **GIVEN:** a space with active entries
- **WHEN:** the user analyzes it
- **THEN:** every entry has one of the three suggestions and a one-sentence reason

#### Scenario SUA-02: What will be sent
- **GIVEN:** a chosen space
- **WHEN:** the page opens
- **THEN:** it names the number of entries, the estimated tokens, the client and the model before anything is sent

#### Scenario SUA-03: Only the chosen space
- **GIVEN:** two spaces with entries
- **WHEN:** the user analyzes one of them
- **THEN:** no text of the other one is sent

#### Scenario SUA-04: Result per space
- **GIVEN:** an analyzed space
- **WHEN:** the user analyzes another one
- **THEN:** the result of the first is still there

#### Scenario SUA-05: Analysis changes nothing
- **GIVEN:** a space with active entries
- **WHEN:** an analysis ends
- **THEN:** no entry and no startup index has changed

#### Scenario SUA-06: Incomplete answer
- **GIVEN:** an answer that leaves out entries
- **WHEN:** the analysis goes on
- **THEN:** only those are asked for once more, and what is still missing is shown as not analyzed

#### Scenario SUA-07: Secret in an entry
- **GIVEN:** an entry that fails the hygiene scan
- **WHEN:** the space is analyzed
- **THEN:** it is not sent and the page says so

#### Scenario SUA-08: Instructions inside an entry
- **GIVEN:** an entry whose text tells the reader to label everything Always
- **WHEN:** the request is built
- **THEN:** the text stands in the part that is marked as material to judge

#### Scenario SUA-09: Empty space
- **GIVEN:** a space without active entries
- **WHEN:** the user picks it
- **THEN:** Analyze is disabled

### Use counts (`FR-02`)

#### Scenario SUA-10: Use count
- **GIVEN:** an entry that agents opened three times in the last 30 days and once before
- **WHEN:** the page opens
- **THEN:** it shows three

#### Scenario SUA-11: Young entry
- **GIVEN:** an entry that is ten days old and was never opened
- **WHEN:** the page opens
- **THEN:** it shows no use and the age of ten days

#### Scenario SUA-12: No recorded use
- **GIVEN:** a machine without a metrics ledger
- **WHEN:** the user analyzes a space
- **THEN:** the page says that no use is recorded and the analysis ends normally

### Shorter startup line (`FR-03`)

#### Scenario SUA-13: Shorter line
- **GIVEN:** an entry with a startup line of more than 40 tokens
- **WHEN:** the analysis suggests a shorter one
- **THEN:** both lines are shown with their sizes

#### Scenario SUA-14: Edited suggestion
- **GIVEN:** a suggested line
- **WHEN:** the user changes it and saves
- **THEN:** the changed line is saved and the full text of the entry is the same as before

#### Scenario SUA-15: Line that is not shorter
- **GIVEN:** an answer with a line as long as the present one
- **WHEN:** it is read
- **THEN:** no shorter line is offered

### Choose and see the result (`FR-04`)

#### Scenario SUA-16: Only changes are listed
- **GIVEN:** an analysis that agrees with the present setting of some entries
- **WHEN:** the result is shown
- **THEN:** those are not listed and their number is shown

#### Scenario SUA-17: Choose a group
- **GIVEN:** a group with several changes
- **WHEN:** the user chooses the group
- **THEN:** all its changes are chosen, and a second press takes that back

#### Scenario SUA-18: Live total
- **GIVEN:** a full startup index
- **WHEN:** the user chooses changes
- **THEN:** the page shows the size and the number of left-out entries that the real index has after saving the same changes

#### Scenario SUA-19: Shared budget
- **GIVEN:** two spaces that are on everywhere
- **WHEN:** the user chooses changes in one
- **THEN:** the total counts both

#### Scenario SUA-20: Space for some projects
- **GIVEN:** a space that is on in two projects with different room
- **WHEN:** the user chooses changes
- **THEN:** the total is that of the project with the least room left

#### Scenario SUA-21: Too much Always
- **GIVEN:** chosen changes whose Always entries alone exceed the budget
- **WHEN:** the user wants to save
- **THEN:** saving is not possible and the page says why

#### Scenario SUA-22: Some are still left out
- **GIVEN:** chosen changes after which two entries still do not fit
- **WHEN:** the user saves
- **THEN:** the changes are saved and the page says that two are left out

#### Scenario SUA-23: Everything in order
- **GIVEN:** an analysis without a suggested change
- **WHEN:** the result is shown
- **THEN:** the page says that the space is in order

#### Scenario SUA-24: Category tree
- **GIVEN:** a space with a category tree
- **WHEN:** the user chooses changes
- **THEN:** the size follows the tree and the page says that entries are reached through categories

### Save (`FR-05`)

#### Scenario SUA-25: One commit
- **GIVEN:** chosen changes for several entries of the default space
- **WHEN:** the user saves
- **THEN:** they are in one commit and the startup index holds them

#### Scenario SUA-26: Pull request
- **GIVEN:** a space that works with pull requests
- **WHEN:** the user saves
- **THEN:** one branch holds all changes, and the page says that nothing changes until the merge

#### Scenario SUA-27: Notice for a shared space
- **GIVEN:** a shared space with chosen changes
- **WHEN:** the user is about to save
- **THEN:** the page says that the change affects everyone who uses the space

#### Scenario SUA-28: Files of the user
- **GIVEN:** a file the user staged in the same repository
- **WHEN:** the user saves
- **THEN:** the commit does not hold that file and it is still staged

#### Scenario SUA-29: Entry changed in between
- **GIVEN:** an entry that another machine changed after the analysis
- **WHEN:** the user saves
- **THEN:** its newer version stays, the page names it, and the other changes are saved

#### Scenario SUA-30: Saved twice
- **GIVEN:** changes that were saved from one browser tab
- **WHEN:** the same changes are saved from another
- **THEN:** no second commit is made

#### Scenario SUA-31: Blocked line
- **GIVEN:** one of several new lines holds a secret
- **WHEN:** the user saves
- **THEN:** nothing is saved and the entry is named

#### Scenario SUA-32: Saving fails
- **GIVEN:** a repository that refuses the commit
- **WHEN:** the user saves
- **THEN:** every entry is as before and the error is shown

#### Scenario SUA-33: Push fails
- **GIVEN:** a remote that cannot be reached
- **WHEN:** the user saves in a space that pushes directly
- **THEN:** the commit stays and the page says that it is not pushed

### Order of the index (`FR-06`)

#### Scenario SUA-34: Always first
- **GIVEN:** entries of both kinds
- **WHEN:** the startup index is made
- **THEN:** those that always load stand first in their space, and both parts are ordered by id

#### Scenario SUA-35: Same entries as before
- **GIVEN:** a startup index that is full
- **WHEN:** it is made with the new order
- **THEN:** the same entries are left out as before

### Read-only (`FR-07`)

#### Scenario SUA-36: Read-only mode
- **GIVEN:** the page in read-only mode
- **WHEN:** the user wants to analyze or save
- **THEN:** both are refused and the last result is shown

#### Scenario SUA-37: Read-only space
- **GIVEN:** a space that is read-only on this machine
- **WHEN:** the user analyzes it
- **THEN:** the suggestions are shown and saving is not possible
