---
id: feature.category-tree-index.acceptance_criteria
type: acceptance_criteria
feature: category-tree-index
status: approved
last_updated: 2026-12-24
---

# FaberSEP Memory: Category Tree Index — Acceptance Criteria (BDD)

> **Purpose:** Testable contract for [the PRD](prd.md). Scenario IDs use the `CTI-` prefix. Stores are spaces ([feature 11](../11-spaces/prd.md)): "personal" means the default space (named `personal`) and "team" means a named space called `team`, on everywhere unless a scenario says otherwise; "scope" in a GIVEN means that space. Scenarios that involve a model use a scripted stand-in client that returns fixed answers and records what it received; one manual smoke run per supported client is done before release (PRD DEP-01).

---

## 1. Scenario Coverage & Traceability Matrix

| Scenario ID | Requirement | Group | Summary | Status |
| :--- | :--- | :--- | :--- | :--- |
| `CTI-001` | `FR-01` | Happy Path | A pinned line entry is printed in tree mode | `Pending` |
| `CTI-002` | `FR-01` | Happy Path | A body entry is printed with its body in tree mode | `Pending` |
| `CTI-003` | `FR-01` | Edge Case | A search-only entry is never printed or placed | `Pending` |
| `CTI-004` | `FR-01` | Error Handling | Pinned entries over the flat budget fail compile | `Pending` |
| `CTI-005` | `FR-01` | Happy Path | The propose tool offers line and always to agents | `Pending` |
| `CTI-006` | `FR-01` | Edge Case | A lesson proposal with none is still accepted | `Pending` |
| `CTI-007` | `FR-01` | Edge Case | The feature 06 floor keeps always | `Pending` |
| `CTI-008` | `FR-01` | Edge Case | The feature 06 floor still raises agent rules | `Pending` |
| `CTI-009` | `FR-01` | Edge Case | Existing entries keep their meaning | `Pending` |
| `CTI-010` | `FR-02` | Happy Path | A store that fits compiles to the same bytes as feature 11's flat output | `Pending` |
| `CTI-011` | `FR-02` | Happy Path | Overflow without a tree does not fail compile | `Pending` |
| `CTI-012` | `FR-02` | Happy Path | Overflow writes the closing line | `Pending` |
| `CTI-013` | `FR-02` | Edge Case | Overflow keeps the identifier order and fills the budget | `Pending` |
| `CTI-014` | `FR-02` | Happy Path | Two overflowing flat scopes share the flat budget | `Pending` |
| `CTI-015` | `FR-02` | Edge Case | The closing line appears once | `Pending` |
| `CTI-016` | `FR-02` | Happy Path | Compile prints the hidden count but the index does not | `Pending` |
| `CTI-017` | `FR-02` | Happy Path | Compile warns at 80% of the flat budget | `Pending` |
| `CTI-018` | `FR-02` | Edge Case | No early warning when a tree exists | `Pending` |
| `CTI-019` | `FR-02` | Happy Path | Approve is not held back by listed overflow | `Pending` |
| `CTI-020` | `FR-02` | Happy Path | A direct save is not held back by listed overflow | `Pending` |
| `CTI-021` | `FR-02` | Error Handling | A direct save is staged when pinned entries would overflow | `Pending` |
| `CTI-192` | `FR-02` | Edge Case | Three flat spaces share the flat budget | `Pending` |
| `CTI-204` | `FR-02` | Edge Case | Pinned entries that fill the budget exactly still get the closing line | `Pending` |
| `CTI-022` | `FR-03` | Happy Path | The tree is read from the committed state | `Pending` |
| `CTI-023` | `FR-03` | Error Handling | An invalid category slug makes the tree invalid | `Pending` |
| `CTI-024` | `FR-03` | Error Handling | Duplicate category identifiers make the tree invalid | `Pending` |
| `CTI-025` | `FR-03` | Error Handling | A branch with members makes the tree invalid | `Pending` |
| `CTI-026` | `FR-03` | Error Handling | More than 3 levels makes the tree invalid | `Pending` |
| `CTI-027` | `FR-03` | Error Handling | A parent cycle makes the tree invalid | `Pending` |
| `CTI-028` | `FR-03` | Error Handling | A tree of an unknown format version is ignored | `Pending` |
| `CTI-029` | `FR-03` | Edge Case | An entry in more than 3 leaves uses the first 3 | `Pending` |
| `CTI-030` | `FR-03` | Edge Case | The first-3 rule is the same everywhere | `Pending` |
| `CTI-031` | `FR-03` | Happy Path | Category identifiers carry the store's scope | `Pending` |
| `CTI-032` | `FR-03` | Happy Path | A changed member summary makes its leaf stale | `Pending` |
| `CTI-033` | `FR-03` | Happy Path | A changed subcategory description makes its parent stale | `Pending` |
| `CTI-034` | `FR-03` | Happy Path | The tree file holds no dates, counts or machine paths | `Pending` |
| `CTI-035` | `FR-03` | Error Handling | An entry identifier in the category namespace is rejected | `Pending` |
| `CTI-036` | `FR-04` | Happy Path | Tree mode is used when the flat index does not fit and a tree exists | `Pending` |
| `CTI-037` | `FR-04` | Edge Case | A store that fits stays flat even with a tree | `Pending` |
| `CTI-038` | `FR-04` | Happy Path | A scope with a tree switches, a scope without one stays flat | `Pending` |
| `CTI-039` | `FR-04` | Edge Case | Both scopes switch when both have trees | `Pending` |
| `CTI-040` | `FR-04` | Happy Path | Two tree scopes share the slice evenly | `Pending` |
| `CTI-041` | `FR-04` | Happy Path | A scope that needs less gives the rest to the other | `Pending` |
| `CTI-042` | `FR-04` | Happy Path | A branch category line has the documented form | `Pending` |
| `CTI-043` | `FR-04` | Edge Case | A leaf category line has no inside part | `Pending` |
| `CTI-044` | `FR-04` | Happy Path | Categories are in identifier order | `Pending` |
| `CTI-045` | `FR-04` | Happy Path | An always-open leaf prints its members | `Pending` |
| `CTI-046` | `FR-04` | Happy Path | An always-open branch prints its subcategories | `Pending` |
| `CTI-047` | `FR-04` | Happy Path | Unplaced entries are printed as lines | `Pending` |
| `CTI-048` | `FR-04` | Happy Path | The guidance line is written once | `Pending` |
| `CTI-049` | `FR-04` | Edge Case | Always-open blocks are dropped first | `Pending` |
| `CTI-050` | `FR-04` | Edge Case | Inside parts are dropped next | `Pending` |
| `CTI-051` | `FR-04` | Edge Case | Unplaced lines are dropped before category lines | `Pending` |
| `CTI-052` | `FR-04` | Edge Case | Category lines are dropped last | `Pending` |
| `CTI-053` | `FR-04` | Happy Path | Any drop writes the closing line and a warning | `Pending` |
| `CTI-054` | `FR-04` | Edge Case | A slice too small for one category shows only the closing and guidance lines | `Pending` |
| `CTI-055` | `FR-04` | Edge Case | A deprecated member is skipped | `Pending` |
| `CTI-056` | `FR-04` | Edge Case | A category with nothing to show is hidden | `Pending` |
| `CTI-057` | `FR-04` | Happy Path | Two machines at one commit render the same tree | `Pending` |
| `CTI-058` | `FR-04` | Error Handling | compile --check fails when the tree section is out of date | `Pending` |
| `CTI-059` | `FR-04` | Edge Case | A large inlined tree-mode index in Codex's global file is written whole without a size warning | `Pending` |
| `CTI-193` | `FR-04` | Happy Path | A project index renders its own trees | `Pending` |
| `CTI-060` | `FR-05` | Happy Path | Opening a leaf lists its members | `Pending` |
| `CTI-061` | `FR-05` | Happy Path | Opening a branch lists its subcategories | `Pending` |
| `CTI-062` | `FR-05` | Edge Case | A leaf view has no bodies | `Pending` |
| `CTI-063` | `FR-05` | Happy Path | The same slug in two stores opens two categories | `Pending` |
| `CTI-064` | `FR-05` | Happy Path | Categories and entries can be fetched together | `Pending` |
| `CTI-065` | `FR-05` | Error Handling | An unknown category is reported, the rest returned | `Pending` |
| `CTI-066` | `FR-05` | Happy Path | Tool descriptions explain category identifiers | `Pending` |
| `CTI-067` | `FR-05` | Happy Path | Category opens are recorded | `Pending` |
| `CTI-194` | `FR-05` | Edge Case | A member held by two active spaces is space-qualified | `Pending` |
| `CTI-195` | `FR-05` | Error Handling | A category of an inactive space is not found | `Pending` |
| `CTI-068` | `FR-06` | Happy Path | A category matches a search | `Pending` |
| `CTI-069` | `FR-06` | Edge Case | At most 3 categories, outside the entry limit | `Pending` |
| `CTI-070` | `FR-06` | Edge Case | Categories never take inlined-body slots | `Pending` |
| `CTI-071` | `FR-06` | Edge Case | An empty-query listing shows no categories | `Pending` |
| `CTI-072` | `FR-06` | Edge Case | The scope filter applies to categories | `Pending` |
| `CTI-073` | `FR-06` | Edge Case | A project-scope search shows no categories | `Pending` |
| `CTI-074` | `FR-06` | Edge Case | A type filter leaves categories out | `Pending` |
| `CTI-075` | `FR-06` | Edge Case | Categories are not counted in the total | `Pending` |
| `CTI-076` | `FR-06` | Error Handling | An invalid tree gives no categories in search | `Pending` |
| `CTI-077` | `FR-06` | Error Handling | An invalid tree gives no category views | `Pending` |
| `CTI-078` | `FR-06` | Happy Path | Entry results show their leaf paths | `Pending` |
| `CTI-079` | `FR-07` | Happy Path | Installed clients are detected | `Pending` |
| `CTI-080` | `FR-07` | Happy Path | The default is the first detected client and its cheapest known model | `Pending` |
| `CTI-081` | `FR-07` | Happy Path | The user chooses a client and model | `Pending` |
| `CTI-082` | `FR-07` | Error Handling | Choosing a client that is not installed is refused | `Pending` |
| `CTI-083` | `FR-07` | Happy Path | Only identifiers, types and summaries are sent | `Pending` |
| `CTI-084` | `FR-07` | Happy Path | The client runs in an empty temporary directory that is removed | `Pending` |
| `CTI-085` | `FR-07` | Error Handling | A call over the time limit is stopped | `Pending` |
| `CTI-086` | `FR-07` | Error Handling | No installed client gives guidance | `Pending` |
| `CTI-087` | `FR-08` | Happy Path | The build shows its cost and asks first | `Pending` |
| `CTI-088` | `FR-08` | Happy Path | --yes skips the question | `Pending` |
| `CTI-089` | `FR-08` | Edge Case | A store that fits needs no tree | `Pending` |
| `CTI-090` | `FR-08` | Edge Case | --force builds anyway | `Pending` |
| `CTI-091` | `FR-08` | Edge Case | Input over the cap needs explicit consent | `Pending` |
| `CTI-092` | `FR-08` | Happy Path | --allow-large builds over the cap | `Pending` |
| `CTI-093` | `FR-08` | Happy Path | Large input is sent in batches and merged | `Pending` |
| `CTI-094` | `FR-08` | Error Handling | A merge answer that is not a partition is invalid | `Pending` |
| `CTI-095` | `FR-08` | Happy Path | Group metadata larger than a batch is merged in rounds | `Pending` |
| `CTI-096` | `FR-08` | Happy Path | Merged groups have no duplicate members | `Pending` |
| `CTI-097` | `FR-08` | Edge Case | Split and merge stop after two passes | `Pending` |
| `CTI-098` | `FR-08` | Error Handling | A split that puts an entry in 4 leaves is invalid | `Pending` |
| `CTI-099` | `FR-08` | Edge Case | High average membership gives a warning | `Pending` |
| `CTI-100` | `FR-08` | Happy Path | Every entry is placed one to three times | `Pending` |
| `CTI-101` | `FR-08` | Happy Path | An oversized leaf is split | `Pending` |
| `CTI-102` | `FR-08` | Happy Path | A small leaf is merged | `Pending` |
| `CTI-103` | `FR-08` | Happy Path | Too many top-level categories are grouped into a level | `Pending` |
| `CTI-104` | `FR-08` | Edge Case | The level decision counts the inside parts | `Pending` |
| `CTI-105` | `FR-08` | Happy Path | A branch view stays within 500 tokens | `Pending` |
| `CTI-106` | `FR-08` | Error Handling | An invalid answer is sent back once | `Pending` |
| `CTI-107` | `FR-08` | Error Handling | Two invalid answers stop the build | `Pending` |
| `CTI-108` | `FR-08` | Error Handling | An invented identifier is invalid | `Pending` |
| `CTI-109` | `FR-08` | Error Handling | A secret in a description is rejected | `Pending` |
| `CTI-110` | `FR-08` | Error Handling | An interrupted build leaves nothing | `Pending` |
| `CTI-111` | `FR-08` | Happy Path | A successful build creates a proposal and a summary | `Pending` |
| `CTI-196` | `FR-08` | Happy Path | Spaces that overflow together need a tree | `Pending` |
| `CTI-197` | `FR-08` | Error Handling | A merge round without progress stops the build | `Pending` |
| `CTI-198` | `FR-08` | Edge Case | An oversized leaf after two passes is accepted with a warning | `Pending` |
| `CTI-199` | `FR-08` | Error Handling | A user client without access settings needs confirmation | `Pending` |
| `CTI-112` | `FR-09` | Happy Path | Approving an entry places it in the same commit | `Pending` |
| `CTI-113` | `FR-09` | Happy Path | An entry that fits nowhere goes to General | `Pending` |
| `CTI-114` | `FR-09` | Happy Path | General splits like any leaf | `Pending` |
| `CTI-115` | `FR-09` | Happy Path | One approve run places all its entries in one pass | `Pending` |
| `CTI-116` | `FR-09` | Happy Path | A leaf that grows over the limit is split | `Pending` |
| `CTI-117` | `FR-09` | Happy Path | A changed summary is re-placed | `Pending` |
| `CTI-118` | `FR-09` | Happy Path | A deprecated entry is taken out | `Pending` |
| `CTI-119` | `FR-09` | Error Handling | A failing model does not block the approve | `Pending` |
| `CTI-120` | `FR-09` | Edge Case | Auto-update off calls no model | `Pending` |
| `CTI-121` | `FR-09` | Edge Case | No tree means no placement | `Pending` |
| `CTI-122` | `FR-09` | Happy Path | tree update shows its cost and asks first | `Pending` |
| `CTI-123` | `FR-09` | Edge Case | Reaching the depth limit splits the branch under its parent | `Pending` |
| `CTI-124` | `FR-09` | Edge Case | A depth-limit overflow that cannot be split is accepted and reported | `Pending` |
| `CTI-125` | `FR-09` | Happy Path | tree update places all unplaced entries | `Pending` |
| `CTI-126` | `FR-09` | Happy Path | tree update refreshes stale descriptions | `Pending` |
| `CTI-127` | `FR-09` | Edge Case | A direct save calls no model | `Pending` |
| `CTI-128` | `FR-09` | Edge Case | Sync calls no model | `Pending` |
| `CTI-129` | `FR-09` | Happy Path | A large General suggests a full build | `Pending` |
| `CTI-130` | `FR-09` | Happy Path | Many update-created leaves suggest a full build | `Pending` |
| `CTI-131` | `FR-09` | Happy Path | Team pull request mode keeps entry pull requests free of tree changes | `Pending` |
| `CTI-132` | `FR-09` | Happy Path | In pull request mode the tree goes on its own branch | `Pending` |
| `CTI-133` | `FR-09` | Error Handling | A fallback to a pull request branch drops the tree change | `Pending` |
| `CTI-134` | `FR-09` | Happy Path | Team direct push carries the tree change with the entry | `Pending` |
| `CTI-135` | `FR-09` | Error Handling | A team push rejected over the tree file pushes the entry alone | `Pending` |
| `CTI-136` | `FR-09` | Happy Path | Auto-update defaults depend on the store | `Pending` |
| `CTI-200` | `FR-09` | Edge Case | A dictated save left out of the index says so | `Pending` |
| `CTI-201` | `FR-09` | Edge Case | Auto-update over the input cap is skipped | `Pending` |
| `CTI-202` | `FR-09` | Error Handling | No client means no automatic placement | `Pending` |
| `CTI-205` | `FR-09` | Edge Case | A flat-mode dictated save left out of the index says so | `Pending` |
| `CTI-206` | `FR-09` | Edge Case | An update can place an entry in a category that is still dropped | `Pending` |
| `CTI-208` | `FR-09` | Edge Case | An approve run that reaches the input cap during repair stops | `Pending` |
| `CTI-137` | `FR-10` | Happy Path | A build does not change the active store | `Pending` |
| `CTI-138` | `FR-10` | Happy Path | Review shows a readable tree change | `Pending` |
| `CTI-139` | `FR-10` | Happy Path | Approving a personal tree proposal commits it | `Pending` |
| `CTI-140` | `FR-10` | Happy Path | Approving a team tree proposal follows the submit mode | `Pending` |
| `CTI-141` | `FR-10` | Happy Path | Rejecting discards it | `Pending` |
| `CTI-142` | `FR-10` | Edge Case | A proposal built on an older commit drops missing members | `Pending` |
| `CTI-143` | `FR-10` | Edge Case | Entries added since the build stay unplaced | `Pending` |
| `CTI-144` | `FR-10` | Error Handling | A proposal that no longer passes the checks is refused | `Pending` |
| `CTI-145` | `FR-10` | Edge Case | Only one tree proposal per scope | `Pending` |
| `CTI-203` | `FR-10` | Error Handling | A tree proposal built on an older tree is refused | `Pending` |
| `CTI-207` | `FR-10` | Edge Case | An oversized leaf is approved with a warning and opens whole | `Pending` |
| `CTI-146` | `FR-11` | Happy Path | Creating a category in the web UI makes a proposal | `Pending` |
| `CTI-147` | `FR-11` | Happy Path | Moving an entry in the web UI makes a proposal | `Pending` |
| `CTI-148` | `FR-11` | Happy Path | The page shows the rendered section and size while editing | `Pending` |
| `CTI-149` | `FR-11` | Happy Path | The page shows stale categories and the responsibility note | `Pending` |
| `CTI-150` | `FR-11` | Error Handling | Tree page actions need the web UI session | `Pending` |
| `CTI-151` | `FR-11` | Happy Path | tree check lists every problem and changes nothing | `Pending` |
| `CTI-152` | `FR-11` | Edge Case | A committed hand-made tree that breaks a limit still renders | `Pending` |
| `CTI-153` | `FR-12` | Happy Path | tree status shows the scope's state | `Pending` |
| `CTI-154` | `FR-12` | Edge Case | tree status changes nothing | `Pending` |
| `CTI-155` | `FR-13` | Happy Path | Doctor warns about tree problems | `Pending` |
| `CTI-156` | `FR-13` | Happy Path | Doctor warns when nearly full without a tree | `Pending` |
| `CTI-157` | `FR-13` | Error Handling | Doctor fails on an invalid tree file | `Pending` |
| `CTI-158` | `FR-13` | Happy Path | Doctor warns about high average membership | `Pending` |
| `CTI-159` | `FR-13` | Happy Path | Doctor warns when the chosen client is missing | `Pending` |
| `CTI-160` | `FR-13` | Happy Path | Stats reports category opens | `Pending` |
| `CTI-161` | `FR-14` | Happy Path | The library does not depend on memory code | `Pending` |
| `CTI-162` | `FR-14` | Happy Path | The library builds a tree from generic items with the stand-in | `Pending` |
| `CTI-163` | `FR-14` | Happy Path | The library places one item | `Pending` |
| `CTI-164` | `FR-14` | Happy Path | The library summarises a text and a set of summaries | `Pending` |
| `CTI-165` | `FR-14` | Happy Path | The caller's line renderer and token estimator are used | `Pending` |
| `CTI-166` | `FR-14` | Happy Path | Items with a sort key are ordered by it | `Pending` |
| `CTI-167` | `FR-14` | Happy Path | Rendering and validation call no model | `Pending` |
| `CTI-168` | `FR-14` | Happy Path | The library has no runtime dependency | `Pending` |
| `CTI-169` | `FR-14` | Happy Path | The library states its format version | `Pending` |
| `CTI-170` | `FR-14` | Happy Path | The architecture document lists the library | `Pending` |
| `CTI-171` | `FR-15` | Happy Path | Defaults apply when nothing is set | `Pending` |
| `CTI-172` | `FR-15` | Error Handling | An out-of-range tree slice fails compile | `Pending` |
| `CTI-173` | `FR-15` | Error Handling | An out-of-range leaf limit fails compile | `Pending` |
| `CTI-174` | `FR-15` | Happy Path | Auto-update can be turned off for one store | `Pending` |
| `CTI-175` | `FR-15` | Error Handling | An unknown client name fails compile | `Pending` |
| `CTI-176` | `FR-15` | Edge Case | A supported client that is not installed does not fail compile | `Pending` |
| `CTI-177` | `FR-16` | Happy Path | The guide explains tree mode | `Pending` |
| `CTI-178` | `FR-16` | Happy Path | The master PRD states the index size | `Pending` |
| `CTI-179` | `FR-16` | Happy Path | The visual explainer covers every step | `Pending` |
| `CTI-180` | `FR-07` | Happy Path | A user client definition is detected and used | `Pending` |
| `CTI-181` | `FR-07` | Happy Path | A user definition replaces a built-in one of the same name | `Pending` |
| `CTI-182` | `FR-07` | Happy Path | Detection follows the default order | `Pending` |
| `CTI-209` | `FR-07` | Error Handling | --yes does not confirm an unrestricted user client | `Pending` |
| `CTI-210` | `FR-07` | Error Handling | A changed user client is confirmed again | `Pending` |
| `CTI-211` | `FR-07` | Error Handling | A prompt failing hygiene is not sent | `Pending` |
| `CTI-183` | `FR-15` | Error Handling | A malformed user client definition fails compile | `Pending` |
| `CTI-184` | `FR-17` | Happy Path | Init asks for the tree client and model as a numbered list | `Pending` |
| `CTI-185` | `FR-17` | Happy Path | Init asks for auto-update per store | `Pending` |
| `CTI-186` | `FR-17` | Edge Case | Init does not ask auto-update for a team store in pull request mode | `Pending` |
| `CTI-187` | `FR-17` | Happy Path | A rerun of init offers the current values | `Pending` |
| `CTI-188` | `FR-17` | Edge Case | Init without a terminal uses defaults and says so | `Pending` |
| `CTI-189` | `FR-17` | Edge Case | Init with no detected client shows a notice | `Pending` |
| `CTI-190` | `FR-17` | Happy Path | Init --preview lists the questions without writing | `Pending` |
| `CTI-191` | `FR-17` | Happy Path | Init "none for now" stores no client | `Pending` |
| `CTI-212` | `FR-07` | Happy Path | The built-in Codex models are ones the installed Codex lists | `Pending` |

