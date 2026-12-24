---
id: feature.spaces.acceptance_criteria
type: acceptance_criteria
feature: spaces
status: approved
last_updated: 2026-12-24
---

# FaberSEP Memory: Spaces — Acceptance Criteria (BDD)

> **Purpose:** Testable contract for [the PRD](prd.md). Scenario IDs use the `SPC-` prefix. Engine scenarios check the files and blocks the tool writes; one manual session per engine confirms they are loaded before release (PRD DEP-01). Scenarios that name Codex's start-of-session fetch follow OQ-01's answer.

---

## 1. Scenario Coverage & Traceability Matrix

| Scenario ID | Requirement | Group | Summary | Status |
| :--- | :--- | :--- | :--- | :--- |
| `SPC-01` | `FR-01` | Happy Path | Space names follow the naming rule | `Pending` |
| `SPC-02` | `FR-01` | Error Handling | An invalid space name is refused | `Pending` |
| `SPC-03` | `FR-01` | Error Handling | A reserved name is refused | `Pending` |
| `SPC-04` | `FR-01` | Error Handling | The default space cannot be turned off | `Pending` |
| `SPC-05` | `FR-01` | Happy Path | The default space is shown as Personal (default) | `Pending` |
| `SPC-93` | `FR-01` | Error Handling | auto falls back to a pull request only on branch protection | `Pending` |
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
| `SPC-94` | `FR-03` | Error Handling | pr mode without a remote is refused | `Pending` |
| `SPC-18` | `FR-04` | Happy Path | space list shows every space | `Pending` |
| `SPC-19` | `FR-04` | Happy Path | A space can be turned on everywhere | `Pending` |
| `SPC-20` | `FR-04` | Happy Path | Removing a space keeps its files | `Pending` |
| `SPC-21` | `FR-04` | Error Handling | The default space cannot be removed | `Pending` |
| `SPC-133` | `FR-04` | Error Handling | pr mode needs a remote | `Pending` |
| `SPC-137` | `FR-04` | Edge Case | Removing a space orphans its proposals | `Pending` |
| `SPC-22` | `FR-05` | Happy Path | The same project in two folders is one project | `Pending` |
| `SPC-23` | `FR-05` | Happy Path | HTTPS and SSH remotes give the same identity | `Pending` |
| `SPC-24` | `FR-05` | Edge Case | A repository without a remote is identified by path | `Pending` |
| `SPC-25` | `FR-05` | Edge Case | Outside a repository only global spaces are active | `Pending` |
| `SPC-95` | `FR-05` | Happy Path | A project needs no project memory folder | `Pending` |
| `SPC-96` | `FR-05` | Happy Path | Each project gets its own project index | `Pending` |
| `SPC-97` | `FR-05` | Edge Case | No detected project returns empty with a reason | `Pending` |
| `SPC-127` | `FR-05` | Edge Case | Roots from two repositories give no project | `Pending` |
| `SPC-128` | `FR-05` | Happy Path | Credentials are not part of a project identity | `Pending` |
| `SPC-150` | `FR-05` | Edge Case | Project identity ignores path case on GitHub and GitLab | `Pending` |
| `SPC-151` | `FR-05` | Edge Case | Enables under an old mixed-case identity still apply | `Pending` |
| `SPC-154` | `FR-05` | Edge Case | An imported mixed-case project identity merges into the lower-case one | `Pending` |
| `SPC-160` | `FR-05` | Edge Case | Settings are backed up before project identities are rewritten | `Pending` |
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
| `SPC-98` | `FR-07` | Edge Case | The remainder of an uneven split goes to the first space | `Pending` |
| `SPC-99` | `FR-07` | Happy Path | An unused share rolls over in section order | `Pending` |
| `SPC-100` | `FR-07` | Error Handling | Pinned entries over the budget stop compile | `Pending` |
| `SPC-129` | `FR-07` | Happy Path | An unused share goes back to an earlier space | `Pending` |
| `SPC-37` | `FR-08` | Happy Path | Claude Code gets a managed block in its local file | `Pending` |
| `SPC-38` | `FR-08` | Happy Path | Antigravity gets an always-on rule file | `Pending` |
| `SPC-39` | `FR-08` | Happy Path | Codex is told to fetch the project index | `Pending` |
| `SPC-40` | `FR-08` | Happy Path | The project index can be fetched | `Pending` |
| `SPC-41` | `FR-08` | Edge Case | No project index returns empty | `Pending` |
| `SPC-42` | `FR-08` | Edge Case | User text is kept when the block is written | `Pending` |
| `SPC-43` | `FR-08` | Happy Path | compile refreshes remembered projects | `Pending` |
| `SPC-44` | `FR-08` | Edge Case | A deleted project folder is forgotten | `Pending` |
| `SPC-45` | `FR-08` | Edge Case | A folder whose identity changed loses its blocks | `Pending` |
| `SPC-46` | `FR-08` | Happy Path | doctor reports a stale project block | `Pending` |
| `SPC-101` | `FR-08` | Edge Case | An emptied block's file is removed | `Pending` |
| `SPC-102` | `FR-08` | Edge Case | User text is kept when the block is removed | `Pending` |
| `SPC-103` | `FR-08` | Error Handling | A tracked instruction file is not written | `Pending` |
| `SPC-104` | `FR-08` | Edge Case | Linked worktrees share the exclude line | `Pending` |
| `SPC-130` | `FR-08` | Happy Path | A block names its project | `Pending` |
| `SPC-131` | `FR-08` | Happy Path | The MCP server writes the files of an untouched clone | `Pending` |
| `SPC-138` | `FR-08` | Happy Path | The MCP server cleans a reassigned folder | `Pending` |
| `SPC-47` | `FR-09` | Happy Path | Proposals go to the default space by default | `Pending` |
| `SPC-48` | `FR-09` | Happy Path | An agent can target an active space | `Pending` |
| `SPC-49` | `FR-09` | Error Handling | An inactive space is refused | `Pending` |
| `SPC-50` | `FR-09` | Error Handling | The old scope values are refused | `Pending` |
| `SPC-51` | `FR-09` | Happy Path | The project scope still works | `Pending` |
| `SPC-52` | `FR-09` | Edge Case | A dictated memory for another space goes to review | `Pending` |
| `SPC-53` | `FR-09` | Happy Path | The target can be changed in review | `Pending` |
| `SPC-105` | `FR-09` | Happy Path | Review shows the target's remote | `Pending` |
| `SPC-106` | `FR-09` | Error Handling | A retarget without the referenced entry is refused | `Pending` |
| `SPC-107` | `FR-09` | Happy Path | An old team proposal keeps its target | `Pending` |
| `SPC-108` | `FR-09` | Happy Path | An agent proposal for a named space is never saved directly | `Pending` |
| `SPC-132` | `FR-09` | Happy Path | Standalone approve shows and checks the target | `Pending` |
| `SPC-54` | `FR-10` | Edge Case | An identifier in two active spaces is reported | `Pending` |
| `SPC-109` | `FR-10` | Happy Path | The precedence line asks on a tie | `Pending` |
| `SPC-55` | `FR-11` | Happy Path | Search covers only active spaces | `Pending` |
| `SPC-56` | `FR-11` | Happy Path | Search results name their space | `Pending` |
| `SPC-57` | `FR-11` | Happy Path | The space filter limits results | `Pending` |
| `SPC-58` | `FR-11` | Edge Case | A bare identifier in two spaces returns both | `Pending` |
| `SPC-148` | `FR-11` | Edge Case | A project-scope search with no matches hints at the spaces | `Pending` |
| `SPC-149` | `FR-11` | Happy Path | The scope description says to leave it out | `Pending` |
| `SPC-59` | `FR-12` | Happy Path | Review groups proposals by space | `Pending` |
| `SPC-60` | `FR-12` | Happy Path | A pr space approves through a pull request | `Pending` |
| `SPC-61` | `FR-12` | Error Handling | A read-only space refuses approval | `Pending` |
| `SPC-62` | `FR-12` | Happy Path | sync pulls every space | `Pending` |
| `SPC-63` | `FR-12` | Edge Case | One unreachable space does not stop sync | `Pending` |
| `SPC-110` | `FR-12` | Happy Path | push leaves pr and read-only spaces alone | `Pending` |
| `SPC-139` | `FR-12` | Edge Case | A plain Git remote gets the branch name | `Pending` |
| `SPC-147` | `FR-12` | Edge Case | Concurrent pulls on the same space do not race | `Pending` |
| `SPC-163` | `FR-17` | Edge Case | An empty space remote gives a doctor WARN with a hint | `Pending` |
| `SPC-164` | `FR-12` | Edge Case | An empty space remote gives no sync or search warning | `Pending` |
| `SPC-165` | `FR-17` | Error Handling | A space folder that is not a Git repository still FAILs | `Pending` |
| `SPC-64` | `FR-13` | Happy Path | A move to a direct space completes at once | `Pending` |
| `SPC-65` | `FR-13` | Edge Case | A move to a pr space stays pending until merge | `Pending` |
| `SPC-66` | `FR-13` | Happy Path | sync completes a merged move | `Pending` |
| `SPC-67` | `FR-13` | Error Handling | A move onto an existing identifier is refused | `Pending` |
| `SPC-68` | `FR-13` | Error Handling | A move into a read-only space is refused | `Pending` |
| `SPC-111` | `FR-13` | Error Handling | A pending move can be cancelled | `Pending` |
| `SPC-112` | `FR-13` | Edge Case | An interrupted move is completed by sync | `Pending` |
| `SPC-113` | `FR-13` | Error Handling | A move out of a read-only space is refused | `Pending` |
| `SPC-114` | `FR-13` | Happy Path | A pr source removes the entry by its own pull request | `Pending` |
| `SPC-134` | `FR-13` | Error Handling | An edited source stops the move | `Pending` |
| `SPC-140` | `FR-13` | Edge Case | Cancel names a pushed removal branch | `Pending` |
| `SPC-141` | `FR-13` | Error Handling | doctor reports an entry lost from both spaces | `Pending` |
| `SPC-142` | `FR-03` | Happy Path | `space add` without a name asks for it | `Passed` |
| `SPC-143` | `FR-03` | Happy Path | `space add` inside a project turns the space on there | `Passed` |
| `SPC-144` | `FR-03` | Edge Case | A folder typed with `~/` means the home folder | `Passed` |
| `SPC-145` | `FR-15` | Happy Path | An entry of a named space is edited and deleted from the web UI | `Passed` |
| `SPC-146` | `FR-15` | Happy Path | The web page has the Spaces tab and the space filter | `Passed` |
| `SPC-69` | `FR-14` | Happy Path | Export writes portable settings | `Pending` |
| `SPC-70` | `FR-14` | Happy Path | Export leaves out local data | `Pending` |
| `SPC-71` | `FR-14` | Happy Path | Import sets up a new machine | `Pending` |
| `SPC-72` | `FR-14` | Happy Path | Import shows changes before applying | `Pending` |
| `SPC-73` | `FR-14` | Error Handling | A space with another remote is skipped | `Pending` |
| `SPC-74` | `FR-14` | Edge Case | A missing tree client stays a preference | `Pending` |
| `SPC-115` | `FR-14` | Happy Path | Credentials are removed from remotes | `Pending` |
| `SPC-116` | `FR-14` | Happy Path | Path-identified projects are not exported | `Pending` |
| `SPC-117` | `FR-14` | Edge Case | A local-path remote is left out | `Pending` |
| `SPC-118` | `FR-14` | Happy Path | Export defaults to the home folder | `Pending` |
| `SPC-135` | `FR-14` | Error Handling | Enables of a skipped space are not applied | `Pending` |
| `SPC-136` | `FR-14` | Happy Path | A project with a local-path origin is not exported | `Pending` |
| `SPC-152` | `FR-14` | Error Handling | Import refuses a default-space folder that is a repository with another origin | `Pending` |
| `SPC-153` | `FR-14` | Happy Path | Import keeps a default-space repository with the same origin | `Pending` |
| `SPC-155` | `FR-14` | Error Handling | Import refuses a folder inside another repository | `Pending` |
| `SPC-156` | `FR-14` | Error Handling | Import without a remote refuses a repository with other content or a remote | `Pending` |
| `SPC-157` | `FR-14` | Error Handling | Import refuses a repository that follows another remote or pushes elsewhere | `Pending` |
| `SPC-158` | `FR-14` | Edge Case | Import keeps an existing repository only when it can already sync | `Pending` |
| `SPC-159` | `FR-14` | Error Handling | Import refuses a named space folder with another origin | `Pending` |
| `SPC-161` | `FR-14` | Error Handling | Import refuses a repository with other content | `Pending` |
| `SPC-162` | `FR-14` | Error Handling | Import refuses a bare repository and an option-like remote | `Pending` |
| `SPC-75` | `FR-15` | Happy Path | The Spaces tab lists spaces with state | `Pending` |
| `SPC-76` | `FR-15` | Happy Path | Selecting a space shows its entries | `Pending` |
| `SPC-77` | `FR-15` | Happy Path | Projects page toggles a space | `Pending` |
| `SPC-78` | `FR-15` | Happy Path | The edit page moves an entry | `Pending` |
| `SPC-79` | `FR-15` | Happy Path | A space can be added from the web UI | `Pending` |
| `SPC-80` | `FR-15` | Error Handling | A space toggle without the session cookie is refused | `Pending` |
| `SPC-119` | `FR-15` | Error Handling | A space toggle with a foreign Host is refused | `Pending` |
| `SPC-120` | `FR-15` | Error Handling | A space toggle with a foreign Origin is refused | `Pending` |
| `SPC-121` | `FR-15` | Error Handling | A space toggle without the request header is refused | `Pending` |
| `SPC-122` | `FR-15` | Error Handling | New actions are refused in read-only mode | `Pending` |
| `SPC-123` | `FR-15` | Error Handling | A move from the edit page runs the hygiene check | `Pending` |
| `SPC-81` | `FR-16` | Happy Path | Personal becomes the default space | `Pending` |
| `SPC-82` | `FR-16` | Happy Path | Team becomes a space on everywhere | `Pending` |
| `SPC-83` | `FR-16` | Happy Path | Migration keeps the same entries in the index | `Pending` |
| `SPC-84` | `FR-16` | Edge Case | Migration runs once | `Pending` |
| `SPC-85` | `FR-16` | Happy Path | init --undo removes project files | `Pending` |
| `SPC-124` | `FR-16` | Edge Case | A shared identifier no longer stops compile | `Pending` |
| `SPC-125` | `FR-16` | Error Handling | An interrupted migration runs again | `Pending` |
| `SPC-86` | `FR-17` | Happy Path | doctor reports unpushed commits per space | `Pending` |
| `SPC-87` | `FR-17` | Happy Path | doctor reports pending moves | `Pending` |
| `SPC-88` | `FR-17` | Happy Path | stats counts lookups per space | `Pending` |
| `SPC-89` | `FR-18` | Happy Path | The guide explains spaces | `Pending` |
| `SPC-90` | `FR-18` | Happy Path | How it works explains a session's rules | `Pending` |
| `SPC-91` | `FR-19` | Happy Path | Category identifiers name the space | `Pending` |
| `SPC-92` | `FR-19` | Happy Path | Tree commands take a space name | `Pending` |
| `SPC-126` | `FR-19` | Happy Path | Tree auto-update is set per space | `Pending` |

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

