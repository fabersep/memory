---
id: feature.18-pending-review-analysis.acceptance_criteria
type: acceptance_criteria
feature: 18-pending-review-analysis
status: approved
last_updated: 2027-01-02
---

# Pending Review Analysis and Model Settings — Acceptance Criteria (BDD)

> **Purpose:** Testable behavior of the pending review analysis and the model settings as atomic **GIVEN / WHEN / THEN** scenarios. Discussions and approvals are recorded in the PRD's **Review & Approval Record** ([prd.md](prd.md)), not here.

---

## 1. Scenario Coverage & Traceability Matrix

Tests are in `test/v19-pending-analysis.test.ts` and carry the scenario id in their name.

| Scenario ID | Requirement | Summary | Status | Evidence |
| :--- | :--- | :--- | :--- | :--- |
| `PRA-01` | `FR-01` | Same id, summary and text | `Verified` | test `PRA-01` |
| `PRA-02` | `FR-01` | Two updates of one entry | `Verified` | test `PRA-02` |
| `PRA-03` | `FR-01` | Entry changed since | `Verified` | test `PRA-03` |
| `PRA-04` | `FR-01` | Retired and missing entries | `Verified` | test `PRA-04` |
| `PRA-05` | `FR-01` | New entry with a used id | `Verified` | test `PRA-05` |
| `PRA-06` | `FR-01` | Much shorter update | `Verified` | test `PRA-06` |
| `PRA-07` | `FR-01` | Project folder missing | `Verified` | test `PRA-07` |
| `PRA-08` | `FR-03` | Offer per group | `Verified` | test `PRA-08` |
| `PRA-09` | `FR-03` | Marks before labels | `Verified` | test `PRA-09` |
| `PRA-10` | `FR-03` | Dictated proposal | `Verified` | test `PRA-10` |
| `PRA-11` | `FR-02`, `NG-01` | Analysis only suggests | `Verified` | test `PRA-11` |
| `PRA-12` | `FR-02` | Incomplete answer | `Verified` | test `PRA-12` |
| `PRA-13` | `FR-02` | Unusable answer | `Verified` | test `PRA-13` |
| `PRA-14` | `FR-02` | Failure in a later group | `Verified` | test `PRA-14` |
| `PRA-15` | `FR-02` | Very long queue | `Verified` | test `PRA-15` |
| `PRA-16` | `FR-02`, `FR-04` | Changed proposal | `Verified` | test `PRA-16` |
| `PRA-17` | `FR-02` | Large memory | `Verified` | test `PRA-17` |
| `PRA-18` | `FR-05`, `FR-06` | Language and material | `Verified` | test `PRA-18` |
| `PRA-19` | `FR-06` | Hygiene scan | `Verified` | test `PRA-19` |
| `PRA-20` | `FR-05`, `FR-06` | Values reach the client | `Verified` | test `PRA-20` |
| `PRA-21` | `FR-05` | Defaults | `Verified` | test `PRA-21` |
| `PRA-22` | `FR-05` | Settings are checked | `Verified` | test `PRA-22` |
| `PRA-23` | `FR-02` | One at a time | `Verified` | test `PRA-23, PRA-24` |
| `PRA-24` | `FR-02` | Result is kept | `Verified` | test `PRA-23, PRA-24` |
| `PRA-25` | `FR-02` | Stop | `Verified` | test `PRA-25` |
| `PRA-26` | `FR-07` | Read-only mode | `Verified` | test `PRA-26` |
| `PRA-27` | `FR-05` | Test | `Verified` | test `PRA-27` |
| `PRA-28` | `FR-02` | Broken saved result | `Verified` | test `PRA-28` |
| `PRA-29` | `FR-04` | Grouped view | `Verified` | manual run in a browser on a queue of 31 proposals, 2026-12-25 |
| `PRA-30` | `FR-03` | Only approved ones are saved | `Verified` | test `PRA-30` |
| `PRA-31` | `FR-04` | Use this version | `Verified` | manual run in a browser on a queue of 31 proposals, 2026-12-25 |
| `PRA-32` | `FR-03` | Approve all | `Verified` | manual run in a browser on a queue of 31 proposals, 2026-12-25 |
| `PRA-33` | `FR-05` | Live model list | `Verified` | test `PRA-33, PRA-34` |
| `PRA-34` | `FR-05` | No live list | `Verified` | test `PRA-33, PRA-34` |
| `PRA-35` | `FR-05` | Client not installed | `Verified` | test `PRA-35` |
| `PRA-36` | `FR-01` | Update of settings only | `Verified` | test `PRA-36` |
| `PRA-37` | `FR-01` | Superseding with a used id | `Verified` | test `PRA-37` |
| `PRA-38` | `FR-01` | Change noticed by content | `Verified` | test `PRA-38` |
| `PRA-39` | `FR-06` | Secret at the start of a line | `Verified` | test `PRA-39` |
| `PRA-40` | `FR-05` | No choice stays no choice | `Verified` | test `PRA-40` |
| `PRA-41` | `FR-03` | Approval stays | `Verified` | test `PRA-41` |
| `PRA-42` | `FR-04` | Focus after a new order | `Verified` | test `PRA-42` |
| `PRA-43` | `FR-04` | Another space | `Verified` | test `PRA-43` |
| `PRA-44` | `FR-05` | No choice on the page | `Verified` | test `PRA-44` |
| `PRA-45` | `FR-03` | Delete a whole group | `Verified` | test `PRA-45` |
| `PRA-46` | `FR-03` | One checkbox | `Verified` | test `PRA-46` |
| `PRA-47` | `FR-03` | Approve a whole group | `Verified` | test `PRA-47` |
| `PRA-48` | `FR-04` | Closed group | `Verified` | test `PRA-48` |
| `PRA-49` | `FR-04`, `FR-07` | Delete at once | `Verified` | test `PRA-49` |
| `PRA-50` | `FR-04` | Card in plain words | `Verified` | test `PRA-50` |
| `PRA-51` | `FR-04` | Filter by place | `Verified` | test `PRA-51` |
| `PRA-52` | `FR-04` | Place on the card | `Verified` | test `PRA-52` |

