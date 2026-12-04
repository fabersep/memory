---
id: feature.spaces.acceptance_criteria
type: acceptance_criteria
feature: spaces
status: draft
last_updated: 2026-12-04
---

# FaberSEP Memory: Spaces — Acceptance Criteria (BDD)

> **Purpose:** Testable contract for [the PRD](prd.md). Scenario IDs use the `SPC-` prefix. Engine scenarios check the files and blocks the tool writes; one manual session per engine confirms they are loaded before release (PRD DEP-01). Scenarios that name Codex's start-of-session fetch follow OQ-01's recommended option.

---

## 1. Scenario Coverage & Traceability Matrix

| Scenario ID | Requirement | Group | Summary | Status |
| :--- | :--- | :--- | :--- | :--- |
| `SPC-01` | `FR-01` | Happy Path | Space names follow the naming rule | `Pending` |
| `SPC-02` | `FR-01` | Error Handling | An invalid space name is refused | `Pending` |
| `SPC-03` | `FR-01` | Error Handling | A reserved name is refused | `Pending` |
| `SPC-04` | `FR-01` | Error Handling | The default space cannot be turned off | `Pending` |
| `SPC-05` | `FR-01` | Happy Path | The default space is shown as Personal (default) | `Pending` |
| `SPC-06` | `FR-02` | Happy Path | init asks the default folder and accepts Enter | `Pending` |
| `SPC-07` | `FR-02` | Happy Path | init links the default space to a remote | `Pending` |
| `SPC-08` | `FR-02` | Error Handling | init refuses a public remote without confirmation | `Pending` |
| `SPC-09` | `FR-02` | Edge Case | init without a terminal uses defaults | `Pending` |
| `SPC-10` | `FR-02` | Edge Case | A rerun of init keeps current values | `Pending` |
| `SPC-11` | `FR-03` | Happy Path | space add asks the four questions | `Pending` |
| `SPC-12` | `FR-03` | Happy Path | space add clones a remote that has entries | `Pending` |
| `SPC-13` | `FR-03` | Happy Path | space add creates and pushes an empty space | `Pending` |
| `SPC-14` | `FR-03` | Happy Path | A space added everywhere enters the global index | `Pending` |
| `SPC-15` | `FR-03` | Error Handling | A duplicate name is refused | `Pending` |
| `SPC-16` | `FR-03` | Error Handling | An unreachable remote registers nothing | `Pending` |
| `SPC-17` | `FR-03` | Error Handling | A folder holding another repository is refused | `Pending` |
| `SPC-18` | `FR-04` | Happy Path | space list shows every space | `Pending` |
| `SPC-19` | `FR-04` | Happy Path | A space can be turned on everywhere | `Pending` |
| `SPC-20` | `FR-04` | Happy Path | Removing a space keeps its files | `Pending` |
| `SPC-21` | `FR-04` | Error Handling | The default space cannot be removed | `Pending` |
| `SPC-22` | `FR-05` | Happy Path | The same project in two folders is one project | `Pending` |
| `SPC-23` | `FR-05` | Happy Path | HTTPS and SSH remotes give the same identity | `Pending` |
| `SPC-24` | `FR-05` | Edge Case | A repository without a remote is identified by path | `Pending` |
| `SPC-25` | `FR-05` | Edge Case | Outside a repository only global spaces are active | `Pending` |
| `SPC-26` | `FR-06` | Happy Path | A space is enabled from the numbered list | `Pending` |
| `SPC-27` | `FR-06` | Happy Path | space enable writes the project index at once | `Pending` |
| `SPC-28` | `FR-06` | Happy Path | Enables are not written into the project repository | `Pending` |
| `SPC-29` | `FR-06` | Edge Case | Disabling the last space removes the project files | `Pending` |
| `SPC-30` | `FR-06` | Error Handling | The default space cannot be disabled in a project | `Pending` |
| `SPC-31` | `FR-07` | Happy Path | The global index is the same in every project | `Pending` |
| `SPC-32` | `FR-07` | Happy Path | The project index holds only enabled spaces | `Pending` |
| `SPC-33` | `FR-07` | Happy Path | Sections are ordered with the default last | `Pending` |
| `SPC-34` | `FR-07` | Happy Path | Each index states the precedence once | `Pending` |
| `SPC-35` | `FR-07` | Edge Case | Spaces share the index budget | `Pending` |
| `SPC-36` | `FR-07` | Happy Path | The same inputs give the same bytes | `Pending` |
| `SPC-37` | `FR-08` | Happy Path | Claude Code gets a managed block in its local file | `Pending` |
| `SPC-38` | `FR-08` | Happy Path | Antigravity gets an always-on rule file | `Pending` |
| `SPC-39` | `FR-08` | Happy Path | Codex is told to fetch the project index | `Pending` |
| `SPC-40` | `FR-08` | Happy Path | The project index can be fetched | `Pending` |
| `SPC-41` | `FR-08` | Edge Case | No project index returns empty | `Pending` |
| `SPC-42` | `FR-08` | Edge Case | User text in the local file is kept | `Pending` |
| `SPC-43` | `FR-08` | Happy Path | compile refreshes remembered projects | `Pending` |
| `SPC-44` | `FR-08` | Edge Case | A deleted project folder is forgotten | `Pending` |
| `SPC-45` | `FR-08` | Edge Case | A folder whose identity changed is skipped | `Pending` |
| `SPC-46` | `FR-08` | Happy Path | doctor reports a stale project block | `Pending` |
| `SPC-47` | `FR-09` | Happy Path | Proposals go to the default space by default | `Pending` |
| `SPC-48` | `FR-09` | Happy Path | An agent can target an active space | `Pending` |
| `SPC-49` | `FR-09` | Error Handling | An inactive space is refused | `Pending` |
| `SPC-50` | `FR-09` | Happy Path | The old scope field still works | `Pending` |
| `SPC-51` | `FR-09` | Error Handling | Conflicting scope and space are refused | `Pending` |
| `SPC-52` | `FR-09` | Edge Case | A dictated memory for another space goes to review | `Pending` |
| `SPC-53` | `FR-09` | Happy Path | The target can be changed in review | `Pending` |
| `SPC-54` | `FR-10` | Edge Case | An identifier in two active spaces is reported | `Pending` |
| `SPC-55` | `FR-11` | Happy Path | Search covers only active spaces | `Pending` |
| `SPC-56` | `FR-11` | Happy Path | Search results name their space | `Pending` |
| `SPC-57` | `FR-11` | Happy Path | The space filter limits results | `Pending` |
| `SPC-58` | `FR-11` | Edge Case | A bare identifier in two spaces returns both | `Pending` |
| `SPC-59` | `FR-12` | Happy Path | Review groups proposals by space | `Pending` |
| `SPC-60` | `FR-12` | Happy Path | A pr space approves through a pull request | `Pending` |
| `SPC-61` | `FR-12` | Error Handling | A read-only space refuses approval | `Pending` |
| `SPC-62` | `FR-12` | Happy Path | sync pulls every space | `Pending` |
| `SPC-63` | `FR-12` | Edge Case | One unreachable space does not stop sync | `Pending` |
| `SPC-64` | `FR-13` | Happy Path | A move to a direct space completes at once | `Pending` |
| `SPC-65` | `FR-13` | Edge Case | A move to a pr space stays pending until merge | `Pending` |
| `SPC-66` | `FR-13` | Happy Path | sync completes a merged move | `Pending` |
| `SPC-67` | `FR-13` | Error Handling | A move onto an existing identifier is refused | `Pending` |
| `SPC-68` | `FR-13` | Error Handling | A move into a read-only space is refused | `Pending` |
| `SPC-69` | `FR-14` | Happy Path | Export writes portable settings | `Pending` |
| `SPC-70` | `FR-14` | Happy Path | Export leaves out local data | `Pending` |
| `SPC-71` | `FR-14` | Happy Path | Import sets up a new machine | `Pending` |
| `SPC-72` | `FR-14` | Happy Path | Import shows changes before applying | `Pending` |
| `SPC-73` | `FR-14` | Error Handling | A space with another remote is skipped | `Pending` |
| `SPC-74` | `FR-14` | Edge Case | A missing tree client stays a preference | `Pending` |
| `SPC-75` | `FR-15` | Happy Path | The sidebar lists spaces with state | `Pending` |
| `SPC-76` | `FR-15` | Happy Path | Selecting a space shows its entries | `Pending` |
| `SPC-77` | `FR-15` | Happy Path | Projects page toggles a space | `Pending` |
| `SPC-78` | `FR-15` | Happy Path | The edit page moves an entry | `Pending` |
| `SPC-79` | `FR-15` | Happy Path | A space can be added from the web UI | `Pending` |
| `SPC-80` | `FR-15` | Error Handling | New actions need the web UI token | `Pending` |
| `SPC-81` | `FR-16` | Happy Path | Personal becomes the default space | `Pending` |
| `SPC-82` | `FR-16` | Happy Path | Team becomes a space on everywhere | `Pending` |
| `SPC-83` | `FR-16` | Happy Path | Migration keeps the same entries in the index | `Pending` |
| `SPC-84` | `FR-16` | Edge Case | Migration runs once | `Pending` |
| `SPC-85` | `FR-16` | Happy Path | init --undo removes project files | `Pending` |
| `SPC-86` | `FR-17` | Happy Path | doctor reports unpushed commits per space | `Pending` |
| `SPC-87` | `FR-17` | Happy Path | doctor reports pending moves | `Pending` |
| `SPC-88` | `FR-17` | Happy Path | stats counts lookups per space | `Pending` |
| `SPC-89` | `FR-18` | Happy Path | The guide explains spaces | `Pending` |
| `SPC-90` | `FR-18` | Happy Path | How it works explains a session's rules | `Pending` |
| `SPC-91` | `FR-19` | Happy Path | Category identifiers name the space | `Pending` |
| `SPC-92` | `FR-19` | Happy Path | Tree commands take a space name | `Pending` |