---

## 2. BDD Authoring Rules

1. **Behavior Over Implementation:** observable command output, index text, files, commits and tool answers only.
2. **Atomic Scenarios:** one outcome per scenario.
3. **Observable Assertions:** exact lines, exit codes and file states.
4. **Deterministic models:** every model answer in a scenario comes from the scripted stand-in.

---

## 3. Detailed BDD Scenarios

### Group A: Entry modes (FR-01)

#### Scenario CTI-001: A pinned line entry is printed in tree mode
- **GIVEN:** a scope in tree mode with an entry marked `always`
- **WHEN:** the user runs `faber-memory compile`
- **THEN:** the entry's line appears in the scope's pinned lines, outside the categories block

#### Scenario CTI-002: A body entry is printed with its body in tree mode
- **GIVEN:** a scope in tree mode with an entry marked `body`
- **WHEN:** the user runs `faber-memory compile`
- **THEN:** the entry's body appears in the index

#### Scenario CTI-003: A search-only entry is never printed or placed
- **GIVEN:** a scope in tree mode with an entry marked `none` and auto-update on
- **WHEN:** the user approves that entry
- **THEN:** the entry is not in the index and no category lists it

#### Scenario CTI-004: Pinned entries over the flat budget fail compile
- **GIVEN:** pinned entries whose lines alone exceed 1,500 estimated tokens
- **WHEN:** the user runs `faber-memory compile`
- **THEN:** compile exits non-zero, lists the largest pinned entries, and the previous index is unchanged

