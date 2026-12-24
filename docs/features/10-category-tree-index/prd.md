---
id: feature.category-tree-index.prd
type: prd
feature: category-tree-index
status: approved
last_updated: 2026-12-24
---

# FaberSEP Memory: Category Tree Index — Product Requirements Document (PRD)

> **Approved 2026-12-04** (amended 2026-12-24, see the record in §8). Keeps every listed memory entry reachable from the startup index (L0) however large the store grows. When the entries no longer fit as one line each, they are grouped into a small tree of described categories that a model proposes and the user approves; the startup index shows the categories and the agent opens the one it needs (**WHAT** and **WHY**). The grouping logic is a separate, reusable library inside this repository. Verification scenarios live in [acceptance_criteria.md](acceptance_criteria.md) (`CTI-` prefix). Stores are **spaces** as defined by [feature 11](../11-spaces/prd.md): the default space (`personal`) and any named space; each startup index (the global one and each project index) renders its own spaces with the rules below. Search changes live in [feature 09](../09-search-and-lookup-efficiency/prd.md); measurement lives in [feature 08](../08-benchmark-evidence/prd.md).

---

## 1. Capability Scope Matrix

| Capability | Target Release | Priority | Primary User / Caller | Status |
| :--- | :--- | :--- | :--- | :--- |
| **Flat index that never fails on size, with early warning and overflow notice** | `v0.7` | `P0 (Must Have)` | AI coding agent, maintainer | `Planned` |
| **Committed category tree per store, rendered into the startup index** | `v0.7` | `P0 (Must Have)` | AI coding agent | `Planned` |
| **Opening a category with `memory_get`; categories in search results** | `v0.7` | `P0 (Must Have)` | AI coding agent | `Planned` |
| **Pinned entries and always-open categories** | `v0.7` | `P0 (Must Have)` | Maintainer | `Planned` |
| **Tree build with an installed model CLI (full build)** | `v0.7` | `P0 (Must Have)` | Maintainer | `Planned` |
| **Tree update on approve (placing new entries, splitting, merging)** | `v0.7` | `P0 (Must Have)` | Maintainer | `Planned` |
| **Tree review and approval through the existing proposal flow** | `v0.7` | `P0 (Must Have)` | Maintainer | `Planned` |
| **Model client definitions, detection and selection** | `v0.7` | `P0 (Must Have)` | Maintainer | `Planned` |
| **Tree client and auto-update questions in `init`** | `v0.7` | `P0 (Must Have)` | Maintainer | `Planned` |
| **Tree page in the local web UI (status, build, manual edit)** | `v0.7` | `P1 (Should Have)` | Maintainer | `Planned` |
| **Tree health in `doctor` and lookup counts in `stats`** | `v0.7` | `P1 (Should Have)` | Maintainer | `Planned` |
| **Reusable summary tree library with no memory-specific code** | `v0.7` | `P0 (Must Have)` | Maintainer, future FaberSEP packages | `Planned` |
| **Step-by-step visual explainer of the tree** | `v0.7` | `P2 (Nice to Have)` | Reader of the docs | `Planned` |

---

## 2. Problem Statement & Value

### 2.1 Problem

1. **A growing store breaks the startup index.** The startup index lists each listed entry as one line within about 1,500 estimated tokens. Real lines average about 46 tokens in a measured personal store, so roughly 32 entries fit. Past that, `compile` fails, an approve or a direct save is held back, and the only way out is to mark entries search-only by hand.
2. **Search-only entries are invisible.** An agent that does not see a rule has no reason to search for it and must guess the store's words. In the [2026-12-04 benchmark](../../benchmark.md) off-index paraphrase lookups depended on that guess.
3. **Grouping by tag misses meaning.** Tags are single words chosen when an entry is written. A rule whose meaning spans several subjects cannot be reduced to one tag, and general tags such as `rule` or `lesson` say nothing. (This replaces the earlier draft of this feature, which grouped search-only entries by their first tag.)
4. **Putting everything in context does not scale.** It works for a booklet, not for an encyclopedia: at hundreds or thousands of entries the startup index would take most of the context, and the agent would overlook lines in the middle.

### 2.2 Expected Outcome

- A store whose listed entries fit the budget compiles to the same bytes as today.
- A larger store shows pinned entries, a short list of described categories (each naming its subcategories) and any entries not yet placed. Every listed entry is either printed or reachable through the categories shown; when something cannot be shown, the index says so and tells the agent to search.
- Finding one entry costs a bounded number of tokens and turns whatever the store size, up to the supported size: with the default limits about 3,000 to 3,500 tokens, and at most 2 tool calls (open a leaf, fetch the entry) when the tree has 1 or 2 levels, 3 when it has 3. This holds when the route is fully shown (`inside` parts kept), branch views and leaves are within their limits and the fetched body is of usual size; when the tree slice drops `inside` parts or a size bound was accepted as a warning (FR-08), one more branch open may be needed and that view may be larger. The supported size is 100,000 tokens of entry lines: about 2,200 entries at the measured 46 tokens per line, about 4,000 at 25.
- The tree is plain committed data. `compile` never calls a model, so the startup index stays identical on every machine at the same commit and keeps the prompt cache warm.
- The grouping logic (summarise, group, place, split, merge, render under a budget) is a library that later FaberSEP work (coding standards, code maps) can reuse.