---

## 2. BDD Authoring Rules

1. **Behavior Over Implementation:** observable CLI, file, index and agent outcomes only.
2. **Atomic Scenarios:** one outcome per scenario.
3. **Observable Assertions:** each THEN names a concrete output, file or state.

---

## 3. Detailed BDD Scenarios


### FR-01

#### Scenario SPC-01: Space names follow the naming rule
- **GIVEN:** no space named acme
- **WHEN:** the user runs `faber-memory space add acme --yes`
- **THEN:** the space is registered under the name `acme`

#### Scenario SPC-02: An invalid space name is refused
- **GIVEN:** nothing
- **WHEN:** the user runs `faber-memory space add Acme_Corp --yes`
- **THEN:** the command fails naming the naming rule and no space is registered

#### Scenario SPC-03: A reserved name is refused
- **GIVEN:** nothing
- **WHEN:** the user runs `faber-memory space add project --yes`
- **THEN:** the command fails saying the name is reserved

#### Scenario SPC-04: The default space cannot be turned off
- **GIVEN:** the default space
- **WHEN:** the user runs `faber-memory space set personal everywhere off`
- **THEN:** the command fails saying the default space is always on, and nothing changes

#### Scenario SPC-05: The default space is shown as Personal (default)
- **GIVEN:** a fresh installation
- **WHEN:** the user runs `faber-memory space list`
- **THEN:** the default space is listed first as "Personal (default)"