#### Scenario SPC-93: auto falls back to a pull request only on branch protection
- **GIVEN:** an `auto` space whose remote refuses the push for a reason other than branch protection
- **WHEN:** the user approves a proposal for it
- **THEN:** the approval reports the push failure naming the space and no proposal branch is pushed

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

#### Scenario SPC-94: pr mode without a remote is refused
- **GIVEN:** no space named acme
- **WHEN:** the user runs `faber-memory space add acme --submit-mode pr --yes` without a remote
- **THEN:** the command stops with a message and acme is not registered

#### Scenario SPC-142: `space add` without a name asks for it
- **GIVEN:** an interactive terminal
- **WHEN:** the user runs `faber-memory space add`, types an invalid name, then `acme`, and presses Enter for the other questions
- **THEN:** the invalid name is refused with the naming rule and acme is registered with the default folder

#### Scenario SPC-143: `space add` inside a project turns the space on there
- **GIVEN:** an interactive terminal inside a Git repository with a remote
- **WHEN:** the user adds acme, answers no to "on everywhere" and presses Enter at "turn it on in this project now?"
- **THEN:** acme is enabled for that project and its index files are written

#### Scenario SPC-144: A folder typed with `~/` means the home folder
- **GIVEN:** the folder answer `~/spaces/acme`
- **WHEN:** the space is added
- **THEN:** its folder is `spaces/acme` inside the user's home folder, not a folder named `~`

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

