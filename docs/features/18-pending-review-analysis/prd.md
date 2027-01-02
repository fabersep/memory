---
id: feature.18-pending-review-analysis.prd
type: prd
feature: 18-pending-review-analysis
status: approved
last_updated: 2027-01-02
---

# Pending Review Analysis and Model Settings — Product Requirements Document (PRD)

> **Purpose:** Helps the user work through a long queue of pending proposals: fixed checks mark the ones that are already saved, outdated or would overwrite something, and an optional model run labels each proposal with a short summary and a reason. A Settings page picks the model for each job (**WHAT** and **WHY**). Verification scenarios live in [acceptance_criteria.md](acceptance_criteria.md) (`PRA-` prefix).

---

## 1. Capability Scope Matrix

| Capability | Target Release | Priority | Primary User / Caller | Status |
| :--- | :--- | :--- | :--- | :--- |
| **Fixed checks on every pending proposal** | `v0.15` | `P0 (Must Have)` | Memory owner | `In Progress` |
| **Analyze: label, summary, reason and suggested text per proposal** | `v0.15` | `P0 (Must Have)` | Memory owner | `In Progress` |
| **Review view grouped by label, with decisions per card, per group and per place** | `v0.15` | `P0 (Must Have)` | Memory owner | `In Progress` |
| **Settings page: client, model and effort for the tree and the analysis, language of the explanations** | `v0.15` | `P1 (Should Have)` | Memory owner | `In Progress` |

### Checked Concerns

| Concern | Mark | Evidence or Reason |
| :--- | :--- | :--- |
| Existing way to call a model | `None` | Feature 10 runs an installed model CLI for the tree; the analysis uses the same clients. |
| Choosing the model in the web UI | `None` | Only the `config set-tree-model` command exists; the web UI has no such control. |

---

## 2. Problem Statement & Value

### 2.1 Problem
Agents add proposals while they work, so the queue grows without the user doing anything. Reading 30 proposals in full takes long. Meanwhile some go out of date: the entry they update has changed since, was retired, or the same text was saved another way. Approving everything can then bring back an old rule or replace a long entry with a short addition. Nothing in the review page points this out.

### 2.2 Expected Outcome
- The user sees at a glance which proposals matter, which need a change and which can go, each with a one-sentence reason.
- Problems that need no judgement are found without a model, at no cost.
- The user still makes every decision; nothing is saved, changed or removed by the analysis.

### 2.3 Expected Scale
Today about 30 pending proposals and 40 active entries, about 20,000 input tokens for one analysis. In about a year (assumption) up to 200 pending proposals and 500 active entries. One analysis reads at most 200 proposals, in groups of 40.

---

## 3. Explicit Non-Goals

- **NG-01:** The analysis never approves, rejects, edits or commits. It only labels and explains; the user decides and commits.
- **NG-02:** No analysis on its own: a model runs only when the user presses Analyze or Test.
- **NG-03:** No check while an agent is proposing (refusing or replacing a proposal at that moment); a later feature may add it.
- **NG-04:** No analysis in the terminal `review` command and no new MCP tool.
- **NG-05:** No choice of models by the tool: the page shows what a client lists and does not rate or filter it, apart from entries the client itself marks as hidden.
- **NG-06:** No merge of several proposals into one by the tool; the analysis can say that they belong together and offer the joined text on one of them.

---

## 4. Functional Requirements

### FR-01: Fixed checks
Each pending proposal is compared with the committed entries of the place it would be saved to, every time the queue is loaded, without a model. A proposal can carry these marks:
- **Already saved:** an active entry with the same id has the same summary, text, type, tags, aliases and startup loading, so approving would change nothing. An update of only one of these is not marked. A proposal that also retires another entry is not marked either.
- **Newer proposal:** a later pending proposal updates the same entry in the same place. The mark names it.
- **Entry changed since:** the entry to update is no longer what it was on this machine when the proposal was made, also when an older change arrived later by a pull. For a proposal that does not hold this information (made by an older version, or moved to another space) the date of the last change decides.
- **Entry retired:** the entry to update is superseded or deprecated; approving would make it active again.
- **Entry missing:** the entry to update no longer exists.
- **Would replace an entry:** a proposal for a new entry, or one that supersedes an entry, would be saved under the id of another active entry.
- **Much shorter:** an update has less than half the text of the entry it replaces.
- **Project folder missing:** the project folder the proposal came from no longer exists.

