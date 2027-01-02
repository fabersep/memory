---
id: feature.19-startup-analysis.prd
type: prd
feature: 19-startup-analysis
status: draft
last_updated: 2027-01-02
---

# Startup Analysis — Product Requirements Document (PRD)

> **Purpose:** Helps the user decide which saved entries every new session starts with. An optional model run suggests for each entry of a space whether it always loads, loads as one line or is found only by search, and offers shorter startup lines. The user applies what they agree with and sees at once whether everything fits (**WHAT** and **WHY**). Verification scenarios live in [acceptance_criteria.md](acceptance_criteria.md) (`SUA-` prefix).

---

## 1. Capability Scope Matrix

| Capability | Target Release | Priority | Primary User / Caller | Status |
| :--- | :--- | :--- | :--- | :--- |
| **Analyze one space: a loading suggestion and a reason per entry** | `v0.16` | `P0 (Must Have)` | Memory owner | `Planned` |
| **Shorter startup line for entries with a long one** | `v0.16` | `P0 (Must Have)` | Memory owner | `Planned` |
| **Choose per entry or per group, with the new total shown live** | `v0.16` | `P0 (Must Have)` | Memory owner | `Planned` |
| **Save all chosen changes together, in the way of the space** | `v0.16` | `P0 (Must Have)` | Memory owner, team member | `Planned` |
| **How often each entry was opened, on the page and for the model** | `v0.16` | `P1 (Should Have)` | Memory owner | `Planned` |
| **Entries that always load come first in the startup index** | `v0.16` | `P2 (Nice to Have)` | AI coding agent | `Planned` |

### Checked Concerns

| Concern | Mark | Evidence or Reason |
| :--- | :--- | :--- |
| Calling a model from the web UI | `None` | Feature 18 runs an installed model client in the background, with progress, stop and a kept result; this feature reuses it. |
| Knowing what really loads at startup | `None` | The Browse page already shows for every entry whether it loads, does not fit or is search only (feature 04 `FR-04`). |
| Use of entries | `None` | The local metrics ledger (feature 02) records which entries were opened, on this machine only. |
| Saving several entries in one commit | `None` | Approving proposals does this today; editing a saved entry makes one commit per entry. |

---

## 2. Problem Statement & Value

### 2.1 Problem
Each startup index has a budget (1,500 estimated tokens by default). New entries load as one line unless someone says otherwise, so the budget fills by itself. Once it is full, lines are left out by the alphabetical order of their ids, not by their importance.

In one real store of 38 active entries, 36 were meant for startup. Their lines needed 1,954 tokens and 8 were left out. One of those had been opened 17 times in 30 days, while entries opened once or never had a line. The lines were long, 54 tokens on average: at about 40 tokens all of them would fit.

### 2.2 Expected Outcome
- Nothing that is meant for startup is left out without the user knowing and deciding it.
- The entries that matter in every session always load.
- The user can put a store of this size in order in a few minutes, without opening each entry.

### 2.3 Expected Scale
Today about 40 active entries in one space, about 10,000 tokens for one analysis. In about a year (assumption) up to 500 active entries in a space and up to 5 spaces. Large spaces are read in groups, as in feature 18.

---

## 3. Explicit Non-Goals

- **NG-01:** No merging, deleting or retiring of entries, and no change to their full text. A later version may suggest these.
- **NG-02:** Nothing runs or is saved on its own: the model runs when the user presses Analyze, and entries change when the user saves.
- **NG-03:** No entries of a project's own memory: they are not part of the startup index.
- **NG-04:** No order by use: see section 7.
- **NG-05:** No analysis of several spaces in one run.
- **NG-06:** No terminal command and no new MCP tool.
- **NG-07:** No suggestion to load the full text of an entry at startup.

---

## 4. Functional Requirements

### FR-01: Analyze one space
- The user picks a space and presses **Analyze**. Without other spaces it is the default space. Each space keeps its own last result.
- Before the run the page says what will be sent (number of entries, estimated tokens) and to which client and model. The model settings are those of the review analysis (feature 18 `FR-05`).
- The active entries of that space are sent with their text, their present loading setting, the size of their startup line and how often they were opened. Entries of other spaces are not sent.
- For each entry the analysis gives one suggestion and a one-sentence reason:
  - **Always:** needed in nearly every session, and harmful or costly when missed. Its line never gets left out.
  - **Startup line:** often useful; one line lets an agent see that it exists.
  - **Search only:** needed for certain tasks only, in which an agent would search for it.
- The model is told the budget and aims for a result that fits, but never marks an entry Search only for lack of room alone: it says so in the reason.
- Running in the background, progress, stop, asking again for missing answers, and the handling of the material as text to judge, not to follow, are as in feature 18.

### FR-02: Use counts
- The page shows how often each entry was opened by agents in the last 30 days on this machine, and since when it exists when that is less than 30 days.
- The model gets the same numbers, with the note that a low count does not prove that an entry is unimportant: one line can be enough, and an entry that is left out is opened less.
- Without recorded use the page says so and the analysis still works.

### FR-03: Shorter startup line
- For an entry that loads at startup with a line of more than 40 estimated tokens, the analysis can suggest a shorter one. It keeps when the entry applies, what to do, and the words someone would search for. It adds nothing new.
- The page shows the present and the suggested line side by side with their sizes. The user can edit the suggestion before choosing it.
- The full text of the entry stays as it is.