### FR-02

#### Scenario SPC-06: init asks the default folder and accepts Enter
- **GIVEN:** an interactive terminal and no default space
- **WHEN:** the user runs `faber-memory init` and presses Enter at the folder question
- **THEN:** the default space is created at `~/.faber/memory`

#### Scenario SPC-07: init links the default space to a remote
- **GIVEN:** an interactive terminal and an empty private remote
- **WHEN:** the user runs `faber-memory init` and enters the remote URL
- **THEN:** the default space is linked to that remote and its first commit is pushed

#### Scenario SPC-08: init refuses a public remote without confirmation
- **GIVEN:** an interactive terminal and a public GitHub repository URL
- **WHEN:** the user enters that URL and declines the confirmation
- **THEN:** no remote is linked and init says why

#### Scenario SPC-09: init without a terminal uses defaults
- **GIVEN:** no interactive terminal and no default space
- **WHEN:** the user runs `faber-memory init`
- **THEN:** init asks nothing, creates the default space at the default folder without a remote, and prints what it chose

#### Scenario SPC-10: A rerun of init keeps current values
- **GIVEN:** a default space with a folder and a remote
- **WHEN:** the user runs `faber-memory init` and presses Enter at every question
- **THEN:** the folder and remote are unchanged


### FR-03

#### Scenario SPC-11: space add asks the four questions
- **GIVEN:** an interactive terminal
- **WHEN:** the user runs `faber-memory space add acme`
- **THEN:** it asks folder, remote, submit mode and "on everywhere?" with defaults `~/.faber/spaces/acme`, none, `auto` and no

