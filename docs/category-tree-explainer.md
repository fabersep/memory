# Category Tree Index — Step-by-Step Visual Explainer

This visual guide walks through how `@fabersep/memory` keeps every listed memory entry reachable from the startup index (L0) as a store grows from dozens to thousands of entries.

---

## 1. Overflow and the Closing Line (Flat Mode Safeguard)

While pinned entries plus one line per listed entry fit the flat budget (`tokenBudget`, default 1,500 tokens), `compile` outputs the standard flat list. Once listed entries exceed the flat budget and no tree exists yet, `compile` never fails: it prints pinned entries, fills the remaining flat budget in identifier order, warns with the omitted count, and appends the closing line once at the end.

```mermaid
flowchart TD
    A["Store grows past 1,500-token flat budget"] --> B{"Valid memory-tree.json in HEAD?"}
    B -->|No| C["Print pinned entries + listed lines in ID order until budget full"]
    C --> D["Append closing line:<br/>Some entries are not listed here; use memory_search..."]
    D --> E["Warn on stderr with omitted count (never written into index)"]
    B -->|Yes| F["Switch space to Tree Mode"]
```

---

## 2. Full Build (`faber-memory tree build`)

When a store outgrows the flat budget, a full build sends only entry IDs, types, and summary lines (never bodies or paths) to the configured model CLI in an empty temporary directory:

```mermaid
flowchart LR
    S1["1. Batch entries<br/>(<= 20,000 tokens each)"] --> S2["2. Model groups<br/>each batch into leaves"]
    S2 --> S3["3. Strict-partition merge<br/>across batches (in rounds)"]
    S3 --> S4["4. Split oversized (>1,500)<br/>& merge small (<375)<br/>(max 2 passes)"]
    S4 --> S5["5. Group top-level into<br/>parent levels (<= 3 levels,<br/>branch views <= 500)"]
    S5 --> S6["6. Stage TreeProposal<br/>in pre-memory for review"]
```

---

## 3. Placing One Entry (`tree update` or Auto-Update on Approve)

New or changed entries descend the tree level by level in a single batched pass (one model call per level, not per entry):

```mermaid
flowchart TD
    E["New listed entry approved"] --> L1["Level 1: pick 1–3 top-level categories (or none)"]
    L1 -->|Fits a branch| L2["Level 2: pick leaf under chosen branch"]
    L1 -->|Fits nothing| G["Place in General (cat:<space>:general)"]
    L2 --> Leaf["Added to leaf & fingerprint updated"]
    G --> Leaf
```

---

## 4. Split and Merge

After placements or removals, leaf and branch bounds are repaired automatically:

```mermaid
flowchart LR
    Over["Leaf > 1,500 tokens<br/>(including General)"] --> Split["Split into 2–4 leaves<br/>(re-checking 3-leaf cap)"]
    Under["Leaf < 375 tokens<br/>after removals"] --> Merge["Merge into closest sibling<br/>that stays <= 1,500 tokens"]
    BranchOver["Branch view > 500 tokens<br/>at max depth 3"] --> BSplit["Split branch into 2 siblings<br/>under its parent"]
```

---

## 5. The Rendered Index (Tree Mode)

`compile` never calls a model. It deterministically renders each tree-mode space from committed `HEAD`:

```markdown
## acme

- `must-sign-commits` (rule): Sign every release commit with GPG.

### Categories

- `cat:acme:billing` Billing: Invoice, refund, and payment timeout rules. (inside: `cat:acme:billing-refunds` Refunds, `cat:acme:billing-timeouts` Timeouts)
- `cat:acme:deploy` Deployment: Rollout gates and rollback procedures.

#### Security

- `rotate-keys` (rule): Rotate staging keys every 30 days.

- `new-unplaced-rule` (rule): Newly saved entry not yet placed in a leaf.

- Open a category with memory_get using its cat: identifier.
```

If the tree slice (`treeBudget`, default 1,500) cannot hold everything, parts are dropped in fixed order: **always-open blocks -> `inside` parts -> unplaced lines -> category lines**, and the closing line is appended.

---

## 6. Agent Lookup (2–3 Tool Calls at Any Store Size)

```mermaid
sequenceDiagram
    participant Agent
    participant L0 as Startup Index (L0, cached)
    participant MCP as faber-memory MCP
    Agent->>L0: Reads pinned rules + Categories + inside subcategories
    Agent->>MCP: memory_get(["cat:acme:billing-timeouts"])
    MCP-->>Agent: Path, description, and member summary lines (no bodies)
    Agent->>MCP: memory_get(["timeout-retry-policy"])
    MCP-->>Agent: Full L2 Markdown body and links
```
