---
id: feature.15-round-trip-and-scope-guardrails.bdd
type: bdd
feature: 15-round-trip-and-scope-guardrails
status: in_review
last_updated: 2026-12-08
---

# Round-Trip and Scope Guardrails — Acceptance Criteria

> Behavioral scenarios for [prd.md](prd.md) (`FR-01`–`FR-04`).

## Scenario Index

| ID | Requirement | Category | Title | Status |
| :--- | :--- | :--- | :--- | :--- |
| `RSG-01` | `FR-01` | Happy Path | Search schema advertises project-only boolean and omits scope | `Pending` |
| `RSG-02` | `FR-01` | Happy Path | Project-only search returns only project-local entries | `Pending` |
| `RSG-03` | `FR-01` | Edge Case | Project-only search with zero matches hints at active spaces without returning them | `Pending` |
| `RSG-04` | `FR-01` | Edge Case | Multi-query project-only search with zero matches hints at active spaces | `Pending` |
| `RSG-05` | `FR-01` | Error Handling | Non-boolean project-only filter is refused | `Pending` |
| `RSG-06` | `FR-01` | Compatibility | Legacy project scope filter still works with strict empty results and hint | `Pending` |
| `RSG-07` | `FR-01` | Error Handling | Legacy non-project scope value is refused | `Pending` |
| `RSG-08` | `FR-02` | Happy Path | Fully expanded global index with no project spaces emits full-coverage note | `Pending` |
| `RSG-09` | `FR-02` | Edge Case | Global index with an active search-only entry emits partial-expansion note | `Pending` |
| `RSG-10` | `FR-02` | Edge Case | Global index with a remembered project space emits partial-expansion note | `Pending` |
| `RSG-11` | `FR-02` | Edge Case | Global index with remaining one-line entries emits partial-expansion note | `Pending` |
| `RSG-12` | `FR-02` | Edge Case | Unexpanded index emits no expansion note | `Pending` |
| `RSG-13` | `FR-02` | Happy Path | Inline and import engines receive identical compiler-backed guidance without contradiction | `Pending` |
| `RSG-14` | `FR-02` | Happy Path | Fully expanded project index emits project-scoped full-coverage note | `Pending` |
| `RSG-15` | `FR-03` | Happy Path | Tree guidance and search description make category opening conditional while keeping categories | `Pending` |
| `RSG-16` | `FR-04` | Happy Path | Search description encourages concise system-and-concept keywords | `Pending` |

---

## Scenarios

### FR-01

#### Scenario RSG-01: Search schema advertises project-only boolean and omits scope
- **GIVEN:** the MCP tool list
- **WHEN:** an agent inspects the search tool input schema
- **THEN:** the schema does not advertise a scope property, and it advertises a boolean project-only property defaulting to false whose description says leaving it false searches the project and every active space and setting it true excludes all spaces

#### Scenario RSG-02: Project-only search returns only project-local entries
- **GIVEN:** a project with one project-local entry and one matching entry in an active space
- **WHEN:** an agent searches with project-only set to true
- **THEN:** only the project-local entry is returned

#### Scenario RSG-03: Project-only search with zero matches hints at active spaces without returning them
- **GIVEN:** a matching entry in an active space and none in the project-local store
- **WHEN:** an agent searches with project-only set to true
- **THEN:** zero results are returned, and a warning names the matching active space and says to search again without project-only; when no active space matches, no such warning is emitted

#### Scenario RSG-04: Multi-query project-only search with zero matches hints at active spaces
- **GIVEN:** a matching entry in an active space and none in the project-local store
- **WHEN:** an agent runs a multi-query search with project-only set to true
- **THEN:** zero entries are returned, and a warning names the zero-match queries and the matching active space

#### Scenario RSG-05: Non-boolean project-only filter is refused
- **GIVEN:** an active memory store
- **WHEN:** an agent calls search with a non-boolean project-only value
- **THEN:** the call returns an error response without searching

#### Scenario RSG-06: Legacy project scope filter still works with strict empty results and hint
- **GIVEN:** a matching entry in an active space and none in the project-local store
- **WHEN:** an agent searches with legacy project scope
- **THEN:** zero results are returned, and a warning names the matching active space and says to search again without scope

#### Scenario RSG-07: Legacy non-project scope value is refused
- **GIVEN:** an active memory store
- **WHEN:** an agent searches with a legacy team scope value
- **THEN:** the call returns an error response guiding the caller to the space filter or project-only filter

### FR-02

#### Scenario RSG-08: Fully expanded global index with no project spaces emits full-coverage note
- **GIVEN:** a store where every active entry is expanded in full, no active search-only entries exist, and no remembered project has enabled spaces
- **WHEN:** the global startup index is compiled
- **THEN:** the compiled index ends with the full-coverage note telling the agent to apply the entries directly without calling search or fetch unless it needs pending proposals

#### Scenario RSG-09: Global index with an active search-only entry emits partial-expansion note
- **GIVEN:** a store where listed entries are expanded in full and one active entry is search-only
- **WHEN:** the global startup index is compiled
- **THEN:** the compiled index does not emit the full-coverage note and instead emits the partial-expansion note

#### Scenario RSG-10: Global index with a remembered project space emits partial-expansion note
- **GIVEN:** a global store where every global active entry is expanded in full, and one remembered project folder has an enabled space
- **WHEN:** the global startup index is compiled
- **THEN:** the compiled global index does not emit the full-coverage note and instead emits the partial-expansion note

#### Scenario RSG-11: Global index with remaining one-line entries emits partial-expansion note
- **GIVEN:** a store where some entries are expanded in full and at least one entry stays a one-line summary
- **WHEN:** the global startup index is compiled
- **THEN:** the compiled index emits the partial-expansion note

#### Scenario RSG-12: Unexpanded index emits no expansion note
- **GIVEN:** a store with expansion turned off or zero entries
- **WHEN:** the global startup index is compiled
- **THEN:** neither the full-coverage note nor the partial-expansion note is emitted

#### Scenario RSG-13: Inline and import engines receive identical compiler-backed guidance without contradiction
- **GIVEN:** a fully expanded global store with no project-enabled spaces
- **WHEN:** engine files are refreshed for inline engines and read by import engines
- **THEN:** the compiled index contains the full-coverage note for all engines, and inline engine blocks use the matching non-contradictory tool footer that preserves the direct-save proposal instruction

#### Scenario RSG-14: Fully expanded project index emits project-scoped full-coverage note
- **GIVEN:** a project with an enabled space whose active entries all expand in full with no search-only entries
- **WHEN:** the project index is compiled
- **THEN:** the compiled project index ends with the project-scoped full-coverage note and makes no claim about the global index

### FR-03

#### Scenario RSG-15: Tree guidance and search description make category opening conditional while keeping categories
- **GIVEN:** a space with an approved summary tree and a matching entry whose body is inlined in search results
- **WHEN:** the tree index is compiled and an agent searches for that entry
- **THEN:** search still returns matching categories, and both the tree guidance line and the search tool description instruct opening a category only when returned entries do not already answer the question

### FR-04

#### Scenario RSG-16: Search description encourages concise system-and-concept keywords
- **GIVEN:** the MCP tool list
- **WHEN:** an agent reads the search tool description
- **THEN:** the description advises using concise system and concept keywords rather than long sentences