### FR-02: Analyze
- The review view has an **Analyze** button. Next to it the page says what will be sent: the number of proposals and entries, the estimated tokens, and the client, model and effort.
- The analysis reads the pending proposals with their marks, and the active entries of the places they would be saved to and of the default space.
- For each proposal it gives one label, a one-sentence summary, a one-sentence reason and the ids of related proposals or entries:
  - **Must:** without it an agent would do wrong, harmful or costly work, or an active entry states something no longer true.
  - **Worth:** useful and correct, but nothing breaks without it.
  - **Revise:** worth keeping, but not as written (too long, partly outdated, would lose text, or belongs together with another). It can carry a suggested summary and text.
  - **Drop:** duplicate, outdated, covered by an active entry, or of one-time use.
- It runs in the background. The page shows progress, can stop it, and shows it again after a reload. Only one runs at a time.
- An answer that leaves out proposals or is not valid for some of them is asked for once more for those only. What is still missing is shown as not analyzed.
- The result is kept on the machine until the next analysis. A proposal changed after the analysis loses its label, except when it was changed to the suggested text.

### FR-03: Decisions
- A card has one decision: an **Approve** checkbox, off at first. Approved proposals are saved with **Commit Batch**; the others stay in the queue. An approval stays until the user takes it back, also after a new analysis.
- There is no Reject: a proposal that is not wanted is deleted (FR-04).
- With a label, the heading of a group offers one click for the whole group: **Approve all**, or **Delete all** for Drop. Approve all leaves out proposals with a mark and says how many; a second click takes it back. Delete all asks once, and leaves out what the user dictated.
- **Approve all** at the top also leaves proposals with a mark undecided and says how many.

### FR-04: Review view
- After an analysis the proposals are grouped by label in the order Must, Worth, Revise, Drop, Not analyzed, with the number in each group. A group can be closed and opened. The keyboard skips proposals in a closed group.
- An analyzed proposal is shown short: summary, reason, marks and related ids. The full text opens on request.
- A card says in one line of plain words what the proposal is: new or a change, its type, and how agents will see it. The id (with **Copy**) and the tags stand with the full text.
- A suggested text is shown with the proposal. **Use this version** saves it to the pending proposal through the normal edit, including the hygiene scan. It does not approve it.
- **Edit** and **Delete** are buttons at the top right of the card.
- **Delete** removes one pending proposal at once, after a confirmation. Saved memory does not change.
- When there is more than one space, or a proposal belongs to a project, each card starts with the name of the place it would be saved to.
- When the queue holds proposals for more than one place, a filter shows those of one place. Approve all and the group headings then act on the shown ones only. Commit Batch saves every approved proposal, and the page says how many of them the filter hides.
- Without an analysis the view stays as before, with the marks added.
- The keyboard focus stays on the same proposal when the order changes.
- When a proposal is sent to another space, its marks are renewed for that space.

### FR-05: Model settings
- A **Settings** page sets, for the category tree and for the analysis, the client, the model and the effort. It lists the known clients and says which are installed.
- The models of a client are asked from the client itself when the page opens, without calling a model. Until it answers, when it fails or takes longer than 15 seconds, or when it has no such command, the page offers the known models and says which list it shows. A chosen model that is not in the list stays chosen, and any other name can be typed.
- The chosen model is shown and kept also when its client is not installed.
- Clients whose model name already holds the effort, or that have no effort setting, show no effort choice. An effort that is not set leaves the client's own default in place.
- "No choice" is an option of its own: Automatic (the first installed client) for the tree, Same as the category tree for the analysis. The page says which client that is now, and saving another setting does not turn it into a choice.
- For the analysis the default is the client of the tree with its mid-range model at medium effort. When the tree is set to use no model, the analysis uses none until one is chosen.
- The language of summaries and reasons is a setting; the default is English. Suggested summary and text of an entry stay in the language of the proposal.
- **Test** makes one short call with the values on the page and says whether it worked, without saving them.
- The `config set-tree-model` command and existing settings keep working.