### 2.3 Size Model (default limits)

The tree is limited by tokens, not by counts, so its shape follows from the content. The table assumes leaves filled to about 75% of 1,500 tokens and an average membership of 1.2 leaves per entry (an entry may sit in up to 3 leaves, FR-03):

| Entry lines in a store | Entries at 46 / 25 tokens per line | Leaves | Shape | Lookup cost (tree slice + leaf + body) |
| ---: | ---: | ---: | --- | ---: |
| up to the flat budget | about 32 / 60 | none | flat list, as today | as today |
| 5,000 tokens | about 110 / 200 | about 6 | top-level categories only | about 2,000 tokens |
| 20,000 tokens | about 430 / 800 | about 22 | categories, at most one sublevel | about 2,600 tokens |
| 50,000 tokens | about 1,100 / 2,000 | about 54 | about 15 to 25 categories with subcategories | about 3,100 tokens |
| 100,000 tokens | about 2,200 / 4,000 | about 107 | about 25 categories, 4 to 5 subcategories each | about 3,500 tokens |

A category line with its description is about 40 tokens, plus about 12 tokens per subcategory named in its `inside` part. The tree slice in the startup index is cached like the rest of the index; the leaf and the entry body are the per-lookup cost. Because category lines name their subcategories with identifiers, the agent opens a second-level leaf directly: 2 tool calls with 1 or 2 levels, 3 with 3 levels.

---

## 3. Explicit Non-Goals

- **NG-01:** No embeddings, vector search, model download or new runtime dependency. An optional embedding add-on for very large stores is a separate, parked idea, not part of this feature.
- **NG-02:** `compile`, `compile --check`, `sync`, the MCP server and direct saves never call a model.
- **NG-03:** No model API keys in this version; only installed model CLIs that the user is already signed in to.
- **NG-04:** No automatic rewriting of entry summaries or bodies; the builder writes only category titles, descriptions and membership.
- **NG-05:** Project-scope entries stay out of the global startup index and get no tree in this version.
- **NG-06:** No selection or ordering by usage, time or local metrics; the index depends only on committed content and configuration.
- **NG-07:** No use of the library by other FaberSEP packages in this version, and no separate package; extraction comes with the first second consumer.
- **NG-08:** No background timers or daemons; tree work runs only inside a command the user starts or an approve.
- **NG-09:** No more than 3 category levels.

---

## 4. Functional Requirements

### FR-01: Index entry modes
- An entry's index mode (`l0`) takes one of four values:
  - `line`: listed. Printed as one line while the store fits the flat budget; reached through its categories when a tree is shown. Default for entries of every space, as today.
  - `always` (new): pinned line, printed in every mode.
  - `body`: pinned with its body, printed in every mode, as today.
  - `none`: search-only; never printed and never placed in a tree.
- Existing entries need no change: today's explicit and implicit `line` entries keep their meaning while they fit.
- The `memory_propose` description offers `line` and `always` to agents and says `always` is for the few rules that must hold in every session. `none` stays accepted but is no longer suggested to agents.
- Feature 06's index floor (its FR-03 and amendments) stays: user-dictated memories and agent `rule` or `preference` proposals marked `none` are raised to `line`; the floor keeps `always` as it keeps `body`. Feature 06 FR-03 is amended to name `always`.
- Pinned entries (`always` and `body`) count against the flat budget. When they alone exceed it, compile fails with the largest pinned entries listed, as the budget error does today. This is the only size error left.

### FR-02: Flat mode and its safeguards
- When pinned entries plus one line per listed entry fit the flat budget (`tokenBudget`, default 1,500), the index is written in flat mode and is byte-identical to the flat output of [feature 11](../11-spaces/prd.md) for the same content (this feature adds nothing to an index that fits).
- Amended by [feature 13](../13-progressive-l0-expansion/prd.md) FR-05: byte-identical output holds with full-body expansion off, and with it on when no entry is expanded.
- When they do not fit and a scope has no usable tree, compile does not fail. For that scope it writes the pinned entries, then as many listed lines as fit in the current order (by identifier). When several spaces of one index are flat and overflow, the flat budget left after all pinned entries is split among them by feature 11 FR-07 (even split rounded down, remainder to the first space in section order, unused share redistributed to spaces that still have lines left out).
- Whenever any listed line, category line or unplaced line is left out, the index ends with the closing line `- Some entries are not listed here; use memory_search for anything not covered above.` It is written once, at the end of the index, on top of the flat budget (like the section headings and precedence line of feature 11 FR-07), so pinned entries may fill the flat budget exactly.
- `compile`, `doctor`, the web UI and the approve output warn when listed lines reach 80% of the flat budget and the scope has no tree, naming `faber-memory tree build` and the web UI tree page.
- When the closing line is written, compile prints a warning naming the scope and the number of entries not shown. The number is never written into the index.
- An approve or a direct save is no longer held back because listed lines exceed the budget; it is held back only when pinned entries would exceed it. The direct-save staging reason for the budget changes accordingly ([feature 06](../06-user-dictated-memory/prd.md) amendment, OQ-3).