#### Scenario SPC-133: pr mode needs a remote
- **GIVEN:** space acme without a remote
- **WHEN:** the user runs `faber-memory space set acme submit-mode pr`
- **THEN:** the change is refused and acme stays `auto`

#### Scenario SPC-137: Removing a space orphans its proposals
- **GIVEN:** a pending proposal for acme with remote X, then acme removed and a new acme added with remote Y
- **WHEN:** the user runs `faber-memory approve` for that proposal, alone or in a batch
- **THEN:** it is refused as having no target and nothing is written to Y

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

#### Scenario SPC-95: A project needs no project memory folder
- **GIVEN:** acme enabled in a Git repository without `.faber/memory`
- **WHEN:** the agent calls memory_get with `index:project` there
- **THEN:** it returns the acme section

#### Scenario SPC-96: Each project gets its own project index
- **GIVEN:** acme enabled in project A and beta enabled in project B
- **WHEN:** agents in A and B each call memory_get with `index:project`
- **THEN:** A gets only acme's section and B only beta's

#### Scenario SPC-97: No detected project returns empty with a reason
- **GIVEN:** an MCP server whose roots and working directory are outside any Git repository
- **WHEN:** the agent calls memory_get with `index:project`
- **THEN:** it returns an empty index with the reason "no project detected"