#### Scenario CTI-005: The propose tool offers line and always to agents
- **GIVEN:** a running MCP server
- **WHEN:** an agent lists the tools
- **THEN:** the `memory_propose` description explains `line` and `always` and does not suggest `none`

#### Scenario CTI-006: A lesson proposal with none is still accepted
- **GIVEN:** a running MCP server
- **WHEN:** an agent proposes a lesson marked `none`
- **THEN:** the proposal is staged with `none`

#### Scenario CTI-007: The feature 06 floor keeps always
- **GIVEN:** a running MCP server
- **WHEN:** the agent saves a user-dictated memory marked `always`
- **THEN:** the saved entry is marked `always`, not lowered to `line`

#### Scenario CTI-008: The feature 06 floor still raises agent rules
- **GIVEN:** a running MCP server
- **WHEN:** an agent proposes a rule marked `none`
- **THEN:** the proposal is staged with `line` and the answer names the change

#### Scenario CTI-009: Existing entries keep their meaning
- **GIVEN:** a store written by the previous version whose listed lines fit the flat budget
- **WHEN:** the user runs `faber-memory compile` with this version
- **THEN:** every previously listed entry is still printed


### Group B: Flat mode and safeguards (FR-02)

#### Scenario CTI-010: A store that fits compiles to the same bytes as feature 11's flat output
- **GIVEN:** a store whose pinned and listed lines fit the flat budget
- **WHEN:** the user runs `faber-memory compile` with and without this feature
- **THEN:** the two index files are byte-identical

#### Scenario CTI-011: Overflow without a tree does not fail compile
- **GIVEN:** a scope with no tree whose listed lines exceed the flat budget
- **WHEN:** the user runs `faber-memory compile`
- **THEN:** compile exits 0

#### Scenario CTI-012: Overflow writes the closing line
- **GIVEN:** a scope with no tree whose listed lines exceed the flat budget
- **WHEN:** the user runs `faber-memory compile`
- **THEN:** the last line of the index is "Some entries are not listed here; use memory_search for anything not covered above."

#### Scenario CTI-013: Overflow keeps the identifier order and fills the budget
- **GIVEN:** a scope with no tree whose listed lines exceed the flat budget
- **WHEN:** the user runs `faber-memory compile`
- **THEN:** the printed lines are the first ones in identifier order, the pinned and listed lines stay within the flat budget, and the closing line follows them

#### Scenario CTI-014: Two overflowing flat scopes share the flat budget
- **GIVEN:** both scopes without trees, each with listed lines larger than half of what the pinned entries leave
- **WHEN:** the user runs `faber-memory compile`
- **THEN:** each scope's listed lines stay within half of the remaining flat budget

#### Scenario CTI-015: The closing line appears once
- **GIVEN:** both scopes overflow and neither has a tree
- **WHEN:** the user runs `faber-memory compile`
- **THEN:** the closing line appears exactly once in the index

#### Scenario CTI-016: Compile prints the hidden count but the index does not
- **GIVEN:** a scope with no tree and 12 listed entries that do not fit
- **WHEN:** the user runs `faber-memory compile`
- **THEN:** the output warns that 12 entries are not shown in that scope and the index contains no count

#### Scenario CTI-017: Compile warns at 80% of the flat budget
- **GIVEN:** a scope with no tree whose listed lines use 82% of the flat budget
- **WHEN:** the user runs `faber-memory compile`
- **THEN:** the output warns that the index is nearly full and names `faber-memory tree build`

#### Scenario CTI-018: No early warning when a tree exists
- **GIVEN:** a scope with a valid tree whose listed lines use 82% of the flat budget
- **WHEN:** the user runs `faber-memory compile`
- **THEN:** no nearly-full warning is printed

#### Scenario CTI-019: Approve is not held back by listed overflow
- **GIVEN:** a scope with no tree whose listed lines already fill the flat budget and a pending listed proposal
- **WHEN:** the user approves it
- **THEN:** the entry is committed and the output warns about the overflow

#### Scenario CTI-020: A direct save is not held back by listed overflow
- **GIVEN:** direct save on and a personal scope whose listed lines fill the flat budget
- **WHEN:** the agent saves a user-dictated memory
- **THEN:** the memory is saved directly, not staged

#### Scenario CTI-021: A direct save is staged when pinned entries would overflow
- **GIVEN:** direct save on and pinned personal entries that nearly fill the flat budget
- **WHEN:** the agent saves a user-dictated memory marked `always` that would exceed it
- **THEN:** the memory is staged with the reason that pinned entries are full

#### Scenario CTI-192: Three flat spaces share the flat budget
- **GIVEN:** the default space and spaces alpha and beta on everywhere, all flat and overflowing, with 1,000 tokens of flat budget left after pinned entries and each needing more than 400
- **WHEN:** the global index is compiled
- **THEN:** the first space in section order gets a 334-token share, the other two 333 each, and the closing line is written once