### FR-03: The tree file
- Each space may hold one committed tree file at its root (`memory-tree.json`). It is read from the committed `HEAD`, like entries; uncommitted edits are ignored.
- A category has: a slug (lower-case letters, digits and hyphens, at most 60 characters, unique in the store), a title (at most 60 characters), a description (one or two sentences, at most 300 characters, saying what is inside and when to look), its parent (none for a top-level category), its members (entry identifiers, only on leaves), an always-open flag, a content fingerprint, and its origin (created by a full build or by an update; used only for drift signals, never rendered).
- A category is either a branch (has subcategories, no members) or a leaf (has members, no subcategories).
- A category's identifier is `cat:` plus the space name plus its slug (`cat:acme:billing`, `cat:personal:general`), so identifiers never collide across spaces. The startup index, `memory_get` and search use this form.
- One entry may be a member of at most 3 leaves; 1 is the default and 2 or 3 are for entries that genuinely span subjects. When a tree lists an entry in more than 3 leaves (hand edit), rendering, `memory_get` and search all use the first 3 in identifier order.
- The file also records its format version and which client and model last built or updated it. It holds no dates, counts or machine paths.
- The fingerprint of a leaf covers its members' identifiers and summary lines; the fingerprint of a branch covers its subcategories' titles and descriptions. A category whose stored fingerprint differs from the current one is stale: its description may no longer fit.
- Entry identifiers may not start with `cat:`; such an entry is rejected by the existing validation.

### FR-04: Tree mode rendering
- Flat mode is used while pinned entries plus one line per listed entry of all spaces of the index fit the flat budget. Otherwise every space that has a valid tree is rendered in tree mode, and a scope without a valid tree stays flat within the flat budget left after the pinned entries (FR-02 overflow rules apply to it).
- A tree-mode scope section contains, in this order:
  1. Its pinned entries, as today.
  2. A `### Categories` block: one line per top-level category in identifier order, in the exact form `` - `cat:acme:billing` Billing: what is inside and when to look. (inside: `cat:acme:billing-refunds` Refunds, `cat:acme:billing-timeouts` Timeouts) ``. The `inside` part lists the identifier and title of each direct subcategory in identifier order; it is left out for a leaf.
  3. For each always-open category, in identifier order, under a `#### Title` heading: its member lines (leaf) or its subcategory lines (branch).
  4. Unplaced entries: listed entries that are in no leaf, one line each in identifier order.
- The line `- Open a category with memory_get using its cat: identifier.` is written once per index when any scope is in tree mode.
- The categories block, always-open blocks, unplaced lines and the guidance line use a separate tree slice (`treeBudget`, default 1,500, allowed 500 to 4,000) on top of the flat budget, which holds the pinned entries. When several spaces of the index are in tree mode, the slice is split among them by the same rule as the flat budget (feature 11 FR-07).
- When a scope's share of the tree slice cannot hold everything, parts are dropped in this order: always-open blocks from the last, `inside` parts from the last category line, unplaced lines from the last, then category lines from the last. Unplaced entries are kept ahead of conveniences because nothing else reaches them. Whenever anything is dropped, the closing line from FR-02 is written and compile warns. Rendering never fails.
- Members that are not active listed entries (deprecated, superseded, search-only, pinned or missing) are skipped when rendering and reported as tree problems (FR-13). A category left with no renderable member anywhere below it is not shown.
- The same committed entries, tree file and configuration produce byte-identical output on every machine. `compile --check` covers tree mode.

### FR-05: Opening a category
- `memory_get` accepts category identifiers in the same `ids` list as entry identifiers, in any mix.
- For a branch it returns the category's path (titles from the top), its description and one line per subcategory (identifier, title, description, and its own `inside` part).
- For a leaf it returns the path, the description and one line per active listed member in the startup-index line form (`` `id` (type): summary ``), in identifier order. Bodies are not included. A member identifier that more than one active space holds is written as `<space>:<id>` (feature 11 FR-01), so a follow-up `memory_get` fetches the right entry.
- A category of a space that is not active in the current project is reported as not found.
- An unknown category identifier is reported as not found, like an unknown entry identifier; the other identifiers in the call are still returned.
- The tool descriptions of `memory_get` and `memory_search` say that `cat:` identifiers open categories.
- Category opens are recorded in the local metrics ledger like entry fetches.

### FR-06: Categories in search
- Category titles and descriptions are searchable. Up to 3 matching categories appear in a separate category group of the `memory_search` answer (identifier, title, description). They do not count toward the entry result limit of feature 09 and never take its inlined-body slots.
- Category results appear only for a non-empty query; an empty-query listing shows entries only.
- Category results cover the spaces active in the current project and follow the `space` filter (none for the `project` scope, which has no tree) and are left out when a `type` filter is given.
- Category results are not counted in `total_matches`.
- Each entry result carries the paths of the leaves it belongs to (for example `in: Billing > Timeouts`).
- An invalid tree is ignored by `memory_search` and `memory_get` as it is by compile: no category results, no leaf paths, and category identifiers are reported as not found.