#### Scenario SPC-12: space add clones a remote that has entries
- **GIVEN:** a remote holding memory entries
- **WHEN:** the user runs `faber-memory space add acme --remote` with its URL and `--yes`
- **THEN:** the space folder holds those entries

#### Scenario SPC-13: space add creates and pushes an empty space
- **GIVEN:** an empty remote
- **WHEN:** the user runs `faber-memory space add acme --remote` with its URL and `--yes`
- **THEN:** an empty space repository is created, linked and pushed

#### Scenario SPC-14: A space added everywhere enters the global index
- **GIVEN:** a space added with `--everywhere`
- **WHEN:** the user starts a session in any folder
- **THEN:** the global startup index has a section for that space

#### Scenario SPC-15: A duplicate name is refused
- **GIVEN:** a space named acme
- **WHEN:** the user runs `faber-memory space add acme --yes`
- **THEN:** the command fails and the existing space is unchanged

#### Scenario SPC-16: An unreachable remote registers nothing
- **GIVEN:** a remote URL that cannot be reached
- **WHEN:** the user runs `faber-memory space add acme --remote` with that URL and `--yes`
- **THEN:** the command fails naming the remote and no space is registered

#### Scenario SPC-17: A folder holding another repository is refused
- **GIVEN:** a folder that is a Git repository with source code and no memory entries
- **WHEN:** the user adds a space with that folder
- **THEN:** the command fails and no space is registered


### FR-04

#### Scenario SPC-18: space list shows every space
- **GIVEN:** the default space and spaces acme and client-b
- **WHEN:** the user runs `faber-memory space list`
- **THEN:** each space appears with folder, remote, submit mode, read-only flag, activation and enabled projects

#### Scenario SPC-19: A space can be turned on everywhere
- **GIVEN:** a space acme on enabled projects only
- **WHEN:** the user runs `faber-memory space set acme everywhere on`
- **THEN:** acme appears in the global startup index

#### Scenario SPC-20: Removing a space keeps its files
- **GIVEN:** a space acme enabled in one project
- **WHEN:** the user runs `faber-memory space remove acme --yes`
- **THEN:** acme is no longer listed, its folder still exists, and that project's acme block is gone

#### Scenario SPC-21: The default space cannot be removed
- **GIVEN:** the default space
- **WHEN:** the user runs `faber-memory space remove personal --yes`
- **THEN:** the command fails and nothing changes


### FR-05

#### Scenario SPC-22: The same project in two folders is one project
- **GIVEN:** one repository cloned into two folders, acme enabled in the first
- **WHEN:** the user runs `faber-memory space` in the second folder
- **THEN:** acme is shown as enabled