### FR-04: Choose and see the result
- Only entries with a suggested change are listed, in groups: Always, Startup line, Search only and Shorter line. The number of entries without a change is shown.
- An entry can carry a new loading setting and a shorter line; each can be chosen on its own.
- Every change has a checkbox, off at first, and every group can be chosen with one click.
- While the user chooses, the page shows the size before and after, the budget, and how many entries would still be left out, by the same rules as the real startup index. A space that is on everywhere is counted in the index of all sessions together with the other spaces in it. A space that is on only in some projects is counted in the index of the project in which the least room is left.
- When the entries that always load would not fit by themselves, the page says so and saving is not possible. In every other case the user can save, also when some entries are still left out.

### FR-05: Save
- All chosen changes of a space are saved together, in one commit, in the way the space is set up: directly for the default space and for spaces that save directly, as one pull request for a space that works with pull requests. In the second case the page says that nothing changes until it is merged.
- For a shared space the page says, before saving, that the change affects everyone who uses it and that their own budgets can differ.
- Changes from the remote are fetched first. An entry that changed after the analysis is not saved; it is named and loses its suggestion.
- Before saving, new lines go through the hygiene scan. When a line is blocked, nothing is saved and the entry is named.
- When saving fails, no entry is changed. When only the push fails, the commit stays and is shown as not pushed, as elsewhere.
- After saving, the startup index is renewed and the page shows its real size.

### FR-06: Entries that always load come first
- In each space section of a startup index the entries that always load stand first, then the others. Inside both parts the order by id stays.
- What is left out when the budget is full does not change through this.

### FR-07: Read-only
- In read-only mode, and for a space that is read-only on this machine, the last result and the use counts are shown. Analyze works for a read-only space, saving does not. In read-only mode both are refused.

---

## 5. Primary User / Execution Flow

```mermaid
flowchart TD
    A["Browse: 8 entries do not fit"] --> B["Pick a space, press Analyze"]
    B --> C["Suggestions in groups, with reasons and use counts"]
    C --> D["Choose single changes or whole groups"]
    D --> E{"Does it fit?"}
    E -->|No| D
    E -->|Yes| F{"How does the space save?"}
    F -->|Directly| G["One commit, index renewed"]
    F -->|Pull request| H["One pull request, active after the merge"]
```

---

## 6. Edge Cases & Failure Modes

| Condition | Expected System Response |
| :--- | :--- |
| **Space without active entries** | Analyze is disabled. |
| **No suggestion changes anything** | The page says that the space is in order. |
| **Entry is set to load with its full text** | It counts as Always. A suggestion can only lower it, never raise another entry to it. |
| **Space with a category tree** | Entries are reached through categories, so a startup line has no own cost; the page says so, and the size follows the tree. |
| **Entry fails the hygiene scan** | It is not sent, and the page says how many were left out. |
| **Entry changed or retired after the analysis** | Its suggestion is gone at the next load of the page. |
| **Saving twice, or from two browser tabs** | The second save finds changed entries and does not write them again. |
| **Other machine pushed in between** | Its changes are fetched first; entries it changed are not overwritten. |
| **Client fails, times out or is stopped** | As in feature 18: finished groups are kept and the error is shown. |
| **Saved result cannot be read** | Treated as no analysis. |

---

## 7. Decisions & Rejected Alternatives

| Decision | Rejected option(s) | Reason | Link |
| :--- | :--- | :--- | :--- |
| One analysis per space | One run over all spaces | Spaces belong to different people, save in different ways and may not be sent together. | private |
| Shared spaces are included | Only the default space | They use the same startup budget; the way each space saves already protects the others. | private |
| Suggest shorter lines in the first version | Only move entries to Search only | Shorter lines make room without removing an entry from startup. | private |
| The user marks what matters as Always; the order by id stays | Sort by use, most opened first | The order would change from day to day and from machine to machine. Every change of the startup text makes agents read it again at full price, and a new important entry would start at the bottom. | private |
| Entries that always load stand first | Leave them between the others | Costs nothing and changes only when a setting changes. That the place in so short a list matters to agents is an assumption, not measured. | private |

---

## 8. Open Questions & Dependencies

| ID | Question / Dependency | Impact | Status |
| :--- | :--- | :--- | :--- |
| **OQ-01** | Are the suggestions good enough with the default model? To be judged on a copy of a real store before the release. | Default model, wording of the request | `Open` |
| **OQ-02** | Is 40 estimated tokens the right limit for a long line? To be checked in the same trial. | `FR-03` | `Open` |
| **DEP-01** | Saving must commit only the files of the chosen entries. Today a commit made by the tool also takes files the user had staged in the same repository. | `FR-05` | `Open` |
| **DEP-02** | Features 01, 10 and 13 describe the order of the index as by identifier only. Their texts change together with `FR-06`. | `FR-06` | `Open` |

---

## 9. Review & Approval Record

> One row per event, appended at the end, never rewritten. **Kind:** `discussion`, `waiver` or `approval`. **Scope:** the requirement and scenario IDs covered, an ID-less item by section and first words, or `whole spec`. **Outcome** of a discussion: `done`, `cap`, `budget`, `stalemate`, `stopped` or `error` (only `done` qualifies); a waiver holds the owner's reason, an approval the approver. **Ledger:** a publishable reference, or `private`. Rules: `rules/documentation-rules.md` §6.

| Date | Kind | Scope | Author model | Reviewer model | Outcome | Ledger |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