### FR-07: Model clients
- Model command-line clients are described by client definitions, so a new client needs data, not new code. A definition gives the client's name, its command, how the prompt and the model are passed in a non-interactive call, how file and tool access is turned off, how the answer is read from its output, and a short list of known models with the cheapest marked.
- Built-in definitions ship for Claude Code, Antigravity and Codex. *Amended 2026-12-24 (approved by owner):* the known models of the Codex definition are checked against the installed Codex CLI (`codex debug models`) and are `gpt-6-luna` (cheapest) and `gpt-6.2-sol`; the earlier `gpt-5.1-codex` names are not offered by current Codex. Other widely used clients (the candidate list in DEP-01) become built-in definitions once their invocation is verified; until then a user can describe them.
- A user may add definitions in configuration (`treeClients`) for any client that takes a prompt non-interactively and writes its answer to standard output. A user definition with the name of a built-in one replaces it.
- The tool detects a client by looking for its command on the path. The default order is Claude Code, Antigravity, Codex, then the other built-in definitions in list order, then user definitions in the order written.
- The user chooses a client and model during `init` (FR-17), with `faber-memory config set-tree-model <client> [model]` or on the web UI tree page. When the user has made no choice at all, the first detected client in the default order is used with its cheapest known model. "None for now" is a stored choice (no model), and nothing uses a detected client while it stands; the user may enter any model name the client accepts.
- The client runs non-interactively in a fresh empty temporary directory, with the prompt passed on its input and a time limit per call (default 120 seconds). The temporary directory is removed afterwards.
- A built-in definition ships only with file and tool access turned off (or, where a client cannot turn them off, with them limited to the empty temporary directory); this is part of the DEP-01 check. A user definition that does not state how access is turned off gets a warning that the client may read local files and is used only after the user confirms on an interactive terminal; the confirmation is stored for that exact definition and asked again when the definition changes. `--yes` does not give it, and auto-update with an unconfirmed definition calls no model and warns.
- The outgoing prompt passes the hygiene scan before any call; a failure stops the call.
- The tool sends only entry identifiers, types and summary lines, and existing category titles and descriptions. It never sends entry bodies, file paths, configuration or credentials.
- When no client is detected or the chosen one is missing, tree build and update stop with a message naming the defined clients, how to add a definition, and the manual alternative. Nothing else is affected.
- The exact non-interactive invocation of each built-in client is verified before release (DEP-01).

### FR-08: Full build (`faber-memory tree build [<space>]`)
- Builds a new tree for a space (default: the default space) from all its active listed entries.
- Before calling a model it prints the input size (estimated tokens of the lines to send), the planned number of model calls and the chosen client and model, and asks for confirmation; `--yes` skips the question.
- When every index the space appears in (the global index for the default space and spaces on everywhere; each project index for a space enabled per project) fits flat, it says a tree is not needed and stops, unless `--force` is given. A space that fits alone but overflows together with the other spaces of its index does need a tree.
- When the input is over the input cap (`treeInputCap`, default 100,000 estimated tokens), it warns that the result may be weak and that a larger model can be chosen, and continues only with `--allow-large` or the web UI confirmation.
- Steps:
  1. Lines are sent in batches of at most 20,000 estimated tokens, in identifier order. For each batch the model returns leaf groups (title, description, members). Each entry appears in 1 group by default and in at most 3.
  2. When there was more than one batch, the group titles and descriptions are sent back to merge groups that mean the same thing. The answer must be a strict partition of the batch groups (every group in exactly one merged group); members are deduplicated after merging. When the group titles and descriptions themselves exceed one batch, merging is done in batches and then over the merged results. When another merge round is needed (the merged titles and descriptions still exceed one batch) and the previous round did not reduce the number of groups, the build stops with a message instead of repeating; a final round that finds nothing to merge is valid.
  3. A leaf over the leaf limit (`leafBudget`, default 1,500 estimated tokens of member lines) is split by the model into 2 to 4 leaves; a leaf under a quarter of the limit is merged with the sibling the model judges closest, but never into a sibling that would then exceed the limit. At most 2 split-and-merge passes run; a leaf still outside the bounds afterwards is accepted and reported. Size bounds (leaf limit, branch view, tree slice) are warnings after these passes; format, identifiers, membership counts and hygiene are hard errors. Opening an oversized leaf returns all its member lines. The same rule applies when a tree proposal is re-checked at approval after entries changed: size bounds warn, the hard errors refuse. The bounded lookup cost of section 2.2 holds for leaves within the limit; `tree status` and `doctor` list the leaves above it. The 3-leaf membership cap is checked again after every split.
  4. When the rendered top-level category lines (including their `inside` parts) do not fit the tree slice, the model groups them into parent categories with their own descriptions; this repeats up to 3 levels. A branch view (its subcategory lines) stays within 500 estimated tokens; at the third level the depth rule of FR-09 step 3 applies.
  5. A description is written from the members' lines (leaf) or the subcategories' descriptions (branch).