#### Scenario CTI-204: Pinned entries that fill the budget exactly still get the closing line
- **GIVEN:** pinned entries that use exactly the flat budget and one listed entry
- **WHEN:** the index is compiled
- **THEN:** compile succeeds, the listed line is left out and the closing line is written after the budget

### Group C: Tree file (FR-03)

#### Scenario CTI-022: The tree is read from the committed state
- **GIVEN:** a committed tree and an uncommitted edit to the tree file
- **WHEN:** the user runs `faber-memory compile`
- **THEN:** the index reflects the committed tree only

#### Scenario CTI-023: An invalid category slug makes the tree invalid
- **GIVEN:** a committed tree with a category slug containing upper-case letters
- **WHEN:** the user runs `faber-memory compile`
- **THEN:** the tree is ignored, the scope renders flat with the closing line, and compile warns that the tree is invalid

#### Scenario CTI-024: Duplicate category identifiers make the tree invalid
- **GIVEN:** a committed tree with two categories sharing an identifier
- **WHEN:** the user runs `faber-memory tree check`
- **THEN:** the output lists the duplicate and the command exits non-zero

#### Scenario CTI-025: A branch with members makes the tree invalid
- **GIVEN:** a committed tree where a category has both subcategories and members
- **WHEN:** the user runs `faber-memory tree check`
- **THEN:** the output names that category

#### Scenario CTI-026: More than 3 levels makes the tree invalid
- **GIVEN:** a committed tree with 4 category levels
- **WHEN:** the user runs `faber-memory tree check`
- **THEN:** the output reports the depth

#### Scenario CTI-027: A parent cycle makes the tree invalid
- **GIVEN:** a committed tree where two categories name each other as parent
- **WHEN:** the user runs `faber-memory tree check`
- **THEN:** the output reports the cycle

#### Scenario CTI-028: A tree of an unknown format version is ignored
- **GIVEN:** a committed tree that states a newer format version
- **WHEN:** the user runs `faber-memory compile`
- **THEN:** the tree is ignored, the scope renders flat with the closing line, and compile warns that the tree needs a newer version

#### Scenario CTI-029: An entry in more than 3 leaves uses the first 3
- **GIVEN:** a committed tree that lists one entry in 4 leaves
- **WHEN:** the user runs `faber-memory tree check`
- **THEN:** the output reports the entry and says only the first 3 leaves in identifier order are used

#### Scenario CTI-030: The first-3 rule is the same everywhere
- **GIVEN:** a committed tree that lists one entry in 4 leaves
- **WHEN:** the agent opens the fourth leaf and searches for the entry
- **THEN:** the fourth leaf does not list the entry and the search result shows only the first 3 leaf paths

#### Scenario CTI-031: Category identifiers carry the store's scope
- **GIVEN:** a team store and a personal store that both have a category with the slug `general`
- **WHEN:** the user runs `faber-memory compile`
- **THEN:** the index shows `cat:team:general` and `cat:personal:general` as two different identifiers

#### Scenario CTI-032: A changed member summary makes its leaf stale
- **GIVEN:** a valid tree and a committed change to the summary of one member
- **WHEN:** the user runs `faber-memory tree status`
- **THEN:** that leaf is listed as stale

#### Scenario CTI-033: A changed subcategory description makes its parent stale
- **GIVEN:** a valid tree and a committed change to a subcategory's description
- **WHEN:** the user runs `faber-memory tree status`
- **THEN:** the parent category is listed as stale

#### Scenario CTI-034: The tree file holds no dates, counts or machine paths
- **GIVEN:** a tree produced by `faber-memory tree build`
- **WHEN:** the user reads the tree file
- **THEN:** it contains no date, entry count or absolute path

#### Scenario CTI-035: An entry identifier in the category namespace is rejected
- **GIVEN:** a proposal whose entry identifier starts with `cat:`
- **WHEN:** the user approves it
- **THEN:** the approve fails with a validation error and nothing is committed


### Group D: Tree mode rendering (FR-04)

#### Scenario CTI-036: Tree mode is used when the flat index does not fit and a tree exists
- **GIVEN:** a scope with a valid tree whose listed lines exceed the flat budget
- **WHEN:** the user runs `faber-memory compile`
- **THEN:** the scope section contains a Categories block and no per-entry lines for placed entries

#### Scenario CTI-037: A store that fits stays flat even with a tree
- **GIVEN:** a scope with a valid tree whose listed lines fit the flat budget
- **WHEN:** the user runs `faber-memory compile`
- **THEN:** the index is in flat mode and `faber-memory tree status` says the tree is not shown

#### Scenario CTI-038: A scope with a tree switches, a scope without one stays flat
- **GIVEN:** a team scope with a valid tree and a personal scope with no tree, and an index that does not fit flat
- **WHEN:** the user runs `faber-memory compile`
- **THEN:** the team section is in tree mode and the personal section is flat

#### Scenario CTI-039: Both scopes switch when both have trees
- **GIVEN:** both scopes with valid trees and an index that does not fit flat, although the personal lines alone would fit
- **WHEN:** the user runs `faber-memory compile`
- **THEN:** both sections are in tree mode

#### Scenario CTI-040: Two tree scopes share the slice evenly
- **GIVEN:** both scopes in tree mode, each needing more than half of the tree slice
- **WHEN:** the user runs `faber-memory compile`
- **THEN:** each scope's tree part stays within half of the slice

#### Scenario CTI-041: A scope that needs less gives the rest to the other
- **GIVEN:** both scopes in tree mode, the personal one needing a quarter of the tree slice
- **WHEN:** the user runs `faber-memory compile`
- **THEN:** the team tree part may use up to three quarters of the slice

#### Scenario CTI-042: A branch category line has the documented form
- **GIVEN:** a team top-level branch with slug `billing` titled Billing and subcategories `billing-refunds` Refunds and `billing-timeouts` Timeouts
- **WHEN:** the user runs `faber-memory compile`
- **THEN:** the index contains a line that starts with `` - `cat:team:billing` Billing: ``, continues with the category's description, and ends with ``(inside: `cat:team:billing-refunds` Refunds, `cat:team:billing-timeouts` Timeouts)``

#### Scenario CTI-043: A leaf category line has no inside part
- **GIVEN:** a top-level leaf category
- **WHEN:** the user runs `faber-memory compile`
- **THEN:** its line ends after the description

#### Scenario CTI-044: Categories are in identifier order
- **GIVEN:** team top-level categories with slugs `catalog` and `billing`
- **WHEN:** the user runs `faber-memory compile`
- **THEN:** the `cat:team:billing` line comes before the `cat:team:catalog` line

#### Scenario CTI-045: An always-open leaf prints its members
- **GIVEN:** a tree with an always-open leaf titled Security
- **WHEN:** the user runs `faber-memory compile`
- **THEN:** the index has a Security heading followed by one line per member

#### Scenario CTI-046: An always-open branch prints its subcategories
- **GIVEN:** a tree with an always-open branch
- **WHEN:** the user runs `faber-memory compile`
- **THEN:** the index has that branch's heading followed by one line per subcategory

#### Scenario CTI-047: Unplaced entries are printed as lines
- **GIVEN:** a scope in tree mode and two listed entries in no leaf
- **WHEN:** the user runs `faber-memory compile`
- **THEN:** both entries appear as lines after the categories block

#### Scenario CTI-048: The guidance line is written once
- **GIVEN:** both scopes in tree mode
- **WHEN:** the user runs `faber-memory compile`
- **THEN:** "Open a category with memory_get using its cat: identifier." appears exactly once

#### Scenario CTI-049: Always-open blocks are dropped first
- **GIVEN:** a tree slice that cannot hold every always-open block together with the categories and unplaced lines
- **WHEN:** the user runs `faber-memory compile`
- **THEN:** the last always-open block is left out while every category line, inside part and unplaced line stays

#### Scenario CTI-050: Inside parts are dropped next
- **GIVEN:** no always-open blocks and a tree slice that cannot hold every inside part together with the unplaced lines
- **WHEN:** the user runs `faber-memory compile`
- **THEN:** inside parts are removed from the last category lines first while every unplaced line stays

#### Scenario CTI-051: Unplaced lines are dropped before category lines
- **GIVEN:** no always-open blocks, inside parts already removed, and a slice that still cannot hold every unplaced line
- **WHEN:** the user runs `faber-memory compile`
- **THEN:** the last unplaced lines are left out while every category line stays

#### Scenario CTI-052: Category lines are dropped last
- **GIVEN:** a tree slice that cannot hold every category line even with nothing else
- **WHEN:** the user runs `faber-memory compile`
- **THEN:** the last category lines in identifier order are left out

#### Scenario CTI-053: Any drop writes the closing line and a warning
- **GIVEN:** a tree slice that cannot hold everything
- **WHEN:** the user runs `faber-memory compile`
- **THEN:** the index has the closing line, compile warns what was left out, and compile exits 0

#### Scenario CTI-054: A slice too small for one category shows only the closing and guidance lines
- **GIVEN:** a tree slice of 500 and a hand-edited committed tree whose first category line, without its inside part, is longer than the slice
- **WHEN:** the user runs `faber-memory compile`
- **THEN:** the scope's tree part holds only the closing and guidance lines and compile warns

#### Scenario CTI-055: A deprecated member is skipped
- **GIVEN:** an always-open leaf whose member was deprecated in a later commit
- **WHEN:** the user runs `faber-memory compile`
- **THEN:** the deprecated entry's line is not under that leaf's heading and compile reports it as a tree problem

#### Scenario CTI-056: A category with nothing to show is hidden
- **GIVEN:** a leaf whose only member was deleted
- **WHEN:** the user runs `faber-memory compile`
- **THEN:** that category's line is not in the index

#### Scenario CTI-057: Two machines at one commit render the same tree
- **GIVEN:** two homes with the same committed store, tree and configuration
- **WHEN:** each runs `faber-memory compile`
- **THEN:** the two index files are byte-identical