#### Scenario SPC-23: HTTPS and SSH remotes give the same identity
- **GIVEN:** acme enabled in a clone whose origin is an HTTPS URL
- **WHEN:** the user opens a clone of the same repository whose origin is the SSH URL
- **THEN:** acme is enabled there too

#### Scenario SPC-24: A repository without a remote is identified by path
- **GIVEN:** a repository with no remote and acme enabled
- **WHEN:** the user runs `faber-memory doctor` inside it
- **THEN:** doctor notes that the enables will not follow a move or another machine

#### Scenario SPC-25: Outside a repository only global spaces are active
- **GIVEN:** a folder that is not inside a Git repository
- **WHEN:** the user runs `faber-memory space`
- **THEN:** it lists the default space and everywhere spaces as active and offers no project toggles


### FR-06

#### Scenario SPC-26: A space is enabled from the numbered list
- **GIVEN:** an interactive terminal inside a project and a space acme
- **WHEN:** the user runs `faber-memory space` and picks acme
- **THEN:** acme is shown as enabled for this project

#### Scenario SPC-27: space enable writes the project index at once
- **GIVEN:** Claude Code initialised and a project
- **WHEN:** the user runs `faber-memory space enable acme` inside it
- **THEN:** the project's local Claude Code file holds an acme section

#### Scenario SPC-28: Enables are not written into the project repository
- **GIVEN:** a project
- **WHEN:** the user enables acme
- **THEN:** `git status` in the project shows no change

#### Scenario SPC-29: Disabling the last space removes the project files
- **GIVEN:** a project whose only enabled space is acme and whose local files were created by the tool
- **WHEN:** the user runs `faber-memory space disable acme`
- **THEN:** the tool-created project files and their exclude lines are gone

#### Scenario SPC-30: The default space cannot be disabled in a project
- **GIVEN:** a project
- **WHEN:** the user runs `faber-memory space disable personal`
- **THEN:** the command fails saying the default space is always on


### FR-07

#### Scenario SPC-31: The global index is the same in every project
- **GIVEN:** the default space, a space on everywhere and a space enabled in project A only
- **WHEN:** the global index is compiled and sessions start in projects A and B
- **THEN:** both sessions get a byte-identical global index without the project-only space

#### Scenario SPC-32: The project index holds only enabled spaces
- **GIVEN:** acme enabled in project A
- **WHEN:** the project index of A is written
- **THEN:** it has an acme section and no default-space section

#### Scenario SPC-33: Sections are ordered with the default last
- **GIVEN:** the default space and spaces zeta and alpha on everywhere
- **WHEN:** the global index is compiled
- **THEN:** sections appear as alpha, zeta, then Personal (default)

#### Scenario SPC-34: Each index states the precedence once
- **GIVEN:** any index
- **WHEN:** it is compiled
- **THEN:** it contains the precedence line exactly once

#### Scenario SPC-35: Spaces share the index budget
- **GIVEN:** two enabled spaces in one project whose lines exceed the budget
- **WHEN:** the project index is compiled
- **THEN:** each space gets half, unused share rolls over, and the closing line is written

#### Scenario SPC-36: The same inputs give the same bytes
- **GIVEN:** two machines with the same space commits, space list and enables
- **WHEN:** each compiles
- **THEN:** the global and project indexes are byte-identical


### FR-08

#### Scenario SPC-37: Claude Code gets a managed block in its local file
- **GIVEN:** Claude Code initialised and acme enabled in a project
- **WHEN:** the project index is written
- **THEN:** the project's `CLAUDE.local.md` holds the managed block and is listed in the local exclude list

#### Scenario SPC-38: Antigravity gets an always-on rule file
- **GIVEN:** Antigravity initialised and acme enabled in a project
- **WHEN:** the project index is written
- **THEN:** `.agents/rules/faber-memory-spaces.md` exists with `trigger: always_on` and is listed in the local exclude list