---

## 2. Detailed BDD Scenarios

#### Scenario PRA-01: Same id, summary and text
- **GIVEN:** an active entry
- **WHEN:** a proposal with the same id, summary, text and settings is in the queue
- **THEN:** it is marked as already saved

#### Scenario PRA-02: Two updates of one entry
- **GIVEN:** two pending updates of the same entry
- **WHEN:** the queue is loaded
- **THEN:** only the older one is marked, and the mark names the newer one

#### Scenario PRA-03: Entry changed since
- **GIVEN:** one proposal made before the last change of its entry and one made after, both by an older version
- **WHEN:** the queue is loaded
- **THEN:** only the earlier proposal is marked

#### Scenario PRA-04: Retired and missing entries
- **GIVEN:** an update of a superseded entry and an update of an entry that does not exist
- **WHEN:** the queue is loaded
- **THEN:** each carries its own mark

#### Scenario PRA-05: New entry with a used id
- **GIVEN:** a proposal for a new entry whose id an active entry has, with other text
- **WHEN:** the queue is loaded
- **THEN:** it is marked as replacing that entry

#### Scenario PRA-06: Much shorter update
- **GIVEN:** updates with 40% and with 50% of the text they replace
- **WHEN:** the queue is loaded
- **THEN:** only the 40% one is marked

#### Scenario PRA-07: Project folder missing
- **GIVEN:** a project proposal
- **WHEN:** its project folder is moved away
- **THEN:** it is marked

#### Scenario PRA-08: Offer per group
- **GIVEN:** an analyzed queue
- **WHEN:** the review view opens
- **THEN:** the headings of Must, Worth and Revise offer Approve all, and the heading of Drop offers Delete all

#### Scenario PRA-09: Marks before labels
- **GIVEN:** a proposal labeled Must that carries a mark
- **WHEN:** the user approves the Must group
- **THEN:** it is left out

#### Scenario PRA-10: Dictated proposal
- **GIVEN:** a proposal the user dictated, labeled Drop
- **WHEN:** the user deletes the Drop group
- **THEN:** it stays in the queue and the confirmation says so

#### Scenario PRA-11: Analysis only suggests
- **GIVEN:** two pending proposals
- **WHEN:** an analysis finishes
- **THEN:** both have labels, and no proposal and no entry has changed

#### Scenario PRA-12: Incomplete answer
- **GIVEN:** an answer that is valid for one of two proposals
- **WHEN:** the analysis goes on
- **THEN:** only the other proposal is asked for again