- Every model answer is checked: valid format, only known entry and group identifiers, every entry placed 1 to 3 times, limits kept, text lengths kept, hygiene passed. The result also gets a warning (not a failure) when the average membership is above 1.3. A failing answer is sent back once with the problems listed; a second failure stops the build.
- A failed, timed-out or interrupted build changes nothing on disk or in Git and says which step failed.
- On success the result becomes a tree proposal (FR-10), and the command prints the number of categories and levels and the largest leaves.

### FR-09: Update on approve and on request (`faber-memory tree update [<space>]`)
- When tree auto-update is on for a scope (`faber-memory config set-tree-auto on|off [<space>]` or the `init` question of FR-17, a setting per space; default on; always treated as off for a space whose submit mode is `pr`) and the scope already has a tree, approving entries from the CLI or the web UI places every new or changed listed entry of that approve run in one pass (the input cap counts the estimated input tokens of every model call of the approve run, including later levels, retries and repairs; when the next call would pass it, the run stops, nothing about the tree is committed, the entries stay unplaced and the approve output says to run `faber-memory tree update`):
  1. The model sees the top-level category lines and the lines of all entries being placed, and chooses for each entry one category (up to 3 for an entry that spans subjects), or answers that none fits. Entries that chose the same category descend together, so a pass costs one model call per level, not per entry.
  2. It descends the same way to a leaf. An entry that fits nowhere goes to the General category (slug `general`), created when needed. General is an ordinary category: it splits like any leaf and may become a branch.
  3. A leaf that grows over the leaf limit is split; a branch whose view grows over 500 tokens has its subcategories regrouped; a parent description that no longer covers its content is rewritten. Depth limit: when regrouping would create a fourth level, the oversized branch is split into two branches under its own parent instead; when that parent's view then exceeds 500 tokens (or the branch is top-level and the tree slice overflows), the result is accepted, reported, and a full build is suggested.
- An entry whose summary changed is re-placed the same way. An entry that is removed, deprecated, superseded, search-only or pinned is taken out of its leaves, and a leaf left under a quarter of the limit is merged.
- The tree change is committed together with the approved entries: in the same commit (the default space, then push per its push mode) or the same direct push (a named space in submit mode `auto`). When that push is rejected because the tree file changed upstream, the entries are pushed alone and stay unplaced, with a warning. When submit mode `auto` falls back to a pull request branch (for example because of branch protection), the tree change is dropped from that branch, the entries stay unplaced, and a warning says to run `faber-memory tree update`. When the model is unavailable, times out or fails the checks twice, the entries are approved anyway and stay unplaced, the command prints a warning, and nothing about the tree is committed.
- An entry pull request never carries a tree change (submit mode `pr`, or the `auto` fallback); the tree change goes through its own tree proposal (`faber-memory tree update`, FR-10); approving it for such a space pushes a proposal branch that holds only the tree file and prints the pull request link, or the remote and branch name when no link can be derived (feature 11 FR-01).
- `faber-memory tree update` places all currently unplaced entries, takes out entries that no longer belong, and refreshes stale descriptions, producing a tree proposal (FR-10). Like `tree build` it first prints the input size, planned calls and client and model and asks for confirmation (`--yes` skips it), and needs `--allow-large` when its input exceeds the input cap.
- Direct saves, `sync` and the MCP server never call a model; their entries stay unplaced until the next update. When the saved entry is not shown in the startup index, in flat mode (FR-02 overflow) or tree mode (FR-04 drop order), the direct save still succeeds, its reply says the entry is not in the startup index now and is reachable through search, and that `faber-memory tree update` may place it in a shown category; compile warns. The feature 06 amendment of OQ-3 (section 7) reads accordingly: printed, reachable through a shown category, or, when the index is full, through search.
- `tree update`, `doctor` and the web UI suggest a full build when General (with its subcategories) holds more than 10% of the placed line tokens, or when more than 25% of the leaves were created by updates since the last full build.

### FR-10: Tree proposals and approval
- A full build, a requested update and a manual edit produce a tree proposal in pre-memory, never a direct change to the active store.
- `faber-memory review` and the web UI show a tree proposal as a readable change: categories added, removed, renamed or re-described; entries placed, moved or taken out; and the rendered index section before and after with its estimated size.
- `approve` applies a tree proposal by the scope's existing path: a commit in the default space (then push per the push mode), or the named space's submit mode (direct push or proposal branch). `reject` discards it.
- A tree proposal records the commit it was built against. When the store moved since, approval re-checks it: members that no longer exist are dropped, new entries stay unplaced, and it is approved only if it still passes the checks; otherwise the user is told to update again. When the tree file itself changed since that commit (another tree proposal was approved, here or by someone else), approval is refused and the user is told to run the build or update again.
- Only one tree proposal per scope may be pending; a new build or update replaces the pending one after confirmation.

### FR-11: Manual editing
- On the web UI tree page the user can create, rename, re-describe and delete categories; move a category under another parent; add, remove or move an entry; set or clear always-open; and see the rendered index section and its size while editing. Saving creates a tree proposal (FR-10).
- The user may also edit the tree file by hand in the store repository and commit it. `faber-memory tree check [file]` validates the committed tree or a given file and lists every problem without changing anything.
- A manual tree that breaks a limit is still rendered within the slice (FR-04) and reported; one that breaks the format is ignored (FR-13).
- The page says that a hand-kept tree is the user's responsibility and shows which categories are stale.