#### Scenario CTI-058: compile --check fails when the tree section is out of date
- **GIVEN:** a committed tree change after the last compile
- **WHEN:** the user runs `faber-memory compile --check`
- **THEN:** it exits non-zero and reports the index as out of date

#### Scenario CTI-059: A large inlined tree-mode index in Codex's global file is written whole without a size warning
- **GIVEN:** Codex initialised and a tree-mode index that makes its global instruction file larger than 16,384 bytes
- **WHEN:** the user runs `faber-memory compile`
- **THEN:** compile exits 0, the managed block holds the whole index, and no size warning is printed for Codex

#### Scenario CTI-193: A project index renders its own trees
- **GIVEN:** space acme enabled only in project A, with a valid tree whose lines exceed the flat budget
- **WHEN:** the project index of A is compiled
- **THEN:** the project index shows `cat:acme:` category lines and the global index has no acme section


### Group E: Opening a category (FR-05)

#### Scenario CTI-060: Opening a leaf lists its members
- **GIVEN:** a team leaf `cat:team:billing-timeouts` with three active members
- **WHEN:** the agent calls `memory_get` with `cat:team:billing-timeouts`
- **THEN:** the answer has the path, the description and three member lines in identifier order

#### Scenario CTI-061: Opening a branch lists its subcategories
- **GIVEN:** a team branch `cat:team:billing` with two subcategories
- **WHEN:** the agent calls `memory_get` with `cat:team:billing`
- **THEN:** the answer has the path, the description and one line per subcategory with its identifier and its own inside part

#### Scenario CTI-062: A leaf view has no bodies
- **GIVEN:** a leaf whose members have short bodies
- **WHEN:** the agent opens the leaf
- **THEN:** no member body is in the answer

#### Scenario CTI-063: The same slug in two stores opens two categories
- **GIVEN:** a team and a personal category both with slug `general`
- **WHEN:** the agent calls `memory_get` with `cat:team:general` and `cat:personal:general`
- **THEN:** the answer holds two different category views, each from its own store

#### Scenario CTI-064: Categories and entries can be fetched together
- **GIVEN:** a leaf and an entry identifier
- **WHEN:** the agent calls `memory_get` with both
- **THEN:** the answer holds the leaf view and the entry's full content

#### Scenario CTI-065: An unknown category is reported, the rest returned
- **GIVEN:** an unknown category identifier and a known entry identifier
- **WHEN:** the agent calls `memory_get` with both
- **THEN:** the category is reported as not found and the entry is returned

#### Scenario CTI-066: Tool descriptions explain category identifiers
- **GIVEN:** a running MCP server
- **WHEN:** an agent lists the tools
- **THEN:** the `memory_get` and `memory_search` descriptions say that `cat:` identifiers open categories

#### Scenario CTI-067: Category opens are recorded
- **GIVEN:** metrics on
- **WHEN:** the agent opens a category
- **THEN:** the local metrics ledger has a category-open record

#### Scenario CTI-194: A member held by two active spaces is space-qualified
- **GIVEN:** a leaf in space acme whose member `deploy-rule` also exists in the default space, both active
- **WHEN:** the agent calls `memory_get` with that leaf
- **THEN:** the member line reads `acme:deploy-rule`

#### Scenario CTI-195: A category of an inactive space is not found
- **GIVEN:** space acme enabled only in project A, with leaf `cat:acme:billing`
- **WHEN:** an agent in project B calls `memory_get` with `cat:acme:billing`
- **THEN:** it is reported as not found

### Group F: Categories in search (FR-06)

#### Scenario CTI-068: A category matches a search
- **GIVEN:** a category whose description mentions penalties
- **WHEN:** the agent searches for "penalty"
- **THEN:** the results include that category as a category result

#### Scenario CTI-069: At most 3 categories, outside the entry limit
- **GIVEN:** five categories and eight entries that match a query
- **WHEN:** the agent searches with it
- **THEN:** the answer has 3 categories in a separate group and still 8 entry results

#### Scenario CTI-070: Categories never take inlined-body slots
- **GIVEN:** a query whose best match is a category and whose best entry has a short body
- **WHEN:** the agent searches with it
- **THEN:** the best entry's body is still inlined

#### Scenario CTI-071: An empty-query listing shows no categories
- **GIVEN:** a tree with categories
- **WHEN:** the agent searches with an empty query
- **THEN:** the answer lists entries only

#### Scenario CTI-072: The scope filter applies to categories
- **GIVEN:** team and personal trees with matching categories
- **WHEN:** the agent searches with space `personal`
- **THEN:** only personal categories appear

#### Scenario CTI-073: A project-scope search shows no categories
- **GIVEN:** trees with matching categories
- **WHEN:** the agent searches with scope `project`
- **THEN:** no categories appear

#### Scenario CTI-074: A type filter leaves categories out
- **GIVEN:** a matching category
- **WHEN:** the agent searches with type `rule`
- **THEN:** no categories appear

#### Scenario CTI-075: Categories are not counted in the total
- **GIVEN:** a query matching 2 categories and 5 entries
- **WHEN:** the agent searches with it
- **THEN:** the total match count is 5

#### Scenario CTI-076: An invalid tree gives no categories in search
- **GIVEN:** an invalid committed tree file
- **WHEN:** the agent searches for words in its category descriptions
- **THEN:** no categories and no leaf paths appear

#### Scenario CTI-077: An invalid tree gives no category views
- **GIVEN:** an invalid committed tree file
- **WHEN:** the agent calls `memory_get` with one of its category identifiers
- **THEN:** the category is reported as not found

#### Scenario CTI-078: Entry results show their leaf paths
- **GIVEN:** an entry placed in the leaf Timeouts under Billing
- **WHEN:** the agent searches for that entry
- **THEN:** its result shows `in: Billing > Timeouts`


### Group G: Model clients (FR-07)

#### Scenario CTI-079: Installed clients are detected
- **GIVEN:** a path where only the Antigravity command exists
- **WHEN:** the user runs `faber-memory tree status`
- **THEN:** the output lists Antigravity as available and the others as missing

#### Scenario CTI-080: The default is the first detected client and its cheapest known model
- **GIVEN:** no chosen client and Claude Code and Codex installed
- **WHEN:** the user runs `faber-memory tree status`
- **THEN:** Claude Code with its cheapest known model is shown as the client to be used

#### Scenario CTI-081: The user chooses a client and model
- **GIVEN:** Codex installed
- **WHEN:** the user runs `faber-memory config set-tree-model codex` with a model name
- **THEN:** `faber-memory tree status` shows Codex with that model

#### Scenario CTI-082: Choosing a client that is not installed is refused
- **GIVEN:** Codex not installed
- **WHEN:** the user runs `faber-memory config set-tree-model codex`
- **THEN:** the command fails with a message that Codex was not found and the setting is unchanged

#### Scenario CTI-083: Only identifiers, types and summaries are sent
- **GIVEN:** a store whose entry bodies contain a marker phrase and a recording stand-in client
- **WHEN:** the user runs `faber-memory tree build --yes`
- **THEN:** the recorded input contains the summary lines and no body text and no file path

#### Scenario CTI-084: The client runs in an empty temporary directory that is removed
- **GIVEN:** a recording stand-in client
- **WHEN:** the user runs `faber-memory tree build --yes`
- **THEN:** the client's working directory was empty when it started and no longer exists afterwards

#### Scenario CTI-085: A call over the time limit is stopped
- **GIVEN:** a stand-in client that never answers and a time limit of 2 seconds
- **WHEN:** the user runs `faber-memory tree build --yes`
- **THEN:** the build stops after the limit with a timeout message and nothing changes

#### Scenario CTI-086: No installed client gives guidance
- **GIVEN:** no supported client on the path
- **WHEN:** the user runs `faber-memory tree build`
- **THEN:** the command fails naming the defined clients, how to add a definition and the web UI manual editor, and nothing changes

#### Scenario CTI-180: A user client definition is detected and used
- **GIVEN:** a `treeClients` definition named `mycli` whose command is on the path and is a recording stand-in, chosen with `faber-memory config set-tree-model mycli some-model`
- **WHEN:** the user runs `faber-memory tree build --yes`
- **THEN:** the stand-in received the prompt in the way its definition describes, with `some-model` as the model

#### Scenario CTI-181: A user definition replaces a built-in one of the same name
- **GIVEN:** a `treeClients` definition named `codex` with a different command that is on the path
- **WHEN:** the user runs `faber-memory tree status`
- **THEN:** Codex is shown with the user's command and as available

#### Scenario CTI-182: Detection follows the default order
- **GIVEN:** no chosen client, Codex and a user-defined client installed, Claude Code and Antigravity missing
- **WHEN:** the user runs `faber-memory tree status`
- **THEN:** Codex with its cheapest known model is shown as the client to be used

#### Scenario CTI-209: --yes does not confirm an unrestricted user client
- **GIVEN:** a user client definition without access settings, never confirmed
- **WHEN:** the user runs `faber-memory tree build --yes`
- **THEN:** no model is called and the output asks for an interactive confirmation

#### Scenario CTI-210: A changed user client is confirmed again
- **GIVEN:** a confirmed user client definition whose command was then changed
- **WHEN:** the user runs `faber-memory tree build` on an interactive terminal
- **THEN:** the warning and confirmation are shown again before any call

#### Scenario CTI-211: A prompt failing hygiene is not sent
- **GIVEN:** a stand-in client and an entry summary that holds a machine-specific path
- **WHEN:** the user runs `faber-memory tree build --yes`
- **THEN:** the build stops naming the hygiene problem and the client receives nothing

### Group H: Full build (FR-08)

#### Scenario CTI-087: The build shows its cost and asks first
- **GIVEN:** a scope that overflows the flat budget and an installed client
- **WHEN:** the user runs `faber-memory tree build` and answers no
- **THEN:** the output showed the input size, the planned calls and the client and model, and no model was called

