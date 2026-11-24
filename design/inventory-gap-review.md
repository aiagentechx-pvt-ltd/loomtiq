# Inventory gap review: lessons for the apparel edition, ERP integration, and what the design still lacks

**Date:** 25 Nov 2026. **For:** the owner and the tech lead, to decide D14 to D19. **Status:** the owner accepted D14–D19 on 25 Nov 2026, with one principle added: no business behaviour is fixed in code when industries or clients differ, starting with allocation (FIFO is never assumed; FEFO and others are configuration). D14–D17 are recorded in [ADR-0011](decisions/0011-inventory-allocation-and-stock-segregation.md).

The owner asked whether loomtiq's plan covers the problems that recur in apparel stock-keeping, whether ERP integration problems are covered, and whether loomtiq can hold raw materials, value-added stock (such as cut bundles), finished goods and a finished-goods warehouse, matching and allocating stock to what production needs, all configurable.

**Sources:**
- Recurring problems in apparel stock-keeping: balances that don't tally, negative stock, double allocation and hand-written data fixes.
- Research on ERP integration pitfalls.
- [inventory-design.md](inventory-design.md), the approved warehouse screen design ([warehouse-ui](tasks/warehouse-ui/README.md)) and the [inventory plan](tasks/inventory/README.md).


## 1. Summary

- **The core model already solves most of these recurring problems.** Systems that keep stock as running totals with allocated, issued and returned columns suffer the recurring "balance doesn't tally" incidents, negative stock, duplicate rows and hand-written data-fix SQL. loomtiq's double-entry ledger, conditional updates, idempotent commands and reconciliation remove that whole class of problem (§2).
- **Six model gaps** need a decision before inventory is built: stock kept for one order, measured versus supplier values, rules for matching stock to what production needs, store classes, approvals, and some missing movement types (§3).
- **The ERP connector design covers about half of what real ERP integrations need.** It needs its own ADR before any connector task (§4).
- **The approved screen design covers only the raw-material inbound path.** It has no screens for issue to production, value-added stock (cut bundles, embellishment, subcontract), finished goods and packing, the finished-goods warehouse, dispatch, or configuration (§5).

## 2. Recurring problems in apparel stock-keeping that the model already covers