#### Scenario SPC-39: Codex is told to fetch the project index
- **GIVEN:** Codex initialised
- **WHEN:** the global index is compiled
- **THEN:** the Codex global block tells the agent to call memory_get with `index:project` at the start of a session in a project

#### Scenario SPC-40: The project index can be fetched
- **GIVEN:** acme enabled in the current project
- **WHEN:** the agent calls memory_get with `index:project`
- **THEN:** it returns the acme section of the project index

#### Scenario SPC-41: No project index returns empty
- **GIVEN:** a project with no enabled space
- **WHEN:** the agent calls memory_get with `index:project`
- **THEN:** it returns an empty project index without an error

#### Scenario SPC-42: User text in the local file is kept
- **GIVEN:** a `CLAUDE.local.md` with the user's own text
- **WHEN:** the project block is written and later removed
- **THEN:** the user's text is unchanged and the file is not deleted

#### Scenario SPC-43: compile refreshes remembered projects
- **GIVEN:** acme enabled in a remembered project and a new acme entry approved
- **WHEN:** the user runs `faber-memory compile` outside that project
- **THEN:** the project's block lists the new entry

#### Scenario SPC-44: A deleted project folder is forgotten
- **GIVEN:** a remembered project folder that was deleted
- **WHEN:** the user runs `faber-memory compile`
- **THEN:** compile succeeds and the folder is no longer remembered

#### Scenario SPC-45: A folder whose identity changed is skipped
- **GIVEN:** a remembered folder whose origin now points to another repository
- **WHEN:** the user runs `faber-memory compile`
- **THEN:** its block is not touched and compile warns naming the folder

#### Scenario SPC-46: doctor reports a stale project block
- **GIVEN:** a project block that differs from the current project index
- **WHEN:** the user runs `faber-memory doctor` inside the project
- **THEN:** doctor reports the stale block naming the engine and suggests `faber-memory compile`


### FR-09

#### Scenario SPC-47: Proposals go to the default space by default
- **GIVEN:** an agent proposal without a space
- **WHEN:** it is staged
- **THEN:** its target is the default space

#### Scenario SPC-48: An agent can target an active space
- **GIVEN:** acme enabled in the current project
- **WHEN:** the agent proposes with space acme
- **THEN:** the proposal targets acme

#### Scenario SPC-49: An inactive space is refused
- **GIVEN:** acme not active in the current project
- **WHEN:** the agent proposes with space acme
- **THEN:** the proposal is refused with a message listing the active spaces

#### Scenario SPC-50: The old scope field still works
- **GIVEN:** a space named team
- **WHEN:** the agent proposes with scope team
- **THEN:** the proposal targets the space team

#### Scenario SPC-51: Conflicting scope and space are refused
- **GIVEN:** a space named team
- **WHEN:** the agent proposes with scope personal and space team
- **THEN:** the proposal is refused naming both fields

#### Scenario SPC-52: A dictated memory for another space goes to review
- **GIVEN:** acme active
- **WHEN:** the user dictates a memory and the agent targets acme
- **THEN:** it is staged for review marked "user asked" and not saved directly

#### Scenario SPC-53: The target can be changed in review
- **GIVEN:** a pending proposal for the default space
- **WHEN:** the user changes its target to acme in review and approves
- **THEN:** the entry is written to acme


### FR-10

#### Scenario SPC-54: An identifier in two active spaces is reported
- **GIVEN:** the same identifier in acme and the default space, both active
- **WHEN:** the user runs `faber-memory doctor` in the project
- **THEN:** doctor reports a possible conflict naming both spaces


### FR-11

#### Scenario SPC-55: Search covers only active spaces
- **GIVEN:** an entry in acme, acme not active in the current project
- **WHEN:** the agent searches for its words
- **THEN:** the entry is not returned

#### Scenario SPC-56: Search results name their space
- **GIVEN:** an entry in acme, acme active
- **WHEN:** the agent searches for its words
- **THEN:** the result names acme