#### Scenario SPC-127: Roots from two repositories give no project
- **GIVEN:** an engine that reports roots inside two different Git repositories
- **WHEN:** the agent calls memory_get with `index:project`
- **THEN:** it returns an empty index with the reason "no project detected"

#### Scenario SPC-128: Credentials are not part of a project identity
- **GIVEN:** two clones of one project, one with origin `https://user:secret@git.example.com/app.git` and one with `git@git.example.com:app.git`
- **WHEN:** acme is enabled in the first
- **THEN:** acme is enabled in the second and the stored identity does not contain `secret`

#### Scenario SPC-160: Settings are backed up before project identities are rewritten
- **GIVEN:** a configuration with an enable under `github.com/Org/App`
- **WHEN:** the configuration is saved twice
- **THEN:** `config.json.pre-lowercase.bak` holds the file as it was before the first save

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
- **GIVEN:** spaces alpha and beta enabled in one project, no pinned entries, 1,000 tokens of flat budget left after reserved guidance, and each space needing 800 tokens of lines
- **WHEN:** the project index is compiled
- **THEN:** each space shows lines worth at most 500 tokens and the closing line is written once

#### Scenario SPC-36: The same inputs give the same bytes
- **GIVEN:** two machines with the same space commits, space list, enables, budgets and tree settings
- **WHEN:** each compiles
- **THEN:** the global and project indexes are byte-identical

#### Scenario SPC-98: The remainder of an uneven split goes to the first space
- **GIVEN:** spaces alpha, beta and gamma enabled, 1,000 tokens of flat budget left, each needing more than 400
- **WHEN:** the project index is compiled
- **THEN:** alpha's share is 334 tokens and beta's and gamma's are 333

#### Scenario SPC-99: An unused share rolls over in section order
- **GIVEN:** spaces alpha and beta enabled, 1,000 tokens left, alpha needing 100 and beta 1,200
- **WHEN:** the project index is compiled
- **THEN:** beta shows lines worth up to 900 tokens

#### Scenario SPC-100: Pinned entries over the budget stop compile
- **GIVEN:** pinned entries of acme and the default space together exceeding the flat budget
- **WHEN:** the global index is compiled
- **THEN:** compile fails naming both spaces and the old index stays

#### Scenario SPC-129: An unused share goes back to an earlier space
- **GIVEN:** spaces alpha and beta enabled, 1,000 tokens left, alpha needing 1,200 and beta 100
- **WHEN:** the project index is compiled
- **THEN:** alpha shows lines worth up to 900 tokens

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
- *Amended by [feature 14](../14-fewer-round-trips/prd.md) (`FRT-01`–`FRT-05`, `FRT-36`): only for remembered project folders that have enabled spaces, which the block names.*