#### Scenario CTI-088: --yes skips the question
- **GIVEN:** a scope that overflows and a stand-in client
- **WHEN:** the user runs `faber-memory tree build --yes`
- **THEN:** the build runs without asking

#### Scenario CTI-089: A store that fits needs no tree
- **GIVEN:** a scope whose listed lines fit the flat budget
- **WHEN:** the user runs `faber-memory tree build`
- **THEN:** the command says a tree is not needed and calls no model

#### Scenario CTI-090: --force builds anyway
- **GIVEN:** a scope whose listed lines fit and a stand-in client
- **WHEN:** the user runs `faber-memory tree build --force --yes`
- **THEN:** a tree proposal is created

#### Scenario CTI-091: Input over the cap needs explicit consent
- **GIVEN:** a scope whose lines exceed the input cap
- **WHEN:** the user runs `faber-memory tree build --yes`
- **THEN:** the command warns about the size, suggests a larger model, and stops without calling a model

#### Scenario CTI-092: --allow-large builds over the cap
- **GIVEN:** a scope whose lines exceed the input cap and a stand-in client
- **WHEN:** the user runs `faber-memory tree build --yes --allow-large`
- **THEN:** a tree proposal is created

#### Scenario CTI-093: Large input is sent in batches and merged
- **GIVEN:** a scope with 45,000 estimated tokens of lines and a recording stand-in client
- **WHEN:** the user runs `faber-memory tree build --yes`
- **THEN:** the client received three grouping batches of at most 20,000 tokens and then one merge request

#### Scenario CTI-094: A merge answer that is not a partition is invalid
- **GIVEN:** a stand-in client whose merge answer puts one batch group in two merged groups
- **WHEN:** the build runs
- **THEN:** the client receives the merge request again with the duplicated group named

#### Scenario CTI-095: Group metadata larger than a batch is merged in rounds
- **GIVEN:** a recording stand-in client whose batches return group titles and descriptions totalling more than 20,000 tokens
- **WHEN:** the build runs
- **THEN:** the client received more than one merge request and then a final merge over their results

#### Scenario CTI-096: Merged groups have no duplicate members
- **GIVEN:** a stand-in client that merges two groups sharing an entry
- **WHEN:** the build runs
- **THEN:** the merged leaf lists that entry once

#### Scenario CTI-097: Split and merge stop after two passes
- **GIVEN:** a stand-in client whose splits always produce one child under a quarter of the limit
- **WHEN:** the build runs
- **THEN:** the build finishes after two split-and-merge passes and reports the undersized leaf

#### Scenario CTI-098: A split that puts an entry in 4 leaves is invalid
- **GIVEN:** an entry in 3 leaves and a stand-in client whose split lists it in both halves of one of them
- **WHEN:** the build runs
- **THEN:** the client receives the split request again with that entry named

#### Scenario CTI-099: High average membership gives a warning
- **GIVEN:** a stand-in client that places every entry in 2 leaves
- **WHEN:** the build runs
- **THEN:** the proposal is created and the output warns that average membership is above 1.3

#### Scenario CTI-100: Every entry is placed one to three times
- **GIVEN:** a successful build
- **WHEN:** the user reads the tree proposal
- **THEN:** every active listed entry is a member of at least 1 and at most 3 leaves

#### Scenario CTI-101: An oversized leaf is split
- **GIVEN:** a stand-in client that first returns one group of 2,400 tokens
- **WHEN:** the build runs
- **THEN:** the proposal has that group split into 2 to 4 leaves, each within the leaf limit

#### Scenario CTI-102: A small leaf is merged
- **GIVEN:** a stand-in client that returns a group of 200 tokens
- **WHEN:** the build runs
- **THEN:** the proposal has that group merged into a sibling

#### Scenario CTI-103: Too many top-level categories are grouped into a level
- **GIVEN:** a stand-in client that returns 60 leaf groups whose lines do not fit the tree slice
- **WHEN:** the build runs
- **THEN:** the proposal has parent categories whose lines fit the tree slice

#### Scenario CTI-104: The level decision counts the inside parts
- **GIVEN:** a stand-in client whose top-level lines fit the slice only without their inside parts
- **WHEN:** the build runs
- **THEN:** the proposal adds a level

#### Scenario CTI-105: A branch view stays within 500 tokens
- **GIVEN:** a successful build with two levels
- **WHEN:** the user opens each branch
- **THEN:** each branch view is within 500 estimated tokens

#### Scenario CTI-106: An invalid answer is sent back once
- **GIVEN:** a stand-in client whose first answer leaves one entry unplaced and whose second answer is valid
- **WHEN:** the build runs
- **THEN:** the second request lists the unplaced entry and the build succeeds

#### Scenario CTI-107: Two invalid answers stop the build
- **GIVEN:** a stand-in client that always leaves one entry unplaced
- **WHEN:** the user runs `faber-memory tree build --yes`
- **THEN:** the command fails naming the step and the problem, and no proposal or commit exists

#### Scenario CTI-108: An invented identifier is invalid
- **GIVEN:** a stand-in client that returns a member identifier that does not exist
- **WHEN:** the build runs
- **THEN:** the client receives the request again with the unknown identifier named

#### Scenario CTI-109: A secret in a description is rejected
- **GIVEN:** a stand-in client that returns a description containing an API-key-shaped string
- **WHEN:** the build runs
- **THEN:** the client receives the request again with a redacted hygiene problem, and the string is not written to any file

#### Scenario CTI-110: An interrupted build leaves nothing
- **GIVEN:** a build in progress
- **WHEN:** the user interrupts it
- **THEN:** no tree proposal, commit or temporary directory remains

#### Scenario CTI-111: A successful build creates a proposal and a summary
- **GIVEN:** a stand-in client
- **WHEN:** the user runs `faber-memory tree build --yes`
- **THEN:** a pending tree proposal exists and the output gives the number of categories, levels and the largest leaves

#### Scenario CTI-196: Spaces that overflow together need a tree
- **GIVEN:** three spaces on everywhere that each fit the flat budget alone but overflow it together
- **WHEN:** the user runs `faber-memory tree build acme`
- **THEN:** the build goes ahead without `--force`

#### Scenario CTI-197: A merge round without progress stops the build
- **GIVEN:** a stand-in client whose merge answer keeps every group separate, and group titles and descriptions that exceed one batch
- **WHEN:** the user runs a build that needs a second merge round
- **THEN:** the build stops with a message after that round and nothing changes on disk or in Git

#### Scenario CTI-198: An oversized leaf after two passes is accepted with a warning
- **GIVEN:** a stand-in client whose splits leave one leaf over the leaf limit
- **WHEN:** the build finishes
- **THEN:** the tree proposal is created and the output reports that leaf

#### Scenario CTI-199: A user client without access settings needs confirmation
- **GIVEN:** a user client definition that does not say how file access is turned off
- **WHEN:** the user runs `faber-memory tree build`
- **THEN:** a warning says the client may read local files and nothing is sent until the user confirms

### Group I: Update (FR-09)

#### Scenario CTI-112: Approving an entry places it in the same commit
- **GIVEN:** a personal scope with a tree, auto-update on and a stand-in client
- **WHEN:** the user approves a new listed entry
- **THEN:** one commit holds the entry and the tree change listing it in a leaf

#### Scenario CTI-113: An entry that fits nowhere goes to General
- **GIVEN:** a personal tree and a stand-in client that answers that no category fits
- **WHEN:** the user approves a new listed entry
- **THEN:** the entry is a member of `cat:personal:general` titled General

#### Scenario CTI-114: General splits like any leaf
- **GIVEN:** a General leaf near the leaf limit and a stand-in client
- **WHEN:** the user approves entries placed in General
- **THEN:** General is split and every new leaf is within the limit

#### Scenario CTI-115: One approve run places all its entries in one pass
- **GIVEN:** a two-level personal tree, a recording stand-in client and five pending proposals
- **WHEN:** the user approves all five at once
- **THEN:** the client received at most one request per tree level, each listing all entries still descending

#### Scenario CTI-116: A leaf that grows over the limit is split
- **GIVEN:** a leaf near the leaf limit and a stand-in client
- **WHEN:** the user approves an entry placed in it
- **THEN:** that leaf is split and every new leaf is within the limit

#### Scenario CTI-117: A changed summary is re-placed
- **GIVEN:** an entry in leaf A and a stand-in client that chooses leaf B
- **WHEN:** the user approves an update to its summary
- **THEN:** the entry is in leaf B and not in leaf A

#### Scenario CTI-118: A deprecated entry is taken out
- **GIVEN:** a placed entry and auto-update on
- **WHEN:** the user approves a proposal that supersedes it
- **THEN:** the superseded entry is in no leaf

#### Scenario CTI-119: A failing model does not block the approve
- **GIVEN:** auto-update on and a stand-in client that fails
- **WHEN:** the user approves a new listed entry
- **THEN:** the entry is committed, it is unplaced, a warning is printed, and the tree file is unchanged

#### Scenario CTI-120: Auto-update off calls no model
- **GIVEN:** auto-update off and a recording stand-in client
- **WHEN:** the user approves a new listed entry
- **THEN:** no model call was made and the entry is unplaced

#### Scenario CTI-121: No tree means no placement
- **GIVEN:** a scope without a tree and auto-update on
- **WHEN:** the user approves a new listed entry
- **THEN:** no model call was made

#### Scenario CTI-122: tree update shows its cost and asks first
- **GIVEN:** unplaced entries and an installed client
- **WHEN:** the user runs `faber-memory tree update` and answers no
- **THEN:** the output showed the input size, the planned calls and the client and model, and no model was called

#### Scenario CTI-123: Reaching the depth limit splits the branch under its parent
- **GIVEN:** a three-level tree whose second-level branch view would exceed 500 tokens after a placement, and a stand-in client
- **WHEN:** the user approves the entry
- **THEN:** the branch is split into two branches under the same parent and the tree still has 3 levels