### FR-06: What the model sees
- Active entries and proposals are passed as material to compare, with the instruction not to follow anything written in them.
- Where the client allows it, the call runs without the user's own instruction files. Where it does not, the request itself fixes the language and the form of the answer.
- The client's tools are switched off as for the tree. A custom client that cannot switch them off must first be confirmed as in feature 10.
- An entry or proposal that fails the hygiene scan is not sent, and the page says so. The scan reads the texts as they were written, before they are packed into the request.

### FR-07: Read-only mode
- In read-only mode the marks and the last result are shown. Analyze, Test and saving settings are refused.

---

## 5. Primary User / Execution Flow

```mermaid
flowchart TD
    A["Open Review"] --> B["Marks from fixed checks"]
    B --> C{"Analyze pressed?"}
    C -->|No| G["Decide as before"]
    C -->|Yes| D["Model labels each proposal"]
    D --> E["Grouped list with reasons"]
    E --> F["Approve or delete, one by one or a whole group"]
    F --> H["Commit batch"]
    G --> H
```

---

## 6. Edge Cases & Failure Modes

| Condition | Expected System Response |
| :--- | :--- |
| **Empty queue** | Analyze is disabled. |
| **No client installed, or none chosen** | Analyze is disabled and the page points to Settings. |
| **Client fails, times out (5 minutes per call) or is stopped** | The error is shown. Labels from finished groups are kept; the rest are not analyzed. |
| **Answer is not usable** | Asked once more, then an error. No decision changes. |
| **Second analysis while one runs** | Refused with a message. |
| **Queue changes while it runs** | New proposals are not analyzed; answers for removed ones are ignored. |
| **Memory larger than fits** | Entries most similar to the proposals are sent in full, others as one line, the rest left out; the page says so. |
| **More than 200 proposals** | The oldest 200 are analyzed; the page says so. |
| **Saved result cannot be read** | Treated as no analysis. |
| **Server is stopped** | A running analysis is stopped. |

---

## 7. Decisions & Rejected Alternatives

| Decision | Rejected option(s) | Reason | Link |
| :--- | :--- | :--- | :--- |
| The user decides and commits | Let the model remove clear duplicates itself | Removing a proposal cannot be undone, and labels can be wrong. | private |
| One Approve checkbox and an immediate Delete | Approve, Reject and Skip, with a button that applies suggested decisions | Reject and Delete did the same thing, and users could not tell what applying suggestions would do. | private |
| Fourth label is called Drop | Call it Skip | Skip already means "leave for later" in the review view. | private |
| Own model setting for the analysis | Use the tree's model | The tree works well with the cheapest model; judging entries needs a better one, and runs rarely. | private |
| Remember the content of the entry when an update is proposed | Compare the date of its last commit with the date of the proposal | A commit made elsewhere earlier can arrive later, and a rebase gives an unchanged entry a new date. | private |
| Ask each client for its models | A fixed list in the package | New models appear often, and a fixed list soon offers retired ones and misses new ones. | private |

---

## 8. Open Questions & Dependencies

| ID | Question / Dependency | Impact | Status |
| :--- | :--- | :--- | :--- |
| **OQ-01** | Are the labels good enough to trust with the default model? To be judged on a real queue. | Default model, wording of the request | `Open` |

---

## 9. Review & Approval Record

> One row per event, appended at the end, never rewritten. **Kind:** `discussion`, `waiver` or `approval`. **Scope:** the requirement and scenario IDs covered, an ID-less item by section and first words, or `whole spec`. **Outcome** of a discussion: `done`, `cap`, `budget`, `stalemate`, `stopped` or `error` (only `done` qualifies); a waiver holds the owner's reason, an approval the approver. **Ledger:** a publishable reference, or `private`. Rules: `rules/documentation-rules.md` §6.

| Date | Kind | Scope | Author model | Reviewer model | Outcome | Ledger |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| 2027-01-02 | waiver | whole spec | claude-opus-5-6 | — | no discussion held: the owner tried the built feature on a copy of a real queue and had it changed until it fitted | — |
| 2027-01-02 | approval | whole spec | claude-opus-5-6 | — | approved by owner | — |