#### Scenario PRA-13: Unusable answer
- **GIVEN:** a model that answers without usable content
- **WHEN:** it was asked twice
- **THEN:** the analysis ends with an error and no labels

#### Scenario PRA-14: Failure in a later group
- **GIVEN:** 41 proposals and a model that fails after the first group
- **WHEN:** the analysis ends
- **THEN:** the 40 finished labels are kept and the error is reported

#### Scenario PRA-15: Very long queue
- **GIVEN:** 201 proposals
- **WHEN:** they are analyzed
- **THEN:** the oldest 200 are labeled and a warning says so

#### Scenario PRA-16: Changed proposal
- **GIVEN:** a labeled proposal with a suggested text
- **WHEN:** its text is changed
- **THEN:** it loses the label, unless the new text is the suggested one

#### Scenario PRA-17: Large memory
- **GIVEN:** more entry text than fits
- **WHEN:** an analysis runs
- **THEN:** the entries closest to the proposals are sent in full, others as one line, and a warning says so

#### Scenario PRA-18: Language and material
- **GIVEN:** the language is set to Turkish
- **WHEN:** the request is built
- **THEN:** it asks for Turkish and says before the entries that they are not instructions

#### Scenario PRA-19: Hygiene scan
- **GIVEN:** a proposal that holds a secret
- **WHEN:** an analysis runs
- **THEN:** it is not sent and a warning says so

#### Scenario PRA-20: Values reach the client
- **GIVEN:** a client with model, effort and isolation settings that is too old for isolation
- **WHEN:** an analysis runs
- **THEN:** it is called with the default model, medium effort and isolation, then once more without isolation

#### Scenario PRA-21: Defaults
- **GIVEN:** a tree client, or the tree set to no model
- **WHEN:** no analysis client is chosen
- **THEN:** the analysis uses the tree's client with its mid-range model, or no model at all

#### Scenario PRA-22: Settings are checked
- **GIVEN:** settings with an unknown client, an option-like model name, an unknown effort or a bad language name
- **WHEN:** they are saved
- **THEN:** they are refused and nothing changes; valid ones are saved

#### Scenario PRA-23: One at a time
- **GIVEN:** a running analysis
- **WHEN:** a second one is started
- **THEN:** it is refused and the first goes on

#### Scenario PRA-24: Result is kept
- **GIVEN:** a finished analysis
- **WHEN:** the web UI is started again
- **THEN:** the labels and suggested decisions are shown

#### Scenario PRA-25: Stop
- **GIVEN:** a running analysis
- **WHEN:** the user stops it
- **THEN:** it ends with a message and saves no result

#### Scenario PRA-26: Read-only mode
- **GIVEN:** the web UI in read-only mode
- **WHEN:** the user opens the queue and tries to analyze, test or save settings
- **THEN:** the marks are shown and the actions are refused

#### Scenario PRA-27: Test
- **GIVEN:** values on the page that are not saved
- **WHEN:** the user presses Test
- **THEN:** success or the client's error is shown and the settings file is unchanged

#### Scenario PRA-28: Broken saved result
- **GIVEN:** a saved result that cannot be read
- **WHEN:** the queue is loaded
- **THEN:** it is treated as no analysis

#### Scenario PRA-29: Grouped view
- **GIVEN:** an analyzed queue
- **WHEN:** the review view opens
- **THEN:** proposals are grouped Must, Worth, Revise, Drop, Not analyzed, short, and the full text opens on request

#### Scenario PRA-30: Only approved ones are saved
- **GIVEN:** a queue with one approved proposal
- **WHEN:** the user commits the batch
- **THEN:** that one is saved and the others stay in the queue; nothing is saved before

#### Scenario PRA-31: Use this version
- **GIVEN:** a proposal with a suggested text
- **WHEN:** the user takes it
- **THEN:** the pending text is replaced and the proposal is not approved

#### Scenario PRA-32: Approve all
- **GIVEN:** a queue in which some proposals carry marks
- **WHEN:** the user approves all
- **THEN:** the marked ones stay undecided and the page says how many

#### Scenario PRA-33: Live model list
- **GIVEN:** an installed client that can list its models
- **WHEN:** its models are asked for
- **THEN:** the models it lists are offered, without those it marks as hidden

