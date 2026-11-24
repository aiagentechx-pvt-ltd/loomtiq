# ADR-0011: Inventory additions: configurable allocation policy, order-segregated stock, measured attributes, store classes and approvals

| | |
| --- | --- |
| Status | Accepted by the owner, 25 Nov 2026 (D13–D17). Accepted by the CTO office, 25 Nov 2026 (D12). Changes [inventory-design.md](../inventory-design.md) |
| Builds on | [ADR-0004](0004-inventory-core.md) (inventory core), [inventory gap review](../inventory-gap-review.md) |

## Context

The [gap review](../inventory-gap-review.md) checked the inventory design against the problems that recur in apparel stock-keeping and against ERP integration practice. Four model gaps came out of it, and the owner accepted all four. The owner also set a principle: **no business behaviour is fixed in code when industries or clients differ on it.** Allocation is the clearest case:
- apparel draws one shade group first in first out;
- paints and food draw first expiry, first out (FEFO) with a minimum remaining shelf life;
- pharma, if it ever comes, adds retest dates and QA release.

## Decision

### 1. Allocation is a policy: a configured pipeline, not a fixed strategy

Every allocation runs the same four steps. Configuration chooses what each step does; the code never assumes FIFO or any other order.

| Step | What it does | Options, all core functions in a registry |
| --- | --- | --- |
| 1. Eligibility | Hard filters. A candidate that fails one is never offered | Status is `available` (always). Segment matches the demand's (§2). Not expired. Not past its retest date. Remaining shelf life at the demand's **required date**, not today, is at least the minimum. The demand's requirement predicates (§3) hold |
| 2. Consistency | The whole demand, or each part of it, comes from one group | None; same lot; same value of an allocation-key attribute (shade group, batch) |
| 3. Order | Which candidates are taken first | FIFO by receipt date; FEFO by expiry; nearest location; fewest handling units; smallest remnant first (finish part-used rolls) |
| 4. Tie-break | Make the result deterministic | Always by stock key id, last. The same input always gives the same allocation, so property tests and replays hold |

- **Where a policy comes from.** A decision table in `platform/rules` (`inventory.allocation_policy`), which is versioned, date-effective and per tenant. It picks the policy by precedence over the demand's context: demand type (cut order, sales order, job), buyer, item class, branch, then a default. The industry pack seeds the defaults: apparel shade-consistent then FIFO; paints batch-consistent then FEFO.
- **Strategies are code; their choice and parameters are data.** A new kind of strategy is a core change with tests. A new combination or parameter is configuration.
- **Every reservation records the policy id and version** that produced it, so an allocation can always be explained and replayed.
- **Preview.** Before committing, the planner sees the candidates and why each was taken or skipped (which filter, which order).
- **Manual override.** A person may pick other stock, with a reason. The override is audited, and it can never break an eligibility filter: expired or blocked stock stays unavailable.

### 2. Order-segregated stock: an optional segment dimension

- A new optional tracking dimension, **segment**: a reference to an order, project or contract.
- The tracking policy switches it on per item class.
- Stock in a segment can be allocated only to demand in that segment. Unsegmented stock is free stock.
- A new movement type, `order_transfer`, moves stock between segments, needs a reason, and is reported to the ERP like any movement.
- It maps to an ERP's sales-order stock, to project stock, and to inventory owner or project dimensions.
- **The status reason is in the stock key too** (D13, accepted 25 Nov). A balance can then say which reason holds it, so "QC pending" (`quality_hold`, `awaiting_qc`) and "QC hold" (`quality_hold`, another reason) are told apart, as the approved screen design shows. Changing the reason is a `status_change` movement. Both stock-key additions go in one migration, in the first schema task.

### 3. Requirement predicates on demand lines

- A demand line can carry a requirement: a list of predicates over typed attributes:
  - equals, one of;
  - at least, at most, between;
  - within ± a percentage of a target;
  - the same value across the whole demand (this is how step 2's consistency is expressed).
- Examples: usable width ≥ marker width; GSM within ±5% of the BOM's; one shade group per cut; shrinkage group equal.
- Requirements come from a decision table, by the same precedence as policies (buyer and material, buyer, item class, default), so they are configuration.
- The planning module that creates the demand (for example cutting) may add its own, such as the marker width.

### 4. Attributes: handling unit first, source, and history

- **Attribute level.** Per-roll values (shade group, measured width and length, four-point score) belong to the **handling unit**, not the lot. One dye lot splits into shade groups after segregation. Predicates and consistency read the handling unit's value first, then the lot's.
- **Source.** An attribute definition says whether a value comes from the supplier, is measured, or both. When both exist, allocation uses the measured value.
- **History.** Attribute values are never overwritten. A change adds a new value with who, when, why and source; the previous value stays readable. A quantity change after measuring (relaxation shrinks a roll) is an adjustment movement with its reason, never an edit.

### 5. Store classes and freezing by handling unit

- A warehouse-level location carries a **store class** from the pack (raw material, finished goods, production floor, dry room, MRO and so on). A store class lists the item classes it may hold and the movement types that may touch it. The posting engine enforces it like any other movement-type rule.
- A hard reservation can name a whole handling unit, and freezes every stock key inside it (a pallet frozen for a request). A partial freeze of a frozen unit is refused.

### 6. Approvals are a core capability

- A core `approvals` module holds approval requests and their decisions. Rules come from a decision table (who, levels, thresholds, per branch).
- Any module asks for approval through the module's `index.ts`. A movement that needs approval is posted only after it is approved, so the ledger stays immutable and never holds "pending" lines.
- Its design is a separate document, written before the movement hub (INV-03) and the finished-goods screens.

### 7. More movement types

- `return_production`: leftovers and end-bits back from the floor, by measured quantity.
- `issue_general`: issue to a cost centre without a job.
- `order_transfer` (§2).
- **Void** for an inbound document before anything is posted from it, such as a wrong packing-list upload, instead of deleting rows.

## Must not preclude (not built now)

Pharma and life sciences are not on the roadmap. The model must not rule them out:
- expiry and retest dates on lots (eligibility step 1);
- QA release as a status reason;
- recall through genealogy;
- serials;
- an audit trail that can later carry electronic signatures.

No pharma-specific work is planned.

## Consequences

- inventory-design.md §6.1, §6.5, §6.7, §6.8, §6.11 and §6.12 change. The stock key gains `segment` and `status_reason`, in one migration, in the first inventory schema task.
- The read contract (INV-T02) gains nullable `segment` and per-attribute `source` fields. The screen lane doesn't wait.
- The allocation engine is property-tested per strategy and per pipeline: determinism, never allocating ineligible stock, consistency held.
- `platform/rules` already provides versioned, date-effective, per-tenant decision tables with a sandbox; no new capability is needed. Two decision keys are added: `inventory.allocation_policy` and `inventory.requirement`.
- New permission keys: override allocation, order transfer, void inbound document.

## Alternatives considered

- **One fixed strategy per industry in code.** Rejected: clients differ within an industry (one apparel client allocates FIFO, another smallest remnant first), and the owner ruled it out.
- **Order stock as reservations only.** Rejected: a reservation can be released and the ERP can't see it, while apparel clients need physically segregated order stock that is reported on transfer.
- **Attributes in JSON.** Rejected earlier (§6.5): JSON numbers become floats in JavaScript, and range queries need typed, indexed columns.
- **Approvals as a status on movements.** Rejected: it puts pending lines in an immutable ledger.

