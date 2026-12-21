# ADR-0030: Shipping: a `core/shipping` module for dispatch, its gate pass and gate-out, shipping whole handling units

|           |                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| --------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Status    | **Accepted by the owner and the CTO office, 21 Dec 2026**: D1 to D9 as written, and the default for every question in "Decisions on open questions"                                                                                                                                                                                                                                                                                 |
| Builds on | [ADR-0004](0004-inventory-core.md), [ADR-0008](0008-idempotent-commands.md), [ADR-0016](0016-foreign-keys-and-module-boundaries.md), [ADR-0025](0025-purchasing-and-goods-receipt.md) (§4 gate, §5 nested posting, amendment of 20 Dec), [ADR-0028](0028-inventory-tracking-m2.md) (D4 to D7 handling units), [ADR-0029](0029-stock-count-with-freeze.md) (D3 freeze), [ADR-0032](0032-scope-once-per-request.md) (D3 numbers last) |
| Changes   | [platform-plan.md](../platform-plan.md): the `shipping` row stays. The [warehouse UI plan](../tasks/warehouse-ui/README.md) says the gate pass register belongs in `core/shipping` or a new gate module; this ADR settles the outbound pass. Purchasing and gate are not changed                                                                                                                                                    |
| Unblocks  | The dispatch tasks: the contract, the module, its host wiring and its screens                                                                                                                                                                                                                                                                                                                                                       |

## Context

The platform plan lists shipping in core ("dispatch sets, shipments, documents", "gate pass"), but no module exists. The owner wants finished goods received from production, held in a finished-goods warehouse, and dispatched to a customer through a gate pass.

What the code does today, checked in the repository:

- Inventory has `ship`: available stock in storage or staging goes to the virtual `customer` place. It takes a stock key and a quantity and needs a source document. A shipment with a source document cannot be reversed.
- **Whole units ship.** `ship_handling_units` is merged (`core/inventory/application/ship-handling-units.ts`, route `POST /v1/inventory/movements/ship-handling-units`, permission `inventory.ship.save`). It ships whole handling units with every unit nested in them, in one `ship` movement that needs a source document. It takes each key's whole on-hand, runs the same hold, route, reserved and count-freeze checks as `ship`, and refuses the whole command if one key cannot go. A unit named alone leaves its parent in the same posting.
- **A produced line may name a handling unit.** The production report finds or makes the unit and its parent by code, as a receipt line does (ADR-0028 D6), and checks the item's tracking policy: an item kept in units must name one, any other item must not.
- A produced line held on `quality_hold` carries no reason, and the produced line has no `holdForInspection` flag. A receipt line has one (ADR-0025, amendment of 20 Dec).
- Another module can read inventory inside its own transaction. `describeHandlingUnits` gives a unit's code, branch, parent, place and the stock keys of its whole tree. `InventoryRefusal` and `InventoryRefusalCode` are exported, so a host can tell an inventory refusal apart.
- A reservation belongs to a material request line (`reservation.material_request_line_id` is not null), so a dispatch cannot hold stock.
- Master data has no customer: `masterPartyRoles` is `['supplier']`.
- Gate visits are inbound only: a visit needs expected receipts. The inbound gate pass is in purchasing, numbered from the `gate_pass` series, with a random `gp-` code (`core/purchasing/application/gate-pass.ts`).
- A nested command runs under the caller's own rights.

## Decision

### D1. A new module, `core/shipping`, that never writes inventory

It owns the dispatch (a shipment to a customer) and its outbound gate pass. At gate-out it posts inventory's `ship` and `ship_handling_units` commands through ports the host wires, nested in its own transaction, with command ids derived from the gate-out's (ADR-0025 §5, ADR-0008). Inventory never imports shipping.

**Rejected:** a dispatch inside `core/inventory`, for the reason ADR-0025 gave for the goods receipt: it would put a customer document into the ledger.

### D2. Finished goods come in as inventory's production output

It is the existing `production` movement with produced lines only, into a `storage`, `staging` or `quality` place. Its source document names the production job; the type code is chosen in the contract task. A produced line may name a handling unit and its parent, so a carton on a pallet is received in one posting. Shipping keeps no receipt document. When `core/production` exists, it posts the same movement.

### D3. A dispatch line is a record of one of two kinds

- A **whole handling unit**: the unit and everything nested in it.
- A **loose stock line**: a stock key and a quantity in the item's base unit. A key that sits in a unit is refused: name the unit.

Quantities are decimal strings (rule 3). A line keeps a snapshot of item, variant, place, unit and quantity, so the printed note never changes. Package counts are derived (units on the dispatch), never typed.

### D4. A dispatch does not hold stock in this phase

On create, shipping checks that the stock is available and that free stock covers this and other dispatches not yet gated out (a soft check). At gate-out, `ship` takes only unreserved stock (the hard check). A real hold needs inventory's `reservation` to take a general demand reference instead of a material request line. That schema change is a later decision and needs its own approval.

### D5. Gate-out ships whole units

Gate-out posts `ship_handling_units` for the whole units and `ship` for the loose lines, so a dispatch makes up to two movements, both in the gate-out transaction. The dispatch stores both movement ids. Gate-out refuses a unit whose contents changed since the dispatch was made.

### D6. The customer is free text

A customer name, the customer's own order number and a destination. A `customer` party role in master data and a sales order come later. Core says "customer", never "buyer".

### D7. The outbound gate pass belongs to the dispatch

One pass per dispatch. Its number comes from the company's `gate_pass` series, shared with inbound passes. Its QR holds a random code with prefix `dp-`, so it cannot be mistaken for an inbound `gp-` code. This departs from ADR-0025 §4 as purchasing did for the inbound pass; a later gate register reads both through ports.