| Recurring problem | How loomtiq covers it |
| --- | --- |
| On-hand reports not matching the balance; negative stock; balance-quantity incidents | One ledger, balances kept in step with it, invariants I1–I7 tested ([inventory-design §6.3, §11](inventory-design.md#11-correctness-strategy)). The negative-stock rule is per policy, `block` by default |
| Two planners taking the same roll; double allocation; locks with timeouts; duplicate barcode scans | Conditional updates under row-level security, hard reservations tied to stock keys, and idempotent commands (ADR-0008), so a repeated scan changes nothing. No application locks |
| Duplicate lots, packages and allocation rows | Unique keys (`NULLS NOT DISTINCT` stock keys), and one command id per command |
| Hand-written SQL to delete wrong uploads, stuck allocations or wrong container membership | History never changes (rule 7): every correction is a reversal or a movement, audited. Expired reservations are released by a job |
| Purchase, storage, inspection and plant units differ; odd units (cones of 2,000 m, 182-litre drums, kilograms with a factor) | Four conversion tiers with item-specific factors ([§6.4](inventory-design.md#64-quantities-and-units)). Yards and cones still need adding to `platform/quantity` |
| Decimal precision and rounding varying by column | Quantities are decimal strings with a precision per unit (rule 3) |
| Stock not usable until the lot passes inspection; only the passed quantity usable; relaxation hold | Status dimension (`quality_hold`, `blocked`) with reason codes from the pack (`awaiting_qc`, `fabric_relaxation` with a release-after time). Only `available` stock can be allocated |
| Rolls on pallets, trays and trolleys, with a history of every move | Nested handling units and the location tree. Every move is a ledger line, so history is free |
| Freezing whole containers for a request | A hard reservation over all stock keys in a handling unit (an addition to §6.12; see G4) |
| Opening stock without a goods receipt | The `opening_balance` movement ([ADR-0006](decisions/0006-greenfield-onboarding.md)) |
| Splitting and merging packages and bundles | Pack and unpack movements, and genealogy links |
| Embroidery, wash and subcontract out and back, with gate passes | `subcontract_send` and `subcontract_receive` to a subcontractor location; the gate pass screens in the approved screen design |
| Post-pack rejection and repacking | Status change, then unpack and pack, with genealogy |
| Multi-company and multi-plant retrofitted late | Tenant, company and branch are in every stock key and every table from the start |
| Time zones breaking business dates in reports | Rule 4: business dates are plain dates at the branch; instants are UTC |
| Client names, units and rules hard-coded in enums and seed data | Rule 8, packs and editions: client and industry data is configuration |

## 3. Model gaps: decisions needed

**G1. Stock kept for one order (D14).** Apparel factories physically segregate stock by buyer PO or order, and that split survives goods receipt. Fabric bought for one order may not be used for another without an order-to-order transfer, which is reported to the ERP. In loomtiq today this is only a reservation, which can be released, and the ERP side can't see it. Established ERPs model it as a separate sales-order stock type, and other ERPs as an inventory owner or project dimension.
- **Proposed:** add an optional **segment** tracking dimension, an order or project reference, switched on per tracking policy, with an `order_transfer` movement type. Stock in a segment can only be allocated to that segment's demand.
- This changes the stock key, so it amends inventory-design and ADR-0004.

**G2. Measured versus supplier values, and attribute history (D15).** Rolls carry the supplier's length and width, then measured values after relaxation and inspection. Allocation must use the measured value when there is one. Systems that lose measured widths have to re-allocate after relaxation.
- **Proposed:** each attribute definition can have a `source`, either supplier or measured. Allocation reads measured first, then supplier.
- Attribute values are never overwritten: a change adds a new value with who, when and why, and the old value stays readable. A length change after relaxation is an adjustment movement with the reason `relaxation`.

**G3. Matching stock to what production needs (D16).** A plain reservation can only say "all from one shade band". Production needs rules such as:
- usable width at least the marker width;
- GSM within ±5% of the BOM's value;
- the same shade group across one cut;
- shrinkage group equal;
- lot from one supplier only.

The rules differ by buyer, style and material.
- **Proposed:** a requirement on each demand line, a list of predicates over typed attributes: equals, one of, at least, at most, between, within a percentage of a target, and the same across the whole demand.
- The predicates come from decision tables in `platform/rules`, picked by precedence: buyer and material, then buyer, then item class, then default. This is the same precedence the approved screen design uses for inspection standards.
- The allocation engine filters candidates by the predicates, then applies the strategy (FIFO, attribute-consistent, nearest).
- This is configuration, never code (rule 8).

**G4. Store classes (part of D15).** Apparel factories have store types: raw-material warehouse, yarn dyeing, dry room, finished-goods warehouse, production floor, MRO, rewinding. Each type allows different items and flows.
- **Proposed:** a **store class** from the pack on warehouse-level locations. It sets which item classes it may hold and which movement types may touch it.
- Also: hard reservations by handling unit (freeze a whole pallet), added to §6.12.

**G5. Approvals (D17).** Approvals appear everywhere and are configured per plant:
- a short goods receipt over tolerance;
- adjustments by value;
- finished-goods in and out;
- gate passes, at two levels;
- inspection concessions;
- disposal.

loomtiq has no shared approval capability.
- **Proposed:** a core approvals module with rules from configuration (who approves, thresholds and levels per branch), used by every module through its `index.ts`. A movement is posted only after approval, so the ledger stays immutable.
- This is also the design addition the movement hub (INV-03) needs.

**G6. Missing movement types (small; in the inventory ADR amendment).**
- `return_production`: leftover, unused or end-bit material back from the floor, by a measured quantity.
- `issue_general`: issue to a cost centre without a job, for consumables and MRO.
- `order_transfer`: see G1.

Also controlled **void** of an inbound document before posting (a wrong packing-list upload), instead of SQL deletes.

## 4. ERP integration: what the connector design must add (D19)

The connector design in the screen design already covers versioned mappings, a retry and error queue with an owner and "mark posted manually", reconciliation, credentials with rotation, an audit log, test steps, and a per-unit ERP. Real integrations with established ERPs also need the following. They go in an **integration framework ADR** before the first connector task.

| Need | Why | Today |
| --- | --- | --- |
| Ordering per record (a reversal after its original; a PO change after its PO) | Out-of-order posts fail or corrupt the ERP | Stated in the screen design, no mechanism |
| loomtiq's command id sent in the ERP's reference field, and a lookup before any retry | Most ERPs have no idempotency key; a timeout can post twice | Inside loomtiq only |
| The ERP's document number, year and line stored on each movement line | Reversal and reconciliation need it (document number, year, item) | Not in the schema |
| A loomtiq reversal triggers the ERP's own reverse or cancel | ERPs have no delete; they reverse with their own reversal movement types | Not defined |
| Error classes (data, authorisation, ERP down, period closed), each with its own retry rule; honour rate limits (HTTP 429, Retry-After, concurrency limits, throttling) | Only data errors should stop after 3 tries; throttling needs back-off | Partly |
| A closed ERP posting period becomes its own error, with "repost in the open period" | Established ERPs reject postings to closed periods | No |
| Inbound change detection per flow: a cursor, an overlap window, a full re-sync, and stale updates dropped | Missed or out-of-order master and PO changes | Partly |
| Mappings also for variants (colour and size to the ERP's SKU or product dimensions), reason codes, and lot or batch classes | ERPs model variants and batches differently | Partly (units, items, suppliers, stores, status) |
| Create the lot or batch in the ERP, with its attributes as batch characteristics, before posting against it | Batch classes, batch dimensions and inventory detail records, depending on the ERP | No |
| Aggregation rules: bins and handling units into the ERP's storage location; which loomtiq moves are never sent | Most ERPs don't see bins | No |
| One status change maps to several ERP movement types depending on from and to (and their reverses) | Stock types differ per ERP | No |
| Whole-document or per-line posting, per adapter, and partial-success replies | Multi-line documents fail partly | Partly |
| Which system owns each field, and a queue for conflicts | Both sides edit masters | Partly |
| A capability list per adapter and version (the ERP's release and edition; whether its warehouse-management add-on is present) | The same flow posts differently | No |
| Dry-run posting, a sandbox flag, replay by filter after a mapping fix, and pause per flow | Safe set-up and recovery | Partly |
| Source document link (PO and line) on outbound events | PO-linked receipts need it | No |

**An ERP with no public API documentation**, such as the first client's, gets an adapter that starts as browser automation. Selectors break when the ERP changes a screen, there's no reliable way to look a record up by key, and throughput is low. Ask the client for API access and a sandbox (in D19).

## 5. What the approved screen design doesn't show yet (D18)

The approved screen design covers supplier dispatch → gate → goods receipt → inspection → raw-material inventory, the connectors, and the floor app for those steps. The model supports all of the following, but no screen is designed for them:

| Missing page | What it holds | Model support |
| --- | --- | --- |
| Issue to production and returns | Picking against a cut order or job, issue by scan, extra material requests, and returns of leftovers and end-bits by measured length | Picking, `issue_production`, `return_production` (G6) |
| Value-added stock: cut bank and bundles | Cut panels as bundles (item: style part, colour, size), bundle tickets, splitting, the cut bank store, and the stage each bundle is at | Production posting, HU type `bundle`, genealogy, store classes (G4) |
| Embellishment and subcontract out and in | Send bundles out with a delivery note and gate pass, receive back good and rejected, and stock at the vendor | Subcontract movements, owner and subcontractor location |
| Finished goods: receipt and packing | Garments from finishing, cartons by ratio or solid prepack, packing lists, carton weight and metal-detector checks, post-pack rejection and repack | Production output, HU type `carton`, prepack templates, pack and unpack |
| Finished-goods warehouse | FG in by pallet, with approval and a security check configurable per plant; put-away; FG stock by buyer PO and destination; FG out | Locations, HUs, store class, approvals (G5) |
| Dispatch | Shipping requests, truck checklist, loading by carton or pallet scan, short shipment, gate out | `ship` movement, gate passes |
| Configuration | Item classes and variant axes, attributes and their sources, HU types and label templates, tracking policies, store classes, requirement rules (G3), allocation defaults, approval rules, inspection standards | Packs and decision tables |

**Proposed order of design:** configuration and issue to production first, because allocation to production is the owner's core need; then value-added stock and subcontract; then finished goods, the finished-goods warehouse and dispatch.

## 6. Is the approved screen design aligned with loomtiq's approach?

Mostly. The items below are where the screen design and loomtiq's decisions differ. Most are fixed by changing a word in the screen design, or by how the screen presents data, not by changing the design.

**Aligned:**
- Status shown as a word plus a colour, never colour alone; one colour per meaning.
- Device rules: container queries; 44 px targets on tablets and 52 px on handhelds.
- ERP-neutral connectors with one adapter per ERP (D9).
- The look, adopted as loomtiq's theme (D6, T03).
- The app shell (T02) and the sign-in layout (T01).
- Measured and supplier values side by side on receiving (fits G2).
- Inspection standards with precedence (the same idea as G3).

**Not aligned yet:**

| Screen design | loomtiq's approach | Fix |
| --- | --- | --- |
| The status board says each roll needs one explicit `stock_state` | D8: the core model stays; the state words are pack labels over status, location and reason | Change the board's text to describe the mapping |
| "Allocated" and "Issued" shown as stock buckets (storekeeper home, executive dashboard) | Allocated is a reservation; issued stock has left; it's a flow | Show Allocated as a reserved quantity beside on-hand, and Issued as a movement total for a period |
| One number per state, mixing rolls and metres | Quantities never add across units | Totals per unit, or a count of rolls |
| "Held for" a buyer PO on each roll | A reservation today; segregated order stock needs G1 | Decide D14 |
| The movement hub with Draft → Approval → Done documents | Postings are immutable; no approvals module yet | G5 and a documents design (D17) |
| The storekeeper's unified task list | No task model | Design it with issue to production (D18) |
| Approval chains on many screens | No approvals module | G5 (D17) |
| Sign-in: SSO, two-step check, language picker, forgot password, badge | Not built; deferred by the owner (D10) | Mark these elements "later" in the screen design |
| Plant cards with sync errors, vehicles and GRNs | Need the connector and receipt modules | Show them as each module arrives |
| Nunito loaded from Google Fonts | Fonts are self-hosted (T03) | No change needed: the screen design is only a picture |
| Client group name, unit codes, sample suppliers | Client names come from configuration; fixtures are neutral | No change needed in the screen design; code uses configuration and neutral data |
| Raw-material inbound only | The owner's scope includes value-added stock, finished goods, the finished-goods warehouse and configuration | Design the missing pages (§5, D18) |

## 7. Decisions for the owner

| ID | Decision | Proposed |
| --- | --- | --- |
| D14 | Stock kept for one order (G1) | Optional segment dimension per tracking policy, plus `order_transfer`. Amends inventory-design and ADR-0004 |
| D15 | Measured versus supplier values with history (G2); store classes and freezing by handling unit (G4) | Yes, as described |
| D16 | Matching stock to production requirements (G3) | Predicates over typed attributes from decision tables, by precedence |
| D17 | A core approvals module (G5) | Yes, before the movement hub and the finished-goods screens |
| D18 | The screen design pages to design next (§5) | Configuration and issue to production first |
| D19 | The integration framework ADR (§4), and asking the client for API access | Yes, before any connector task |

The inventory slice already planned (stock explorer and storekeeper home) is unaffected by D14–D16, apart from new nullable fields in its contract. Its schema tasks (INV-T11 onward) wait for these decisions, as well as for D12 and Docker.