#### Scenario SPC-40: The project index can be fetched
- **GIVEN:** acme enabled in the current project
- **WHEN:** the agent calls memory_get with `index:project`
- **THEN:** it returns the acme section of the project index

#### Scenario SPC-41: No project index returns empty
- **GIVEN:** a project with no enabled space
- **WHEN:** the agent calls memory_get with `index:project`
- **THEN:** it returns an empty project index without an error

#### Scenario SPC-42: User text is kept when the block is written
- **GIVEN:** a `CLAUDE.local.md` with the user's own text
- **WHEN:** the project block is written
- **THEN:** the user's text is unchanged and the block follows it

#### Scenario SPC-43: compile refreshes remembered projects
- **GIVEN:** acme enabled in a remembered project and a new acme entry approved
- **WHEN:** the user runs `faber-memory compile` outside that project
- **THEN:** the project's block lists the new entry

#### Scenario SPC-44: A deleted project folder is forgotten
- **GIVEN:** a remembered project folder that was deleted
- **WHEN:** the user runs `faber-memory compile`
- **THEN:** compile succeeds and the folder is no longer remembered

#### Scenario SPC-45: A folder whose identity changed loses its blocks
- **GIVEN:** a remembered folder with an acme block whose origin now points to another repository without enabled spaces
- **WHEN:** the user runs `faber-memory compile`
- **THEN:** the acme block and the files the tool created there are removed and compile warns naming the folder

#### Scenario SPC-46: doctor reports a stale project block
- **GIVEN:** a project block that differs from the current project index
- **WHEN:** the user runs `faber-memory doctor` inside the project
- **THEN:** doctor reports the stale block naming the engine and suggests `faber-memory compile`

#### Scenario SPC-101: An emptied block's file is removed
- **GIVEN:** a `CLAUDE.local.md` the tool created holding only the acme block
- **WHEN:** acme is disabled in the project
- **THEN:** the file and its exclude line are removed

#### Scenario SPC-102: User text is kept when the block is removed
- **GIVEN:** a `CLAUDE.local.md` with the user's text and the acme block
- **WHEN:** acme is disabled in the project
- **THEN:** the user's text remains and the file is not deleted

#### Scenario SPC-103: A tracked instruction file is not written
- **GIVEN:** a project whose `CLAUDE.local.md` is tracked by Git
- **WHEN:** the user enables acme there
- **THEN:** the tracked file is unchanged and the command warns that acme will not load for Claude Code there, naming the file

#### Scenario SPC-104: Linked worktrees share the exclude line
- **GIVEN:** a project with a linked worktree, acme enabled, and blocks in both folders
- **WHEN:** the linked worktree folder is deleted and the user runs `faber-memory compile`
- **THEN:** the main folder keeps its block and the shared exclude line stays

#### Scenario SPC-130: A block names its project
- **GIVEN:** acme enabled in a project
- **WHEN:** the project block is written
- **THEN:** it names the project identity and tells the agent to ignore it when the repository's remote differs

#### Scenario SPC-131: The MCP server writes the files of an untouched clone
- **GIVEN:** acme enabled for a project and a fresh clone of it never seen by the tool
- **WHEN:** a session starts there and the MCP server starts
- **THEN:** the clone has the Claude Code block and the Antigravity rule file before the next session

#### Scenario SPC-138: The MCP server cleans a reassigned folder
- **GIVEN:** a folder with an acme block whose origin now points to a repository with no enabled spaces
- **WHEN:** the MCP server starts there
- **THEN:** the acme block is removed before the next session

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

#### Scenario SPC-50: The old scope values are refused
- **GIVEN:** a space named team
- **WHEN:** the agent proposes with scope team
- **THEN:** the proposal is refused with a message naming the `space` field

#### Scenario SPC-51: The project scope still works
- **GIVEN:** a project with `.faber/memory`
- **WHEN:** the agent proposes with scope project
- **THEN:** the proposal targets the project scope

#### Scenario SPC-52: A dictated memory for another space goes to review
- **GIVEN:** acme active
- **WHEN:** the user dictates a memory and the agent targets acme
- **THEN:** it is staged for review marked "user asked" and not saved directly

#### Scenario SPC-53: The target can be changed in review
- **GIVEN:** a pending proposal for the default space
- **WHEN:** the user changes its target to acme in review
- **THEN:** the proposal is shown with target acme and acme's remote, still pending

#### Scenario SPC-105: Review shows the target's remote
- **GIVEN:** a pending proposal for acme with remote `https://git.example.com/acme.git`
- **WHEN:** the user runs `faber-memory review`
- **THEN:** the proposal shows acme and that remote

#### Scenario SPC-106: A retarget without the referenced entry is refused
- **GIVEN:** a pending update proposal for an entry that exists only in the default space
- **WHEN:** the user changes its target to acme
- **THEN:** the change is refused and the target stays the default space

#### Scenario SPC-107: An old team proposal keeps its target
- **GIVEN:** a pending proposal with scope team made before migration
- **WHEN:** the user approves it after migration
- **THEN:** it is written to the space team