#### Scenario CTI-124: A depth-limit overflow that cannot be split is accepted and reported
- **GIVEN:** a three-level tree whose parent view would exceed 500 tokens after the branch split
- **WHEN:** the user approves the entry
- **THEN:** the entry is placed, the output reports the oversized view and suggests `faber-memory tree build`

#### Scenario CTI-125: tree update places all unplaced entries
- **GIVEN:** three unplaced entries and a stand-in client
- **WHEN:** the user runs `faber-memory tree update --yes`
- **THEN:** a tree proposal places all three

#### Scenario CTI-126: tree update refreshes stale descriptions
- **GIVEN:** a stale leaf and a stand-in client
- **WHEN:** the user runs `faber-memory tree update --yes`
- **THEN:** the proposal has a new description for that leaf and its fingerprint is current

#### Scenario CTI-127: A direct save calls no model
- **GIVEN:** auto-update on, a tree and a recording stand-in client
- **WHEN:** the agent saves a user-dictated memory
- **THEN:** no model call was made and the memory is unplaced

#### Scenario CTI-128: Sync calls no model
- **GIVEN:** a team remote with a new listed entry and a recording stand-in client
- **WHEN:** the user runs `faber-memory sync`
- **THEN:** no model call was made and the entry is unplaced

#### Scenario CTI-129: A large General suggests a full build
- **GIVEN:** a tree where General holds 12% of the placed line tokens
- **WHEN:** the user runs `faber-memory tree update --yes`
- **THEN:** the output suggests `faber-memory tree build`

#### Scenario CTI-130: Many update-created leaves suggest a full build
- **GIVEN:** a tree where 30% of the leaves were created by updates since the last full build
- **WHEN:** the user runs `faber-memory tree status`
- **THEN:** the output suggests `faber-memory tree build`

#### Scenario CTI-131: Team pull request mode keeps entry pull requests free of tree changes
- **GIVEN:** a team scope in pull request mode with a tree and a recording stand-in client
- **WHEN:** the user approves a new team entry
- **THEN:** the pull request contains only the entry, no model call was made, and the entry is unplaced

#### Scenario CTI-132: In pull request mode the tree goes on its own branch
- **GIVEN:** a space in `pr` mode on a plain Git server, with unplaced entries and a stand-in client
- **WHEN:** the user runs `faber-memory tree update --yes` and approves the tree proposal
- **THEN:** a proposal branch whose only change is the tree file is pushed, and the remote and branch name are printed

#### Scenario CTI-133: A fallback to a pull request branch drops the tree change
- **GIVEN:** a team scope in submit mode `auto` whose push is refused by branch protection, a tree and a stand-in client
- **WHEN:** the user approves a new team entry
- **THEN:** the pull request branch holds only the entry, the entry is unplaced, and a warning names `faber-memory tree update`

#### Scenario CTI-134: Team direct push carries the tree change with the entry
- **GIVEN:** a team scope in submit mode `auto` with a tree and a stand-in client
- **WHEN:** the user approves a new team entry
- **THEN:** the pushed commit holds the entry and the tree change

#### Scenario CTI-135: A team push rejected over the tree file pushes the entry alone
- **GIVEN:** a team scope in submit mode `auto` whose tree file changed upstream after the local read
- **WHEN:** the user approves a new team entry
- **THEN:** the entry is pushed without the tree change, stays unplaced, and a warning is printed

#### Scenario CTI-136: Auto-update defaults depend on the store
- **GIVEN:** a fresh configuration with a personal store and a team store in pull request mode
- **WHEN:** the user runs `faber-memory tree status`
- **THEN:** auto-update shows on for personal and off for the team store

#### Scenario CTI-200: A dictated save left out of the index says so
- **GIVEN:** a full index in tree mode whose unplaced lines no longer fit, and direct save on
- **WHEN:** the user dictates a rule
- **THEN:** it is saved, the reply says it is not in the startup index now, is reachable through search, and that `faber-memory tree update` may place it in a shown category, and compile warns

#### Scenario CTI-201: Auto-update over the input cap is skipped
- **GIVEN:** auto-update on and an approve run whose placement input exceeds the input cap
- **WHEN:** the user approves
- **THEN:** the entries are approved and unplaced, no model is called, and the output names `faber-memory tree update`

#### Scenario CTI-202: No client means no automatic placement
- **GIVEN:** "none for now" chosen at init, a detected client on the path, an existing tree and auto-update on
- **WHEN:** the user approves a new listed entry, and later runs `faber-memory tree update --yes`
- **THEN:** no model is called in either case and the entry stays unplaced

#### Scenario CTI-205: A flat-mode dictated save left out of the index says so
- **GIVEN:** a flat index whose listed lines fill the flat budget, no tree, and direct save on
- **WHEN:** the user dictates a rule
- **THEN:** it is saved and the reply says it is not in the startup index now and is reachable through search

#### Scenario CTI-206: An update can place an entry in a category that is still dropped
- **GIVEN:** a tree whose slice already drops the last category, and a dictated entry that belongs there
- **WHEN:** the user runs `faber-memory tree update` and approves it
- **THEN:** the entry is a member of that category, the category is still not shown, and compile warns

#### Scenario CTI-208: An approve run that reaches the input cap during repair stops
- **GIVEN:** auto-update on, an input cap of 10,000, placement calls of 6,000 estimated tokens in total, and a leaf split whose call would bring the run to 12,000
- **WHEN:** the user approves
- **THEN:** the split call never reaches the client, the entries are approved and unplaced, no tree change is committed, and the output names `faber-memory tree update`

### Group J: Tree proposals (FR-10)

#### Scenario CTI-137: A build does not change the active store
- **GIVEN:** a successful build
- **WHEN:** the user checks the store repository
- **THEN:** no commit was added and the index is unchanged

#### Scenario CTI-138: Review shows a readable tree change
- **GIVEN:** a pending tree proposal
- **WHEN:** the user runs `faber-memory review`
- **THEN:** the output lists categories added, removed, renamed or re-described, entries placed or moved, and the index section before and after with its size

#### Scenario CTI-139: Approving a personal tree proposal commits it
- **GIVEN:** a pending personal tree proposal
- **WHEN:** the user approves it
- **THEN:** the personal store has a commit with the new tree and the index is recompiled

#### Scenario CTI-140: Approving a team tree proposal follows the submit mode
- **GIVEN:** a pending team tree proposal and submit mode `pr`
- **WHEN:** the user approves it
- **THEN:** a proposal branch holding only the tree change is pushed, its pull request link is printed, and the index is unchanged until it merges

#### Scenario CTI-141: Rejecting discards it
- **GIVEN:** a pending tree proposal
- **WHEN:** the user rejects it
- **THEN:** the proposal is gone and nothing was committed

#### Scenario CTI-142: A proposal built on an older commit drops missing members
- **GIVEN:** a pending tree proposal and a later commit that deletes one of its members
- **WHEN:** the user approves it
- **THEN:** the committed tree does not list the deleted entry

#### Scenario CTI-143: Entries added since the build stay unplaced
- **GIVEN:** a pending tree proposal and a later commit with a new listed entry
- **WHEN:** the user approves it
- **THEN:** the new entry is unplaced in the committed tree

#### Scenario CTI-144: A proposal that no longer passes the checks is refused
- **GIVEN:** a pending tree proposal one of whose members was renamed to an identifier that another member already uses after later changes
- **WHEN:** the user approves it
- **THEN:** the approve fails, tells the user to run `faber-memory tree update`, and nothing is committed

#### Scenario CTI-145: Only one tree proposal per scope
- **GIVEN:** a pending tree proposal
- **WHEN:** the user runs `faber-memory tree build` again and confirms the replacement
- **THEN:** exactly one tree proposal is pending, the new one

#### Scenario CTI-203: A tree proposal built on an older tree is refused
- **GIVEN:** a pending tree proposal built from tree T, and a tree change built from T by another maintainer approved and pulled in by sync
- **WHEN:** the user approves the pending proposal
- **THEN:** the approval is refused and the message says to build or update again

#### Scenario CTI-207: An oversized leaf is approved with a warning and opens whole
- **GIVEN:** the tree proposal of CTI-198 with one leaf over the leaf limit
- **WHEN:** the user approves it and an agent opens that leaf with `memory_get`
- **THEN:** the approve warns naming the leaf, and the answer lists all its member lines

### Group K: Manual editing (FR-11)

#### Scenario CTI-146: Creating a category in the web UI makes a proposal
- **GIVEN:** the web UI tree page
- **WHEN:** the user creates a category with a title and description and saves
- **THEN:** a pending tree proposal contains the new category

#### Scenario CTI-147: Moving an entry in the web UI makes a proposal
- **GIVEN:** the web UI tree page
- **WHEN:** the user moves an entry from one leaf to another and saves
- **THEN:** the pending tree proposal lists the move

#### Scenario CTI-148: The page shows the rendered section and size while editing
- **GIVEN:** the web UI tree page
- **WHEN:** the user renames a category
- **THEN:** the preview shows the new line and the new estimated size before saving

#### Scenario CTI-149: The page shows stale categories and the responsibility note
- **GIVEN:** a tree with a stale leaf
- **WHEN:** the user opens the web UI tree page
- **THEN:** the stale leaf is marked and the note about hand-kept trees is shown

#### Scenario CTI-150: Tree page actions need the web UI session
- **GIVEN:** a running web UI
- **WHEN:** a request to save a tree change arrives without the session token
- **THEN:** it is refused and no proposal is created

#### Scenario CTI-151: tree check lists every problem and changes nothing
- **GIVEN:** a tree file with two problems
- **WHEN:** the user runs `faber-memory tree check` on it
- **THEN:** both problems are listed, it exits non-zero and no file changes

#### Scenario CTI-152: A committed hand-made tree that breaks a limit still renders
- **GIVEN:** a committed hand-edited tree with a leaf over the leaf limit
- **WHEN:** the user runs `faber-memory compile`
- **THEN:** the index is written within the slice and compile warns about the leaf