#### Scenario SPC-57: The space filter limits results
- **GIVEN:** matching entries in acme and the default space
- **WHEN:** the agent searches with space acme
- **THEN:** only acme results are returned

#### Scenario SPC-58: A bare identifier in two spaces returns both
- **GIVEN:** the same identifier in two active spaces
- **WHEN:** the agent calls memory_get with the bare identifier
- **THEN:** both entries are returned, each labelled with its space


### FR-12

#### Scenario SPC-59: Review groups proposals by space
- **GIVEN:** pending proposals for the default space and acme
- **WHEN:** the user runs `faber-memory review`
- **THEN:** they are shown under their space names

#### Scenario SPC-60: A pr space approves through a pull request
- **GIVEN:** a space in `pr` mode and a pending proposal for it
- **WHEN:** the user approves it
- **THEN:** a pull request is opened on that space's repository

#### Scenario SPC-61: A read-only space refuses approval
- **GIVEN:** a read-only space and a pending proposal for it
- **WHEN:** the user approves it
- **THEN:** the approval fails with a message and nothing is written

#### Scenario SPC-62: sync pulls every space
- **GIVEN:** three spaces with new upstream commits
- **WHEN:** the user runs `faber-memory sync`
- **THEN:** all three are pulled and the indexes are recompiled

#### Scenario SPC-63: One unreachable space does not stop sync
- **GIVEN:** one space whose remote is unreachable
- **WHEN:** the user runs `faber-memory sync`
- **THEN:** the others are pulled and the failure names that space


### FR-13

#### Scenario SPC-64: A move to a direct space completes at once
- **GIVEN:** an entry in the default space and an `auto` space acme
- **WHEN:** the user moves it to acme
- **THEN:** it is in acme and no longer in the default space

#### Scenario SPC-65: A move to a pr space stays pending until merge
- **GIVEN:** an entry in the default space and a `pr` space acme
- **WHEN:** the user moves it to acme
- **THEN:** both sides show the move as pending and the entry stays in the default space

#### Scenario SPC-66: sync completes a merged move
- **GIVEN:** a pending move whose pull request was merged
- **WHEN:** the user runs `faber-memory sync`
- **THEN:** the entry is removed from the source space

#### Scenario SPC-67: A move onto an existing identifier is refused
- **GIVEN:** the same identifier in source and target
- **WHEN:** the user moves the entry
- **THEN:** the move is refused and nothing changes

#### Scenario SPC-68: A move into a read-only space is refused
- **GIVEN:** a read-only target space
- **WHEN:** the user moves an entry to it
- **THEN:** the move is refused


### FR-14

#### Scenario SPC-69: Export writes portable settings
- **GIVEN:** spaces, enables, budgets and a tree client
- **WHEN:** the user runs `faber-memory config export`
- **THEN:** the file lists the spaces with remotes, the enables by project identity, the budgets and the tree preferences

#### Scenario SPC-70: Export leaves out local data
- **GIVEN:** any configuration
- **WHEN:** the user exports
- **THEN:** the file contains no local folder, credential, token or metric

#### Scenario SPC-71: Import sets up a new machine
- **GIVEN:** an export file naming the default remote and space acme, on a machine without them
- **WHEN:** the user runs `faber-memory config import` with that file and presses Enter at each folder question
- **THEN:** both spaces are cloned to default folders and acme's enables and activation are restored

#### Scenario SPC-72: Import shows changes before applying
- **GIVEN:** an export file
- **WHEN:** the user runs import and declines
- **THEN:** nothing changes

#### Scenario SPC-73: A space with another remote is skipped
- **GIVEN:** a local space acme with remote X and an export naming acme with remote Y
- **WHEN:** the user imports
- **THEN:** acme is unchanged, the conflict is reported, and the rest is imported

#### Scenario SPC-74: A missing tree client stays a preference
- **GIVEN:** an export naming a tree client not installed here
- **WHEN:** the user imports
- **THEN:** the preference is stored and a warning names the missing client