#### Scenario SPC-108: An agent proposal for a named space is never saved directly
- **GIVEN:** acme active and an agent proposal for acme
- **WHEN:** the proposal is made
- **THEN:** it waits in review and acme has no new commit

#### Scenario SPC-132: Standalone approve shows and checks the target
- **GIVEN:** a pending proposal for acme
- **WHEN:** the user runs `faber-memory approve` with its identifier
- **THEN:** the output names acme and its remote before writing

### FR-10

#### Scenario SPC-54: An identifier in two active spaces is reported
- **GIVEN:** the same identifier in acme and the default space, both active
- **WHEN:** the user runs `faber-memory doctor` in the project
- **THEN:** doctor reports a possible conflict naming both spaces

#### Scenario SPC-109: The precedence line asks on a tie
- **GIVEN:** any index
- **WHEN:** it is compiled
- **THEN:** its precedence line says to ask the user when two non-default spaces disagree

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

#### Scenario SPC-148: A project-scope search with no matches hints at the spaces *(amended by Feature 15 `FR-01`: `project_only: true` is now the advertised filter; legacy `scope: "project"` remains accepted with this same hint)*
- **GIVEN:** an entry in the default space and none in the project that match a query
- **WHEN:** the agent searches for it with scope project
- **THEN:** no results are returned, and a warning names the default space and says to search again without scope; with no match in any active space there is no such warning

#### Scenario SPC-149: The scope description says to leave it out *(superseded by Feature 15 `FR-01` / `RSG-01`: `scope` is removed from `memory_search`'s advertised schema and replaced by `project_only: boolean`)*
- **GIVEN:** the MCP tool list
- **WHEN:** the agent reads memory_search's project-only filter field
- **THEN:** it says to leave it false to cover the project and every active space, and that true excludes all spaces


### FR-12

#### Scenario SPC-59: Review groups proposals by space
- **GIVEN:** pending proposals for the default space and acme
- **WHEN:** the user runs `faber-memory review`
- **THEN:** they are shown under their space names

#### Scenario SPC-60: A pr space approves through a pull request
- **GIVEN:** a space in `pr` mode and a pending proposal for it
- **WHEN:** the user approves it
- **THEN:** a proposal branch is pushed to that space's remote and the link to open its pull request is printed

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

#### Scenario SPC-110: push leaves pr and read-only spaces alone
- **GIVEN:** an `auto` space, a `pr` space and a read-only space, each with local commits
- **WHEN:** the user runs `faber-memory push`
- **THEN:** only the `auto` space is pushed

#### Scenario SPC-139: A plain Git remote gets the branch name
- **GIVEN:** a `pr` space whose remote is a plain Git server with no known pull request page
- **WHEN:** the user approves a proposal for it
- **THEN:** the branch is pushed and the remote and branch name are printed instead of a link

#### Scenario SPC-147: Concurrent pulls on the same space do not race
- **GIVEN:** a remote-backed space with new upstream commits
- **WHEN:** two or more `faber-memory serve` startups or `sync` runs pull the same space folder at the same time
- **THEN:** pulls are serialized per repository without Git `FETCH_HEAD` or ref-lock errors, every caller finishes with no pull warning, and the space clone is at the new upstream commit

#### Scenario SPC-164: An empty space remote gives no sync or search warning
- **GIVEN:** a space whose remote is empty, and an MCP server started with it
- **WHEN:** the server's startup sync runs, or the agent calls `memory_search`
- **THEN:** no pull warning ("no such ref was fetched" or a space-named pull failure) is returned, `sync` exits 0, and the other spaces are searched as usual; once the remote gets its first commit the next sync pulls it; an unreachable remote is still reported, after one time limit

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

#### Scenario SPC-111: A pending move can be cancelled
- **GIVEN:** a pending move to a `pr` space whose pull request was closed without merging
- **WHEN:** the user runs `faber-memory move --cancel` for that entry
- **THEN:** the move is no longer pending and the entry stays in the source

#### Scenario SPC-112: An interrupted move is completed by sync
- **GIVEN:** a move whose entry is live in the target but still in the source
- **WHEN:** the user runs `faber-memory sync`
- **THEN:** the entry is removed from the source

#### Scenario SPC-113: A move out of a read-only space is refused
- **GIVEN:** an entry in a read-only space
- **WHEN:** the user moves it to the default space
- **THEN:** the move is refused and nothing changes

#### Scenario SPC-114: A pr source removes the entry by its own pull request
- **GIVEN:** an entry in a `pr` space and the default space, with a remote, as target
- **WHEN:** the user moves it
- **THEN:** the entry is committed and pushed in the default space and a proposal branch removing it is pushed to the source

#### Scenario SPC-134: An edited source stops the move
- **GIVEN:** a pending move whose source entry was edited after the move started
- **WHEN:** the target becomes live and the user runs `faber-memory sync`
- **THEN:** both copies stay and sync reports a move conflict

#### Scenario SPC-140: Cancel names a pushed removal branch
- **GIVEN:** a pending move whose removal branch was already pushed to its `pr` source
- **WHEN:** the user runs `faber-memory move --cancel` for that entry
- **THEN:** the output names the removal branch and tells the user to close its pull request