### FR-12: Tree status (`faber-memory tree status [<space>]`)
- Shows, per scope: flat or tree mode, flat-budget use, tree-slice use, the number of categories and levels, the largest leaves, unplaced entries, stale categories, General's share of placed line tokens, the share of leaves created by updates, whether a full build is suggested (FR-09), the chosen client and model and whether it is installed, auto-update per store, and whether a tree proposal is pending.
- Read-only.

### FR-13: Health and statistics
- `doctor` adds a tree category. Warnings: 80% of the flat budget with no tree; unplaced entries; stale categories; a full-build suggestion (FR-09); average membership above 1.3; members that cannot be rendered; a tree slice that drops content; a chosen client that is not installed. Failure: a tree file that is invalid or of a format the current version cannot read; it is then ignored and the scope renders flat with the closing line.
- `stats` reports category opens and how often an entry fetch followed a category open, from the local metrics ledger.

### FR-14: Reusable summary tree library
- The grouping logic is a separate library inside this repository with its own documentation and tests. It knows nothing about memory entries, scopes, Git or the MCP server; memory uses it through a small adapter.
- It works on generic items (identifier, one-line summary, optional longer text, optional sort key). The caller supplies how an item line is rendered and how tokens are estimated, so memory keeps its own line form (with the entry type) in the adapter. The library offers:
  - summarising a text into a one-line summary, and a set of summaries into a title and description;
  - a full build into a tree under token limits (batching, merging, splitting, grouping into levels);
  - placing, re-placing and removing one item;
  - splitting and merging to keep leaves between a quarter of the leaf limit and the limit;
  - fingerprints and stale detection;
  - deterministic rendering of a tree section and of one category under a token budget, with the drop order of FR-04;
  - validation of a tree and of a model answer, with every problem listed;
  - a model client interface with the command-line clients of FR-07 and a scripted stand-in for tests.
- Rendering, validation and fingerprints never call a model.
- The library uses no runtime dependency and states its format version.
- `docs/architecture.md` lists the library as a module with its boundary.

### FR-15: Configuration
- New user configuration values next to `tokenBudget`: `treeBudget` (500 to 4,000, default 1,500), `leafBudget` (500 to 3,000, default 1,500), `treeInputCap` (10,000 to 1,000,000, default 100,000), `treeAuto` (per store, default on), `treeClient` and `treeModel` (unset by default), and `treeClients` (user client definitions, FR-07; empty by default).
- An out-of-range budget or cap, a malformed user client definition, or a client name that is neither built in nor defined in `treeClients`, fails `compile` with a configuration error naming the value; the previous index stays. A supported client that is not installed is not a configuration error: it only gives the warnings of FR-07 and FR-13.
- `treeAuto` is stored per space.

### FR-16: Documentation and visual explainer
- `docs/guide.md` explains flat and tree mode, the entry modes, how to build, review, edit and repair a tree, the size model of section 2.3, what is sent to the model, the limits, pull request mode, and that the default flat budget plus tree slice is about 12 KB inside the global instruction file of engines that inline the index (feature 09 FR-06). Codex reads its global instruction file (`~/.codex/AGENTS.md`, the only Codex file the tool writes) whole; its `project_doc_max_bytes` cap (32 KiB by default, content past the cap is cut silently from the end) applies only to project instruction files, which the tool never writes; so the inlined index costs context tokens but is not cut (DEP-05).
- `docs/master-prd.md` states that the startup index is the flat budget plus, in tree mode, the tree slice.
- A step-by-step visual explainer (diagram or animation) shows: a store outgrowing the flat budget, the closing line, a full build (batches, groups, merging, levels), placing one new entry, a split and a merge, the rendered index, and an agent's lookup (startup index, open category, fetch entry). It is made last, after the behavior is implemented and measured.

### FR-17: Tree questions in `init`
- On an interactive terminal, `init` asks two questions, each as a numbered list, and waits for the answer:
  1. **Tree client and model:** every detected client with its known models, the cheapest first and marked as the default, plus "another model name" (typed in) and "none for now" (manual editing only: tree build, tree update and auto-update do not call any model until a client is chosen with `faber-memory config set-tree-model` or the web UI).
  2. **Automatic tree update on approve:** yes (default) or no, for the default space and for each `auto` space that is on everywhere. A `pr` space is not asked; its auto-update is always off (FR-09). A space added later is asked by `space add` when it is `auto`.
- The answers are stored as `treeClient`, `treeModel` and `treeAuto` (FR-15).
- A rerun of `init` shows the current values as the defaults; pressing Enter keeps them.
- With `--yes`, or without an interactive terminal, `init` asks nothing: existing values are kept, missing ones take the defaults (first detected client in the FR-07 order with its cheapest known model, auto-update on), and `init` prints what it chose and the commands that change it.
- `init --preview` lists the questions and the defaults it would use, without writing anything.
- `init` never calls a model for these questions; it only looks for the client commands on the path.