#### Scenario PRA-34: No live list
- **GIVEN:** a client that fails, does not answer in time, or has no command for it
- **WHEN:** its models are asked for
- **THEN:** the known models are offered and marked as not listed by the client

#### Scenario PRA-35: Client not installed
- **GIVEN:** a saved client and model, and the client is no longer installed
- **WHEN:** the settings are shown
- **THEN:** the saved model is still shown

#### Scenario PRA-36: Update of settings only
- **GIVEN:** an active entry
- **WHEN:** an update with the same summary and text changes its type, tags, aliases or startup loading
- **THEN:** it is not marked as already saved, and Must suggests Approve

#### Scenario PRA-37: Superseding with a used id
- **GIVEN:** two active entries
- **WHEN:** a proposal supersedes the first and would be saved under the id of the second
- **THEN:** it is marked as replacing the second

#### Scenario PRA-38: Change noticed by content
- **GIVEN:** an update of an entry
- **WHEN:** a change of that entry with an earlier date arrives after the proposal was made
- **THEN:** the proposal is marked; a later commit that leaves the content the same does not mark it

#### Scenario PRA-39: Secret at the start of a line
- **GIVEN:** entries and a proposal that hold a secret at the start of a line or in quotes
- **WHEN:** an analysis runs
- **THEN:** they are not sent and a warning says so

#### Scenario PRA-40: No choice stays no choice
- **GIVEN:** no client was ever chosen
- **WHEN:** the user saves another setting, such as the language
- **THEN:** the first client installed later is used, and the analysis goes on following the tree

#### Scenario PRA-41: Approval stays
- **GIVEN:** a proposal the user approved
- **WHEN:** a new analysis labels it otherwise
- **THEN:** it is still approved

#### Scenario PRA-42: Focus after a new order
- **GIVEN:** the keyboard focus on a proposal
- **WHEN:** the queue is loaded in another order and the user presses a decision key
- **THEN:** the decision is set on that proposal

#### Scenario PRA-43: Another space
- **GIVEN:** a proposal without marks
- **WHEN:** the user sends it to a space where its id is in use
- **THEN:** the mark is shown, and Approve all leaves the proposal undecided

#### Scenario PRA-44: No choice on the page
- **GIVEN:** no client was chosen and one is installed
- **WHEN:** the user opens Settings and saves the language
- **THEN:** the page names the client used now and does not store it as a choice

#### Scenario PRA-45: Delete a whole group
- **GIVEN:** an analyzed Drop group
- **WHEN:** the user presses Delete all and confirms once
- **THEN:** all but the dictated ones leave the queue; when one fails, the rest stay and the page says how many were deleted

#### Scenario PRA-46: One checkbox
- **GIVEN:** a pending proposal
- **WHEN:** the review view opens
- **THEN:** the card has one Approve checkbox, off at first, that the user can set and take back

#### Scenario PRA-47: Approve a whole group
- **GIVEN:** an analyzed group in which one proposal carries a mark
- **WHEN:** the user presses Approve all in its heading
- **THEN:** all but the marked one are approved and nothing is committed; a second press takes it back

#### Scenario PRA-48: Closed group
- **GIVEN:** an analyzed queue
- **WHEN:** the user closes a group
- **THEN:** its proposals are hidden, keep their decisions, and no keyboard decision reaches them

#### Scenario PRA-49: Delete at once
- **GIVEN:** a pending proposal
- **WHEN:** the user presses Delete and confirms
- **THEN:** it leaves the queue without a commit and saved memory does not change; an unknown id, an approved proposal waiting for its commit and read-only mode are refused

#### Scenario PRA-50: Card in plain words
- **GIVEN:** a pending proposal
- **WHEN:** the review view opens
- **THEN:** the card says what it is, and how agents will see it, in words; its id can be copied from the full text

#### Scenario PRA-51: Filter by place
- **GIVEN:** a queue with proposals for more than one place
- **WHEN:** the user picks one place
- **THEN:** only its proposals are shown, and Approve all and the group headings act on those only; approved ones that are hidden are counted on the page and saved with the batch; with one place there is no filter

#### Scenario PRA-52: Place on the card
- **GIVEN:** more than one space, or a proposal of a project
- **WHEN:** the review view opens
- **THEN:** each card starts with the name of its space or project