#### Scenario SPC-141: doctor reports an entry lost from both spaces
- **GIVEN:** a cancelled move whose already pushed removal pull request merged after the target copy was removed
- **WHEN:** the user runs `faber-memory doctor`
- **THEN:** doctor reports the entry and the last commit that held it

### FR-14

#### Scenario SPC-69: Export writes portable settings
- **GIVEN:** spaces, enables, budgets and a tree client
- **WHEN:** the user runs `faber-memory config export`
- **THEN:** the file lists the spaces with remotes, the enables by project identity, the budgets and the tree preferences

#### Scenario SPC-70: Export leaves out local data
- **GIVEN:** space acme in folder `/work/acme`, recorded lookups, and a pending proposal
- **WHEN:** the user exports
- **THEN:** the file does not contain `/work/acme`, any lookup count or the proposal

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

#### Scenario SPC-115: Credentials are removed from remotes
- **GIVEN:** space acme with remote `https://user:secret@git.example.com/acme.git`
- **WHEN:** the user exports
- **THEN:** the file names `https://git.example.com/acme.git` and does not contain `secret`

#### Scenario SPC-116: Path-identified projects are not exported
- **GIVEN:** acme enabled in a project without a remote
- **WHEN:** the user exports
- **THEN:** the file has no enable for that project

#### Scenario SPC-117: A local-path remote is left out
- **GIVEN:** space acme whose remote is `file:///srv/acme.git`
- **WHEN:** the user exports
- **THEN:** acme is exported without a remote and the command reports it

#### Scenario SPC-118: Export defaults to the home folder
- **GIVEN:** the user inside a project repository
- **WHEN:** the user runs `faber-memory config export`
- **THEN:** the file is written to the home folder and the project has no new file

#### Scenario SPC-150: Project identity ignores path case on GitHub and GitLab
- **GIVEN:** remotes `https://github.com/Org/App.git`, `git@github.com:org/app.git` and `https://git.example.com/Org/App.git`
- **WHEN:** their project identities are computed
- **THEN:** the first two are both `github.com/org/app`, and the third keeps its case

#### Scenario SPC-151: Enables under an old mixed-case identity still apply
- **GIVEN:** a configuration with acme enabled under `github.com/Org/App` and another entry under `github.com/org/app`
- **WHEN:** the configuration is read and the user runs `faber-memory space` in a clone whose origin is `https://github.com/ORG/App.git`
- **THEN:** one project `github.com/org/app` holds the enables of both entries, and acme is shown as on

#### Scenario SPC-154: An imported mixed-case project identity merges into the lower-case one
- **GIVEN:** an export that enables acme in `github.com/Org/App`
- **WHEN:** the user imports it
- **THEN:** the enable is stored under `github.com/org/app`

#### Scenario SPC-152: Import refuses a default-space folder that is a repository with another origin
- **GIVEN:** the default space's folder already is a Git repository whose `origin` differs from the export's remote
- **WHEN:** the user imports
- **THEN:** import reports an error for the default space, the repository and its `origin` are untouched, and no default space is configured

#### Scenario SPC-153: Import keeps a default-space repository with the same origin
- **GIVEN:** the default space's folder already is a Git repository whose `origin` is the export's remote
- **WHEN:** the user imports
- **THEN:** the repository is kept as it is and becomes the default space

#### Scenario SPC-155: Import refuses a folder inside another repository
- **GIVEN:** a chosen folder that is a subfolder of a code repository
- **WHEN:** the user imports
- **THEN:** that space is reported and not configured, and the code repository gets no remote

#### Scenario SPC-156: Import without a remote refuses a repository with other content or a remote
- **GIVEN:** an export whose default space has no remote and a chosen folder that is a code repository, or a memory repository with a remote
- **WHEN:** the user imports
- **THEN:** the default space is reported and not configured

#### Scenario SPC-157: Import refuses a repository that follows another remote or pushes elsewhere
- **GIVEN:** an existing memory repository with another remote and no `origin`, or with an `origin` push address of another repository
- **WHEN:** the user imports
- **THEN:** the space is reported and the repository remotes are unchanged

#### Scenario SPC-158: Import keeps an existing repository only when it can already sync
- **GIVEN:** a remote with commits and existing clones of it: one without `origin`, one without an upstream, one following another remote, one behind the remote without having fetched it, one whose tracked branch is gone from the remote, and one up to date
- **WHEN:** the user imports each
- **THEN:** only the up-to-date clone becomes the default space and `sync` succeeds, and the others are refused with their Git configuration and refs unchanged

#### Scenario SPC-159: Import refuses a named space folder with another origin
- **GIVEN:** a chosen folder for space acme whose `origin` is not the export remote for acme
- **WHEN:** the user imports
- **THEN:** acme is reported and not configured

#### Scenario SPC-161: Import refuses a repository with other content
- **GIVEN:** a chosen folder that is a repository holding code and no memory entries
- **WHEN:** the user imports
- **THEN:** the space is reported and not configured

#### Scenario SPC-162: Import refuses a bare repository and an option-like remote
- **GIVEN:** a chosen folder that is a bare repository, or an export remote that starts with `-`
- **WHEN:** the user imports
- **THEN:** the space is reported, nothing is run or created, and it is not configured

#### Scenario SPC-135: Enables of a skipped space are not applied
- **GIVEN:** a local acme with remote X and an export naming acme with remote Y and acme enabled in project P
- **WHEN:** the user imports
- **THEN:** acme is not enabled in P