### FR-15

#### Scenario SPC-75: The sidebar lists spaces with state
- **GIVEN:** the default space and acme
- **WHEN:** the user opens the web UI
- **THEN:** the sidebar shows both, the default first, with entry counts, activation, remote and sync state

#### Scenario SPC-76: Selecting a space shows its entries
- **GIVEN:** acme with entries
- **WHEN:** the user selects acme
- **THEN:** only acme's entries are shown

#### Scenario SPC-77: Projects page toggles a space
- **GIVEN:** a remembered project
- **WHEN:** the user enables acme there on the Projects page
- **THEN:** acme is enabled for that project and its index files are written

#### Scenario SPC-78: The edit page moves an entry
- **GIVEN:** an entry in the default space
- **WHEN:** the user picks acme in the edit page's space dropdown and saves
- **THEN:** a move to acme starts

#### Scenario SPC-79: A space can be added from the web UI
- **GIVEN:** the Spaces settings page
- **WHEN:** the user adds space acme with its answers
- **THEN:** acme is registered as with `space add`

#### Scenario SPC-80: New actions need the web UI token
- **GIVEN:** the web UI
- **WHEN:** a request to toggle a space arrives without the session token
- **THEN:** it is refused


### FR-16

#### Scenario SPC-81: Personal becomes the default space
- **GIVEN:** an installation with a personal store
- **WHEN:** the new version runs for the first time
- **THEN:** the default space uses the same folder, remote and push mode

#### Scenario SPC-82: Team becomes a space on everywhere
- **GIVEN:** an installation with a team store
- **WHEN:** the new version runs for the first time
- **THEN:** a space named team exists with the same folder, remote and submit mode, on everywhere

#### Scenario SPC-83: Migration keeps the same entries in the index
- **GIVEN:** an installation with personal and team entries
- **WHEN:** the new version compiles
- **THEN:** the global index lists the same entries as before, under space headings

#### Scenario SPC-84: Migration runs once
- **GIVEN:** a migrated installation
- **WHEN:** the new version runs again
- **THEN:** no migration note is printed and nothing changes

#### Scenario SPC-85: init --undo removes project files
- **GIVEN:** project blocks and files created by the tool
- **WHEN:** the user runs `faber-memory init --undo`
- **THEN:** those blocks and tool-created files are removed


### FR-17

#### Scenario SPC-86: doctor reports unpushed commits per space
- **GIVEN:** acme with unpushed commits
- **WHEN:** the user runs `faber-memory doctor`
- **THEN:** doctor names acme and the number of unpushed commits

#### Scenario SPC-87: doctor reports pending moves
- **GIVEN:** a pending move
- **WHEN:** the user runs `faber-memory doctor`
- **THEN:** doctor lists the pending move

#### Scenario SPC-88: stats counts lookups per space
- **GIVEN:** lookups in two spaces
- **WHEN:** the user runs `faber-memory stats`
- **THEN:** lookups are shown per space


### FR-18

#### Scenario SPC-89: The guide explains spaces
- **GIVEN:** the released documentation
- **WHEN:** the reader opens `docs/guide.md`
- **THEN:** it explains the default space, everywhere versus enabled projects, the write target, precedence, moving, export and import, and migration

#### Scenario SPC-90: How it works explains a session's rules
- **GIVEN:** the released documentation
- **WHEN:** the reader opens `docs/how-it-works.md`
- **THEN:** it walks through the global index, the project index per engine, search and fetch, approve and sync


### FR-19

#### Scenario SPC-91: Category identifiers name the space
- **GIVEN:** a tree in space acme
- **WHEN:** the startup index is compiled
- **THEN:** its categories use `cat:acme:` identifiers

#### Scenario SPC-92: Tree commands take a space name
- **GIVEN:** a space acme
- **WHEN:** the user runs `faber-memory tree status acme`
- **THEN:** it reports acme's tree