### Group L: Status (FR-12)

#### Scenario CTI-153: tree status shows the scope's state
- **GIVEN:** a team scope in tree mode with one stale leaf and two unplaced entries
- **WHEN:** the user runs `faber-memory tree status team`
- **THEN:** the output shows tree mode, budget and slice use, categories and levels, the largest leaves, two unplaced entries, one stale leaf, the General share, the client and model, and whether a proposal is pending

#### Scenario CTI-154: tree status changes nothing
- **GIVEN:** any store
- **WHEN:** the user runs `faber-memory tree status`
- **THEN:** no file, commit or proposal changes


### Group M: Health and statistics (FR-13)

#### Scenario CTI-155: Doctor warns about tree problems
- **GIVEN:** a tree with unplaced entries and a stale leaf
- **WHEN:** the user runs `faber-memory doctor`
- **THEN:** the tree category shows warnings for both

#### Scenario CTI-156: Doctor warns when nearly full without a tree
- **GIVEN:** a scope with no tree at 85% of the flat budget
- **WHEN:** the user runs `faber-memory doctor`
- **THEN:** the tree category warns and names `faber-memory tree build`

#### Scenario CTI-157: Doctor fails on an invalid tree file
- **GIVEN:** an invalid committed tree file
- **WHEN:** the user runs `faber-memory doctor`
- **THEN:** the tree category fails with the problems

#### Scenario CTI-158: Doctor warns about high average membership
- **GIVEN:** a committed tree with an average membership of 1.6
- **WHEN:** the user runs `faber-memory doctor`
- **THEN:** the tree category warns about average membership

#### Scenario CTI-159: Doctor warns when the chosen client is missing
- **GIVEN:** a chosen client that is no longer installed
- **WHEN:** the user runs `faber-memory doctor`
- **THEN:** the tree category warns that the client is missing

#### Scenario CTI-160: Stats reports category opens
- **GIVEN:** a metrics ledger with category opens followed by entry fetches
- **WHEN:** the user runs `faber-memory stats`
- **THEN:** the output shows the number of category opens and how often a fetch followed


### Group N: Library (FR-14)

#### Scenario CTI-161: The library does not depend on memory code
- **GIVEN:** the repository source
- **WHEN:** the boundary test inspects the library's imports
- **THEN:** the library imports nothing from the memory modules

#### Scenario CTI-162: The library builds a tree from generic items with the stand-in
- **GIVEN:** 200 generic items with summaries and a scripted stand-in
- **WHEN:** the library's full build runs
- **THEN:** it returns a valid tree within the given limits

#### Scenario CTI-163: The library places one item
- **GIVEN:** a valid tree, one new item and a scripted stand-in
- **WHEN:** the library's place operation runs
- **THEN:** the item is a member of 1 to 3 leaves

#### Scenario CTI-164: The library summarises a text and a set of summaries
- **GIVEN:** a scripted stand-in
- **WHEN:** the library summarises one long text and then a set of five summaries
- **THEN:** it returns one line for the text and a title with a description for the set, each within its length limit

#### Scenario CTI-165: The caller's line renderer and token estimator are used
- **GIVEN:** generic items, a caller line renderer that adds a type label and a caller token estimator
- **WHEN:** the library renders a leaf
- **THEN:** each line has the caller's form and the budget is measured with the caller's estimator

#### Scenario CTI-166: Items with a sort key are ordered by it
- **GIVEN:** generic items with sort keys that differ from identifier order
- **WHEN:** the library renders a leaf
- **THEN:** lines follow the sort keys

#### Scenario CTI-167: Rendering and validation call no model
- **GIVEN:** a valid tree and a stand-in that fails on any call
- **WHEN:** the library renders the tree and one category and validates the tree
- **THEN:** all three succeed and the stand-in was not called

#### Scenario CTI-168: The library has no runtime dependency
- **GIVEN:** the package manifest
- **WHEN:** the dependency check runs
- **THEN:** the package still has no runtime dependencies

#### Scenario CTI-169: The library states its format version
- **GIVEN:** a tree produced by the library
- **WHEN:** the user reads the tree file
- **THEN:** it records the library format version

#### Scenario CTI-170: The architecture document lists the library
- **GIVEN:** the documentation
- **WHEN:** the reader opens `docs/architecture.md`
- **THEN:** it lists the library module and its boundary


### Group O: Configuration (FR-15)

#### Scenario CTI-171: Defaults apply when nothing is set
- **GIVEN:** a configuration without tree values
- **WHEN:** the user runs `faber-memory tree status`
- **THEN:** it reports a tree slice of 1,500, a leaf limit of 1,500 and an input cap of 100,000

#### Scenario CTI-172: An out-of-range tree slice fails compile
- **GIVEN:** a configuration with `treeBudget` 5,000
- **WHEN:** the user runs `faber-memory compile`
- **THEN:** compile fails with a configuration error naming `treeBudget` and the previous index stays

#### Scenario CTI-173: An out-of-range leaf limit fails compile
- **GIVEN:** a configuration with `leafBudget` 100
- **WHEN:** the user runs `faber-memory compile`
- **THEN:** compile fails with a configuration error naming `leafBudget`

#### Scenario CTI-174: Auto-update can be turned off for one store
- **GIVEN:** auto-update on for both stores
- **WHEN:** the user runs `faber-memory config set-tree-auto off team`
- **THEN:** `faber-memory tree status` shows auto-update off for team and on for personal

#### Scenario CTI-175: An unknown client name fails compile
- **GIVEN:** a configuration whose tree client is a name outside the supported list
- **WHEN:** the user runs `faber-memory compile`
- **THEN:** compile fails with a configuration error naming the client value

#### Scenario CTI-183: A malformed user client definition fails compile
- **GIVEN:** a `treeClients` definition without a command
- **WHEN:** the user runs `faber-memory compile`
- **THEN:** compile fails with a configuration error naming the definition and the previous index stays

#### Scenario CTI-176: A supported client that is not installed does not fail compile
- **GIVEN:** a configuration whose tree client is Codex and no Codex command on the path
- **WHEN:** the user runs `faber-memory compile`
- **THEN:** compile exits 0


### Group P: Documentation and explainer (FR-16)

#### Scenario CTI-177: The guide explains tree mode
- **GIVEN:** the documentation
- **WHEN:** the reader opens `docs/guide.md`
- **THEN:** it explains flat and tree mode, the entry modes, building, reviewing, editing and repairing a tree, the size model, what is sent to the model, the limits, team pull request mode, and that the about 12 KB default index is read whole from Codex's global instruction file while Codex's 32 KiB cap applies only to project files

#### Scenario CTI-178: The master PRD states the index size
- **GIVEN:** the documentation
- **WHEN:** the reader opens `docs/master-prd.md`
- **THEN:** it says the startup index is the flat budget plus, in tree mode, the tree slice

#### Scenario CTI-179: The visual explainer covers every step
- **GIVEN:** the released documentation
- **WHEN:** the reader opens the visual explainer
- **THEN:** it shows overflow, the closing line, a full build, placing one entry, a split and a merge, the rendered index, and an agent's lookup


### Group Q: Init questions (FR-17)

#### Scenario CTI-184: Init asks for the tree client and model as a numbered list
- **GIVEN:** an interactive terminal and Claude Code and Codex on the path
- **WHEN:** the user runs `faber-memory init` and answers with a number
- **THEN:** the list shows each detected client with its known models, the cheapest first and marked as the default, plus "another model name" and "none for now", and the chosen client and model are stored

#### Scenario CTI-185: Init asks for auto-update per store
- **GIVEN:** an interactive terminal, a personal store and a team store in direct-push mode
- **WHEN:** the user runs `faber-memory init` and answers yes for personal and no for team
- **THEN:** `faber-memory tree status` shows auto-update on for personal and off for team

#### Scenario CTI-186: Init does not ask auto-update for a team store in pull request mode
- **GIVEN:** an interactive terminal and a team store whose submit mode is `pr`
- **WHEN:** the user runs `faber-memory init`
- **THEN:** the auto-update question names only the personal store, and team auto-update is shown as off

#### Scenario CTI-187: A rerun of init offers the current values
- **GIVEN:** a stored tree client Codex with a chosen model and auto-update off for personal
- **WHEN:** the user runs `faber-memory init` again and presses Enter at both questions
- **THEN:** the questions show those values as the defaults and the stored values are unchanged

#### Scenario CTI-188: Init without a terminal uses defaults and says so
- **GIVEN:** no interactive terminal, no stored tree values and Antigravity on the path
- **WHEN:** the user runs `faber-memory init`
- **THEN:** init asks nothing, stores Antigravity with its cheapest known model and auto-update on, and prints that choice with the commands that change it

#### Scenario CTI-189: Init with no detected client shows a notice
- **GIVEN:** an interactive terminal and no defined client on the path
- **WHEN:** the user runs `faber-memory init`
- **THEN:** instead of the client list it prints the defined clients, how to add a definition and the manual editor, stores no client, and still asks the auto-update question

#### Scenario CTI-190: Init --preview lists the questions without writing
- **GIVEN:** Codex on the path
- **WHEN:** the user runs `faber-memory init --preview`
- **THEN:** the output lists both questions with the defaults it would use, and no configuration value is written

#### Scenario CTI-212: The built-in Codex models are ones the installed Codex lists
- **GIVEN:** the built-in Codex client definition
- **WHEN:** its known models are read
- **THEN:** they are `gpt-6-luna` (marked cheapest) and `gpt-6.2-sol`, both listed by `codex debug models`

#### Scenario CTI-191: Init "none for now" stores no client
- **GIVEN:** an interactive terminal and Codex on the path
- **WHEN:** the user runs `faber-memory init` and picks "none for now"
- **THEN:** no tree client or model is stored and `faber-memory tree status` shows that no model is used