#### Scenario SPC-136: A project with a local-path origin is not exported
- **GIVEN:** acme enabled in a project whose origin is `/srv/app.git`
- **WHEN:** the user exports
- **THEN:** the file has no enable for that project

### FR-15

#### Scenario SPC-75: The Spaces tab lists spaces with state
- **GIVEN:** the default space and acme
- **WHEN:** the user opens the web UI
- **THEN:** the Spaces tab shows both, the default first, with entry counts, activation, remote and sync state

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

#### Scenario SPC-80: A space toggle without the session cookie is refused
- **GIVEN:** the web UI running and acme off in a remembered project
- **WHEN:** a request to enable acme there arrives without the session cookie
- **THEN:** it gets 401 and the project's enables and files are unchanged

#### Scenario SPC-119: A space toggle with a foreign Host is refused
- **GIVEN:** the web UI running
- **WHEN:** a request to enable acme carries a valid cookie and another Host
- **THEN:** it gets 403 and nothing changes on disk or in Git

#### Scenario SPC-120: A space toggle with a foreign Origin is refused
- **GIVEN:** the web UI running
- **WHEN:** a request to enable acme carries a valid cookie and another Origin
- **THEN:** it gets 403 and nothing changes on disk or in Git

#### Scenario SPC-121: A space toggle without the request header is refused
- **GIVEN:** the web UI running
- **WHEN:** a request to enable acme carries a valid cookie and no request header
- **THEN:** it gets 403 and nothing changes on disk or in Git

#### Scenario SPC-122: New actions are refused in read-only mode
- **GIVEN:** the web UI in read-only mode
- **WHEN:** the user adds a space, toggles a space or moves an entry
- **THEN:** each gets 403 and nothing changes on disk or in Git

#### Scenario SPC-123: A move from the edit page runs the hygiene check
- **GIVEN:** an edit that adds a machine path to an entry and picks acme in the dropdown
- **WHEN:** the user saves
- **THEN:** the save is blocked with the hygiene message and no move starts

#### Scenario SPC-145: An entry of a named space is edited and deleted from the web UI
- **GIVEN:** a local-only space acme (not named `team`) with an entry, not on in the server's folder
- **WHEN:** the user opens, edits and then deletes the entry from the web UI
- **THEN:** the edit and the removal are committed in acme's folder, and the default space is unchanged

#### Scenario SPC-146: The web page has the Spaces tab and the space filter
- **GIVEN:** the web UI
- **WHEN:** the page loads
- **THEN:** it has a Spaces tab with the add-space form and the projects list, a space filter on Browse, and a space choice in the edit form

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
- **GIVEN:** an installation with personal and team entries whose listed lines used the whole flat budget without a closing line
- **WHEN:** the new version compiles
- **THEN:** the global index lists the same entries as before, under space headings, with no closing line

#### Scenario SPC-84: Migration runs once
- **GIVEN:** a migrated installation
- **WHEN:** the new version runs again
- **THEN:** no migration note is printed and nothing changes

#### Scenario SPC-85: init --undo removes project files
- **GIVEN:** project blocks and files created by the tool
- **WHEN:** the user runs `faber-memory init --undo`
- **THEN:** those blocks and tool-created files are removed

#### Scenario SPC-124: A shared identifier no longer stops compile
- **GIVEN:** the same identifier in the personal and team stores
- **WHEN:** the new version compiles
- **THEN:** the index lists it in both sections and `faber-memory doctor` reports a possible conflict

#### Scenario SPC-125: An interrupted migration runs again
- **GIVEN:** a migration whose configuration was written but whose first compile failed
- **WHEN:** the new version starts again
- **THEN:** migration runs again, the result is the same configuration, and the migration is recorded only once compile succeeds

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

#### Scenario SPC-163: An empty space remote gives a doctor WARN with a hint
- **GIVEN:** a configured space (a named space, or the team root of an older setup) whose remote holds no commit yet, so its clone has no HEAD commit
- **WHEN:** the user runs `faber-memory doctor`
- **THEN:** the check reports WARN, not FAIL, with one line saying the space remote is empty and a hint to push a first commit and run `faber-memory sync`; the state is reported once per space

#### Scenario SPC-165: A space folder that is not a Git repository still FAILs
- **GIVEN:** a configured space whose folder is missing or is not a Git repository
- **WHEN:** the user runs `faber-memory doctor`
- **THEN:** the spaces check reports FAIL; only the empty-remote state of SPC-163 is downgraded to WARN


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
- **GIVEN:** a valid tree in space acme, on everywhere, whose lines exceed its flat share
- **WHEN:** the global index is compiled
- **THEN:** its categories use `cat:acme:` identifiers

#### Scenario SPC-92: Tree commands take a space name
- **GIVEN:** a space acme
- **WHEN:** the user runs `faber-memory tree status acme`
- **THEN:** it reports acme's tree

#### Scenario SPC-126: Tree auto-update is set per space
- **GIVEN:** the default space and an `auto` space and a `pr` space, both on everywhere
- **WHEN:** the user runs `faber-memory init`
- **THEN:** auto-update is asked for the default and the `auto` space only, and is off for the `pr` space