---

## 5. Primary User / Execution Flow

### 5.1 Compile (no model)

```mermaid
flowchart TD
    A["compile"] --> B{"Pinned entries fit the flat budget?"}
    B -->|No| X["Error: pinned entries too large (only size error)"]
    B -->|Yes| C{"Pinned + one line per listed entry fit?"}
    C -->|Yes| D["Flat mode, same bytes as today"]
    C -->|No| E{"Scope has a valid tree file?"}
    E -->|No| F["Flat lines until full, closing line, warning"]
    E -->|Yes| G["Pinned, categories, always-open, unplaced, guidance in the tree slice"]
    G --> H{"Everything fits?"}
    H -->|Yes| I["Tree mode index"]
    H -->|No| J["Drop in fixed order, closing line, warning"]
```

### 5.2 Agent lookup

```mermaid
flowchart TD
    A["Session starts with the index"] --> B{"Rule printed?"}
    B -->|Yes| C["Apply it"]
    B -->|No| D{"A category description fits?"}
    D -->|Yes| E["memory_get cat:... (leaf named under 'inside')"]
    E --> F["memory_get entry id"] --> C
    D -->|No, or closing line shown| G["memory_search"] --> F
```

### 5.3 Build and update

```mermaid
flowchart TD
    A["tree build, tree update, or approve with auto on"] --> B{"Client installed?"}
    B -->|No| N["Message; nothing changes; approved entries stay unplaced"]
    B -->|Yes| C["Send lines in batches, get groups or placements"]
    C --> D["Merge, split, merge small, group into levels"]
    D --> E{"Answer passes the checks?"}
    E -->|No, first time| C
    E -->|No, second time| N
    E -->|Yes| F["Tree proposal, or same commit as the approved entry"]
    F --> G["Review and approve"] --> H["Commit, compile"]
```

---

## 6. Edge Cases & Failure Modes

| Condition | Expected System Response |
| :--- | :--- |
| **Empty store** | "No active entries" line, as today; no tree needed. |
| **Store fits the flat budget but has a tree file** | Flat mode; the tree is kept, and `tree status` says it is not shown. |
| **Store grows past the flat budget with no tree** | Flat lines until full, closing line, warnings in compile, approve, doctor and web UI. |
| **Pinned entries alone exceed the flat budget** | Compile error with the largest pinned entries (unchanged rule). |
| **Tree file invalid (format, duplicate identifier, cycle, branch with members, more than 3 levels, unknown version)** | Ignored; scope renders flat with the closing line; doctor fails with the problems; compile warns. |
| **Tree file names an entry that does not exist** | Member skipped, reported. |
| **Category with no renderable member below it** | Not shown, reported. |
| **Tree slice too small for one category line and the closing line** | Only the closing and guidance lines; warning. |
| **Category text contains a secret or a machine path** | Compile fails with a hygiene error naming the category, as for entries; a model answer with it is rejected. |
| **Several spaces in tree mode** | Tree slice split by feature 11 FR-07; each space drops in the FR-04 order within its share. |
| **Some spaces have a tree, others do not, and the index does not fit flat** | Spaces with a tree render in tree mode; the others stay flat within what the flat budget leaves, with the closing line when it overflows. |
| **Category text contains the managed-block markers** | Hygiene error, as for entries (feature 09 FR-06). |
| **No model client installed** | Build and update stop with guidance; approve still works; entries stay unplaced. |
| **Client signed out, over quota, or failing** | Its error is shown; nothing changes. |
| **Client call times out** | Treated as a failure; the temporary directory is removed. |
| **Model answer invalid twice** | Build or update stops; nothing changes. |
| **Model answer places an entry 0 or more than 3 times, invents an identifier, or breaks a limit** | Counted as invalid. |
| **Input over the cap** | Warning; the build needs explicit confirmation. |
| **Build interrupted** | Nothing written; temporary files removed. |
| **Store changed between build and approve** | Re-check per FR-10. |
| **Team direct push rejected because the tree file changed upstream** | Entries pushed alone, unplaced, warning. |
| **Two approves at once** | The existing state lock serialises them; each reads the tree from `HEAD`. |
| **Team member without a client** | Approves work; their entries stay unplaced until someone with a client updates. |
| **Team tree changed by another member** | Read from `HEAD` after sync; no model call. |
| **Team submit mode `auto` falls back to a pull request branch** | Tree change dropped from the branch; entries unplaced; warning to run `tree update`. |
| **Several spaces flat and overflowing** | Flat budget after pinned entries split by feature 11 FR-07; one closing line at the end of the index. |
| **Depth limit reached while regrouping** | Branch split under its parent; if still over, accepted, reported, full build suggested. |
| **Team pull request mode** | Entry pull requests carry no tree change; entries stay unplaced until a separate tree pull request merges. |
| **Entry in more than 3 leaves (hand edit)** | First 3 in identifier order everywhere: rendering, `memory_get`, search. |
| **Entry identifier starting with `cat:`** | Rejected by validation. |
| **Entry changes from `line` to `always`** | Printed as pinned; skipped in its leaves when rendering; taken out of them on the next update. |
| **Entry changes to `none`** | Not shown; skipped in its leaves; taken out on the next update. |
| **General over 10% of placed line tokens, or over 25% of leaves created by updates** | A full build is suggested. |
| **Split leaves out of bounds after 2 passes** | Accepted and reported; no endless loop. |
| **Engine without file import (feature 09 FR-06)** | The tree-mode index is inlined in the engine's global instruction file like any index. Codex reads that file whole; its 32 KiB `project_doc_max_bytes` cap applies only to project files, which the tool never writes (DEP-05). The cost is context tokens, which `doctor` reports. |
| **`init` without an interactive terminal, or with `--yes`** | No questions; existing values kept, otherwise defaults (first detected client, its cheapest model, auto-update on); the choice and how to change it are printed. |
| **No client detected during `init`** | The client question is replaced by a notice naming the defined clients, how to add one and the manual editor; the auto-update question is still asked. |
| **Store with lines in more than one language** | Sent as written; categories may be in either language; no special handling. |