### D8. Gate-out is a shipping command, not a gate visit

Gate visits need an expected receipt. The guard's command needs `shipping.gate-out.save` and, because nested commands run under the caller's rights, `inventory.ship.save`. The host translates a nested `insufficient_stock` into shipping's `dispatch_stock_gone` and a nested `stock_frozen_by_count` into `dispatch_place_counting`, using the exported `InventoryRefusal`. The transaction rolls back either way.

### D9. A dispatch changes once (rule 7)

It is created `ready` and becomes `shipped` once, in the gate-out transaction, guarded by a row lock and the status. Lines are insert-only. Cancel is a later status change from `ready`. A shipped dispatch cannot be undone, because its ship movements carry a source document; a customer return is a later task. Permission keys: `shipping.dispatch.view`, `shipping.dispatch.save`, `shipping.gate-out.save`.

## Decisions on open questions

The owner and the CTO office accepted every default below on 21 Dec 2026.

| #   | Question                                                                                    | Default                                                                                                                                                                                                                                                                               |
| --- | ------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Q1  | Approve this ADR                                                                            | Approved as written                                                                                                                                                                                                                                                                   |
| Q2  | Where carton codes come from                                                                | The caller sends them, typed or scanned from a printed label. Pallet labels with issued codes are in [ADR-0033](0033-label-printing.md); a carton series follows the same pattern in a later task                                                                                     |
| Q3  | Permission of the item list route                                                           | The route already needs `inventory.stock.view`, so a dispatch screen needs no change there                                                                                                                                                                                            |
| Q4  | Final check of finished goods in this phase                                                 | Plan now and build after the first dispatch demo. Then a produced line gets `holdForInspection`, as a receipt line does, and lands in `quality_hold` with reason `awaiting_qc`. Quality gets an HTTP create route and accepts a variant. Until then finished goods arrive `available` |
| Q5  | Reservation for a dispatch                                                                  | None (D4)                                                                                                                                                                                                                                                                             |
| Q6  | Customer and customer order                                                                 | Free text (D6)                                                                                                                                                                                                                                                                        |
| Q7  | Whole units only for tracked items                                                          | Yes. A loose line naming a key inside a unit is refused (`stock_in_handling_unit`)                                                                                                                                                                                                    |
| Q8  | Unit contents change between create and gate-out                                            | Refuse with `dispatch_unit_changed`. The clerk makes a new dispatch                                                                                                                                                                                                                   |
| Q9  | One or two ship movements at gate-out                                                       | Up to two (D5)                                                                                                                                                                                                                                                                        |
| Q10 | Outbound pass code                                                                          | The number from the shared `gate_pass` series; QR code `dp-` plus a random UUID, in shipping's own table (D7)                                                                                                                                                                         |
| Q11 | Where finished goods land, and put-away                                                     | Straight into a `storage` place; held goods into a `quality` place. The put-away queue lists only `receiving` and `quality` places, so available stock in `staging` is not queued. Widening the queue is a later task                                                                 |
| Q12 | No mockups for the finished-goods receipt, dispatch board, form, print and gate-out screens | Stand-ins from existing mockups, each confirmed by the tech lead before its task is ready                                                                                                                                                                                             |
| Q13 | Navigation                                                                                  | No new group: the receipt and dispatches under Inventory, gate-out next to gate entry                                                                                                                                                                                                 |
| Q14 | Variants in the item picker                                                                 | Yes. The item read already carries each item's variants and its handling-unit flag. A variant is required when the item has variants                                                                                                                                                  |
| Q15 | Customer return, cancel, edit                                                               | None in this phase. Cancel from `ready` is the first follow-up                                                                                                                                                                                                                        |
| Q16 | "Gate-out" also names a vehicle's exit in `core/gate`                                       | Keep "gate-out" in shipping's screens and commands (`record_dispatch_gate_out`). The two are different documents                                                                                                                                                                      |
| Q17 | Approvals on the gate mockup                                                                | None, until an approvals module exists (ADR-0025 D31)                                                                                                                                                                                                                                 |
| Q18 | Business dates                                                                              | The body carries `businessDate`; stored dates come from the host's `businessDateOf`                                                                                                                                                                                                   |

## Consequences

- **New module** `core/shipping` (generator), tables `dispatch` and `dispatch_line`, three permission keys, contract `shipping-dispatch`.
- **Inventory:** nothing more is needed for the ship path. Whole-unit shipping, units on produced lines, reads inside another module's transaction and the exported refusal are merged. Only the optional final-check flag on the produced line (Q4) is left, and it waits for its own tasks.
- **Seed:** a finished item with variants, a finished-goods place, the `dispatch` series and three roles; the gate role gains `inventory.ship.save`.
- No raw SQL, no change to a merged migration, no change to purchasing or gate, no new dependency.

## Alternatives considered

| Option                                         | Why not                                                                         |
| ---------------------------------------------- | ------------------------------------------------------------------------------- |
| Dispatch inside `core/inventory`               | Mixes a customer document into the ledger (ADR-0025's reason)                   |
| Pass and gate-out in `core/gate`               | Gate visits are inbound only; a gate schema and contract change for no gain now |
| Count packages without identity                | Cartons are handling units; counts would drift from the stock                   |
| Transfer to a dispatch staging place on create | Two postings and a place per dispatch; the soft check is enough for now         |
| Reserve stock for a dispatch now               | Needs a schema change in inventory (D4)                                         |
| One pass number for the QR                     | A guessable code at the gate; a random code is already the pattern for inbound  |