---

## 7. Open Questions & Dependencies

| ID | Question / Dependency | Impact | Status |
| :--- | :--- | :--- | :--- |
| **OQ-1** | Name of the new pinned mode. Answered by the owner (2026-12-04): `always`. | File format | `Closed` |
| **OQ-2** | Should `none` stay offered to agents? Answered by the owner (2026-12-04): no; it stays accepted for people who want search-only entries, but is no longer suggested (FR-01). | Retrieval | `Closed` |
| **OQ-3** | Feature 06 says a user-dictated memory is always in the startup index. Answered by the owner (2026-12-04): keep writing it as `line` and amend feature 06 to "printed or reachable through its category" in the implementation change; refined after the second review: when the index is full, reachable through search (FR-09). | Contract change | `Closed` |
| **OQ-4** | Default limits (flat 1,500, tree slice 1,500, leaf 1,500, branch view 500, input cap 100,000, 3 levels). Answered by the owner (2026-12-04): ship them as defaults and tune with feature 08 runs before release. | Cost, recall | `Closed` |
| **OQ-5** | Default client order and other clients. Answered by the owner (2026-12-04): Claude Code, Antigravity, Codex first; clients are described by definitions so the widely used others can be added as data, and users can add their own (FR-07, DEP-01). | UX | `Closed` |
| **OQ-6** | Auto-update on approve. Answered by the owner (2026-12-04): a per-store setting, on by default (off for team pull request mode); `init` must ask for it and for the tree client and model as numbered lists (FR-17). | Cost, UX | `Closed` |
| **OQ-7** | Multi-membership in v0.7. Answered by the owner (2026-12-04): yes, up to 3 leaves, 1 by default, a warning above 1.3 average. | Scope | `Closed` |
| **OQ-8** | Does the inlined index risk Codex's instruction-file cap? Checked on 2026-12-04 with codex-cli 0.173.0: the cap is `project_doc_max_bytes` (32 KiB by default, not 16,384 bytes), it applies only to project instruction files and cuts silently from the end; a 36 KB global `~/.codex/AGENTS.md` was read whole. The tool writes only the global file, so the default budgets stay, the 16,384-byte warning of feature 09 is replaced, and the limit is re-checked per release (DEP-05). | Compatibility | `Closed` |
| **DEP-01** | Non-interactive invocation, model selection, tool and file restrictions and output format of each built-in client (Claude Code, Antigravity, Codex) must be verified on current versions before release. Candidates for further built-in definitions, each added only after the same check: Gemini CLI, Cursor CLI, GitHub Copilot CLI, OpenCode, Qwen Code, Kiro CLI, Amp and Aider. | Compatibility | `Open` |
| **DEP-02** | Feature 08 measures recall and cost in tree mode (off-index paraphrase tasks at 100, 300 and larger stores) against flat mode and the full Markdown file. Test design is the next step after this spec. | Evidence | `Open` |
| **DEP-03** | Feature 09 FR-06 (index inlined into instruction files) and FR-05 (short bodies in search answers) apply unchanged in tree mode. | Compatibility | `Open` |
| **DEP-04** | The feature 04 web UI gains the tree page; its security rules (loopback only, token, CSRF) apply to the new actions. | Security | `Open` |
| **DEP-05** | Codex instruction-file behaviour (global file read whole; `project_doc_max_bytes` only for project files) was observed with codex-cli 0.173.0 and is re-checked on the current version before each release; if a cap on the global file appears, feature 09's size warning gets that limit. | Compatibility | `Open` |

---

## 8. Review & Approval Record

> One row per event, appended at the end, never rewritten. The record starts with the 2026-12-24 change; earlier approvals predate it.

| Date | Kind | Scope | Author model | Reviewer model | Outcome | Ledger |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| 2026-12-24 | waiver | `FR-07` built-in Codex models, `CTI-212` | — | — | discussion waived by owner: the change was already reviewed in several cross-model rounds | — |
| 2026-12-24 | approval | `FR-07` built-in Codex models, `CTI-212` | — | — | approved by owner | — |
