# ADR-0025: Purchasing and goods receipt: a `core/purchasing` module, parties in master data, gate in its own module

| | |
| --- | --- |
| Status | **Accepted by the owner and the CTO office, 30 Nov 2026 (D29)**, with the answers in "Owner's answers" below. Builds on owner decisions D26 and D27 |
| Builds on | [ADR-0004](0004-inventory-core.md) (inventory core), [ADR-0008](0008-idempotent-commands.md) (idempotent commands), [ADR-0011](0011-inventory-allocation-and-stock-segregation.md), [ADR-0012](0012-integration-framework.md) (connectors), [ADR-0016](0016-foreign-keys-and-module-boundaries.md) (module boundaries) |
| Design | [purchasing-design.md](../purchasing-design.md) |

## Context

Inventory is the stock ledger, and it is being built first. The warehouse design needs the inbound side: purchase orders, a supplier's packing list, a vehicle at the gate, a receiving screen with discrepancies, and put-away. The [warehouse UI plan](../tasks/warehouse-ui/README.md) assigns "expected receipts and receipt confirmation" to `core/purchasing` but no design exists. `core/master-data` has no suppliers, and no module owns purchase orders.

The owner decided:
- **D26.** For the first version, purchase orders live in loomtiq, entered on screen or imported from a file. ERP connectors come later and fill the same tables.
- **D27.** The supplier portal comes later. A supplier's packing list must later be submittable by a supplier user. Supplier sign-in is not designed now.

The rules that bind the choice: one write path (rule 2), no updates to posted documents (rule 7), idempotent commands (rule 11), nothing about a country, industry or client in core (rule 8), and module imports only through `index.ts` (rule 6).

## Decision

### 1. One new module, `core/purchasing`, that never writes inventory

`core/purchasing` owns the purchase order, the expected receipt, the goods receipt note (GRN) and its discrepancies. It reads items and locations through `core/inventory`'s `index.ts` and suppliers through `core/master-data`'s. When a GRN is confirmed it calls inventory's `ReceiveStock` through an application port, and put-away is inventory's `PutAway`. Inventory never imports purchasing.

### 2. A supplier is a party in `core/master-data`

One `party` table with `party_role` rows (supplier first; customer and subcontractor later), and typed `party_identifier` rows whose types come from the pack. Core stores a code, names, status, default currency, a contact and address text. Tax numbers and address formats are pack data. Parties are inactivated, never deleted.

### 3. A confirmed purchase order changes only by revision

A draft is editable in place. A confirmed PO is never edited: an amendment adds a revision (full header and lines, line ids kept), and cancel and close are status events in an append-only table. How much has been received is a projection written in the GRN confirm transaction, never a column edited on the PO. Each PO has an external `source` (`systemKey`, `externalId`, `externalVersion`) with a unique index, so a connector or an import re-sending a document updates the same one. Import uses `platform/migration`; connectors use the external number as the `commandId` source (ADR-0008).

### 4. Gate entry and gate pass live in a separate `core/gate` module, built after the first receipt flow

A gate visit and a gate pass serve inbound and outbound vehicles and returnable goods, and have their own two-level approval. They are not purchasing. A GRN may name a gate visit id as a checked reference; purchasing never reads gate tables. Country transport documents are pack-defined document types attached to a visit. Until `core/gate` exists, a GRN works with a free-text vehicle reference.

### 5. Confirming a GRN posts the stock in the same transaction, through a port

`ConfirmGoodsReceipt` validates against the PO and tolerance, calls `ReceiveStockPort.receive` (implemented by inventory, given the same transaction), stores the movement id and the progress rows, and writes outbox events, in one transaction. The inventory command id is derived from the GRN's. If inventory refuses, the GRN stays a draft. A confirmed GRN is never edited; `ReverseGoodsReceipt` creates a reversal GRN and calls inventory's `Reverse`.

Purchasing passes no stock status. Inventory sets it from the item's tracking policy: a status-controlled item lands in `quality_hold`, reason `awaiting_qc`; others land `available`.

### 6. The expected receipt is optional and supplier-ready

An expected receipt (packing list, advance shipping notice) is tied to PO lines, carries declared handling units with typed attributes marked `source: supplier`, and has a `submittedBy` kind (`buyer` now, `supplier` when the portal exists). It posts nothing. A correction is a void plus a new one that `replaces` it (ADR-0011 §7). Every query takes a supplier filter so the portal can force it from the session.

### 7. Discrepancies and tolerance are configuration

Discrepancy kinds (`short`, `excess`, `damaged`, `wrong_item`) and dispositions (`accept`, `return`, `claim`, `inspect`) are fixed core lists; reason codes come from the pack. Over- and under-receipt tolerance is the decision table `purchasing.receipt_tolerance` in `platform/rules`, by precedence supplier and item, supplier, item class, branch, default. Beyond tolerance, a second person with `purchasing.goods-receipt.approve` must confirm; the same rule becomes an approval request when `core/approvals` exists. Damaged, returned, claimed and wrong-item quantities are recorded on the GRN and not posted.

### 8. Inspection is an interface

Purchasing defines the port `InspectionPolicy.requires(item, supplier, branch)` and publishes `purchasing.goods_receipt_confirmed.v1` with an `inspectionRequired` flag. The first implementation reads the item's tracking policy. A future `core/quality` supplies the real answer and consumes the event. Releasing stock from `quality_hold` stays inventory's `ChangeStatus`.

## Owner's answers (30 Nov 2026)

- **Q1** Goods rejected at the dock make no ledger entry in v1.
- **Q2** No receipt without a purchase order in v1. It becomes a setting later.
- **Q3** A purchase order line carries an optional price with currency (`@loomtiq/money`), with no taxes. Valuation (M4) uses it.
- **Q4** Confirming a purchase order needs one permission. Approval levels wait for an approvals module.
- **Q5** Gate entry and gate pass go in a separate `core/gate` module, built after the first receipt flow.
- **Approvals (D31).** Until an approvals module exists, every approval step checks an `approve` permission and that the approver is not the person who entered the document.
- **One transaction (D32).** `ConfirmGoodsReceipt` and inventory's `ReceiveStock` commit or fail together, in one transaction. `executeCommand` gains a way to run a command inside a caller's open command session: INV-T03d, after INV-T03a. The fallback in design §14 isn't needed.
- **Items (D33, [ADR-0027](0027-item-master-in-master-data.md)).** Items and variants are owned by `core/master-data`. Purchasing reads them through master-data's `index.ts`.

## Consequences

- New module `core/purchasing` and new contracts `purchasing-read` and `purchasing-commands` in `core/contracts`. New tables `party`, `party_role` and `party_identifier` in `master_data`.
- New permission keys: `master-data.party.*`, `purchasing.purchase-order.*`, `purchasing.expected-receipt.*`, `purchasing.goods-receipt.*`, `purchasing.discrepancy.*`, and later `gate.*`. Only the allowed actions are used.
- One decision key is added: `purchasing.receipt_tolerance`.
- Inventory needs: a way to call `ReceiveStock` inside the caller's transaction (INV-T03), and a ledger filter by source document (INV-T17) for the put-away stage on the control tower.
- The `ReceiveStock` contract has no status or PO-line field today. Status comes from policy (and, since the 20 Dec 2026 amendment, a line's `holdForInspection` request); the PO line stays on the GRN. If a movement-level PO line reference is wanted, that is an inventory contract change.
- Screens can be built first against an in-memory API, then the backend follows (see the milestones in the design).
- ERP connectors and the supplier portal add adapters and screens only; they use the same commands and tables.

## Alternatives considered

| Option | Why not |
| --- | --- |
| Put the GRN inside `core/inventory` | Mixes buying documents (PO, supplier, claim) into the stock ledger, and inventory would then serve one source of stock. Other sources (production, returns, transfers) would need the same exceptions. A separate module keeps inventory a ledger |
| Put purchase orders in `core/master-data` | A PO is a transactional document with a lifecycle and receipts, not a master |
| A supplier table in `core/purchasing` | Customers and subcontractors (inventory §6.10, owner and location) need the same party; two copies would drift |
| Edit confirmed POs in place and keep a history table | Breaks rule 7, and a receipt that was checked against one quantity could later point to another |
| Store received quantity as a column on the PO line | An edited posted document; a drift risk. A rebuildable projection gives the same speed |
| Post the receipt by an outbox event, after the GRN commits | The GRN could say confirmed while the stock is missing, the exact failure mode 3 in [inventory §2](../inventory-design.md#2-why-a-new-model-the-failure-modes-it-avoids). Retries would only hide it |
| Gate entry and gate pass inside `core/purchasing` | Outbound passes and returnables are not purchasing, and the module would grow a second approval flow. Cost of the choice: one more module, and gate screens wait for it |
| Allow receipts without a PO in v1 | Adds a second matching path (and an approval) before the PO path works. Can become a setting later |
| Post damaged and rejected goods to inventory as `blocked` stock | Makes goods we have not accepted look like ours. Open question Q1 in the design, for the owner |
| Design supplier sign-in now | Needs an identity decision for outside users in `platform/iam` and its own ADR (D27) |

## Amendment, 7 Dec 2026: gate visit and waiting charges

Status: **Accepted by the CTO office, 7 Dec 2026.** The owner decided on 6 Dec 2026 that waiting charges are in scope for the demo. Builds on §4 and §7 of this ADR, [ADR-0008](0008-idempotent-commands.md), [ADR-0014](0014-quantity-and-money.md) and [ADR-0016](0016-foreign-keys-and-module-boundaries.md).

**Context.**
- A supplier's vehicle arrives, waits at the gate, is unloaded, and the goods receipt is confirmed. Today nothing records when the vehicle arrived. The inbound board shows `receivingStartedAt` and says plainly that it is not the arrival (`core/contracts/src/purchasing-read.ts`).
- ERP practice:
  - The gate records a visit: vehicle, driver, the documents it brings, and the in and out times.
  - Each supplier has a free time and an hourly rate. They are agreed terms, and an ERP connector later syncs them.
  - Time beyond the free time is charged. The charge is booked against the receipt, and a debit note follows later.
- ADR-0025 §4 says gate is a separate module "built after the first receipt flow". That condition is now met: confirm posts stock and receives into a quarantine location. The unloading timer (PUR-T13, PUR-T14) gives the instant that ends the waiting.
- Rules that bind the choice:
  - rule 2: one write path;
  - rule 3: money travels with its currency, as decimal strings;
  - rule 4: instants are UTC;
  - rule 6: modules meet only through `index.ts`;
  - rule 7: history never changes;
  - rule 8: nothing about a country, an industry or a client in core.

**Decision.**

**D1. The gate visit lives in `core/gate`, starting now with a small inbound visit.**
- Options:
  - (a) Build `core/gate` now, with only the inbound visit. *Chosen.*
  - (b) Put the visit in `core/purchasing` for now. It means no new module, but it contradicts owner answer Q5. The vehicle log would also have to move later, in a data migration.
- Consequences:
  - Gate gets its own migration chain, so it does not count against the "one schema-changing purchasing task at a time" limit.
  - The keys `gate.visit.view`, `gate.visit.save` and `gate.visit.edit` named in "Consequences" above are now used. `save` records a gate-in. `edit` records a gate-out.
  - Purchasing never reads gate tables, and gate never reads purchasing tables. The host wires two small ports (D4).
- The first version is only the inbound visit: vehicle, driver, expected receipts, gate-in, gate-out. See "Later" for what the mockup shows beyond that.

**D2. What a visit holds. The server sets both instants.**
- A visit holds:
  - id and branch;
  - vehicle reference (text, as the guard types it);
  - driver name;
  - one to ten expected receipts (checked ids, ADR-0016);
  - gate-in instant, UTC;
  - gate-out instant, UTC, empty until the vehicle leaves;
  - who recorded it.
- Options for the instants:
  - Client supplies them. This would allow backdating and so inflate or cut a charge.
  - The server stamps them. *Chosen.* A late entry with a reason and a permission is later work.
- Consequence: the commands carry no instant. A test with a fixed clock sets the instants.

**D3. A visit changes once. One open visit per expected receipt.**
- Gate-out sets the gate-out instant. Vehicle, driver, gate-in and the expected receipts never change.
- An expected receipt can be on only one visit that has not left. The database enforces it with a partial unique index. A second gate-in for it is refused with `expected_receipt_on_site`.
- After gate-out the expected receipt may be named by a new visit, for example when the vehicle returns with the rest. Gate-in is refused unless the expected receipt is submitted and in the caller's branch.
- Voiding a wrong visit is later work (see Q12).

**D4. A goods receipt finds its visit through its expected receipt. No column on the goods receipt.**
- Options:
  - (a) Add `gate_visit_id` to the goods receipt, as design §5.4 lists. It is a purchasing schema change and a change to the draft contract.
  - (b) Purchasing asks gate, through a port, for the newest visit that names the receipt's expected receipt. *Chosen.*
- Consequences:
  - A goods receipt made without an expected receipt has no visit and no waiting charge in this version.
  - Two ports, both wired by the host:
    - Gate asks purchasing for expected receipts by id (number, supplier, status, branch).
    - Purchasing asks gate for arrivals by expected receipt id (visit id, gate-in, gate-out, all receipt ids of the visit).
  - The free-text `vehicleRef` on the expected receipt and the goods receipt stays as it is.

**D5. Waiting terms are a purchasing table, one row per supplier and branch.**
- A row holds the free time in whole minutes (0 to 1440) and the hourly rate as money with its currency. It has a version and is changed in place by one command, with the audit trail. A charge copies the terms it used (D7), so a later change never alters a recorded charge.
- Options:
  - (a) A table `supplier_waiting_terms` in `core/purchasing`. *Chosen.*
  - (b) A pack default plus a per-supplier override. Rejected:
    - A rate carries a currency, and a pack is country or industry data shared by every tenant of an edition (rules 3 and 8).
    - A per-supplier override needs a runtime table anyway, so the pack default would be a second place to look.
  - (c) Columns on the supplier (`party`) in `core/master-data`. Rejected: master data would gain a buying term, and the supplier master stays about identity.
  - (d) A `platform/rules` decision table, as for tolerance. Rejected: it is not built. Tolerance is a constant in `core/purchasing/domain/receipt-tolerance.ts` today.
- No row means no charge. A zero rate means no charge. A default row for every supplier is later work.
- An ERP connector will fill the same row through the same command, with a command id taken from the external document number (ADR-0008, ADR-0012). There is no new table and no source column now.

**D6. The charge rule.**
- Waiting time runs from the visit's gate-in to the **first unloading start**. That is the earliest `start` event of the unloading timer (PUR-T14) across the goods receipts, not discarded, of the visit's expected receipts.
- Chargeable time is the waiting time minus the free time, never below zero. Whole minutes count and seconds are dropped.
- The amount is the hourly rate times the chargeable minutes, divided by 60. It is rounded once, half-up, to the currency's decimal places, through `@loomtiq/money`. It is an exact decimal, never a JavaScript number.
- **Paused unloading time is not charged in this version.** Waiting ends at the first start, so a later pause changes nothing. Pause reasons are free text today, so a rule by reason cannot work yet.
- Options for the charge basis:
  - (a) Pro rata per whole minute. *Chosen.*
  - (b) Per started hour. This is also common in ERP practice, but it overcharges small overruns. It needs a block length in the terms (Q3).
- Not measured, therefore no charge row:
  - no expected receipt on the goods receipt;
  - no visit;
  - no terms;
  - the timer never started. Starting the timer is a clerk's act, so a skipped timer is a data gap, not a free pass. The read says "not measured".

**D7. The charge is recorded at confirm, in the same transaction, in its own append-only table.**
- Table: `goods_receipt_waiting_charge`, in the `purchasing` schema. One row per gate visit, enforced by a unique index. The row names the goods receipt that was confirmed first for that visit.
- When a visit has two expected receipts and so two goods receipts, the first confirm records the charge and later confirms record nothing. They still succeed.
- A row is recorded even when the chargeable minutes are zero. The receiving screen can then say "within free time".
- The row holds:
  - visit id (a checked id);
  - gate-in and unloading-start instants;
  - waiting seconds;
  - free minutes;
  - chargeable minutes;
  - the rate and the amount, each with its currency.
- It is never updated or deleted (rule 7). The later debit note refers to its id. Reversing a goods receipt does not touch it. The debit-note task decides what a reversal means for it.
- Options:
  - (a) Money columns on `goods_receipt`. Rejected: they cannot enforce one charge per visit, and the debit note needs a row id to refer to.
  - (b) A separate table. *Chosen.*
- If the stock posting fails, the charge row rolls back with the confirm.

**D8. Where it is shown.** Two reads in purchasing; the gate and receiving screens call them.
- `GoodsReceiptDetail.waitingCharge`: the recorded row, or null.
- `GET /v1/purchasing/waiting-status` takes expected receipt ids. It returns, per receipt with a visit:
  - the phase: `waiting`, `unloading` or `unloaded`;
  - the waiting time so far, ending at the first unloading start or the server's now, shown "as of" a server instant;
  - the terms;
  - the chargeable minutes and amount so far.
- The same pure function computes both. A screen never computes a charge.
- The gate screen shows it per vehicle on site. The receiving screen shows it beside the unloading timer, and shows the recorded charge after confirm.
- The figures refresh on load, after an action, and on a fixed interval. They do not tick live.

**D9. Permissions.** New keys: `gate.visit.view`, `gate.visit.save`, `gate.visit.edit`, and `purchasing.supplier-terms.save`.
- `waiting-status` needs `purchasing.expected-receipt.view`.
- `waitingCharge` on the goods receipt needs `purchasing.goods-receipt.view`.

**D10. Who owes whom is not decided here.**
- This amendment records the amount and the facts behind it. It does not say whether the supplier owes it to us or we owe it to the carrier.
- That is decided with the debit note, because it also decides which paused time counts.
- Screens say "Waiting charge" and nothing more.

**Later (each is its own task and contract).**
- Debit note and any direction of money.
- Pause reasons from a pack, with a chargeable flag by reason.
- Terms screen, and a default row for all suppliers.
- Connector sync of terms.
- Per started hour or block basis.
- Late gate-in with reason, and void of a wrong visit.
- Gate-out only after unloading is complete (the rule written on `GRN-Gate.dc.html`).
- A true arrival on the inbound board, with the "At gate" tile and gate stage.
- Prefilling the vehicle on the goods receipt from the visit.
- Weights and variance, seal, container, invoice and delivery note numbers.
- The security checklist, photos, reject vehicle, dock assignment.
- Gate pass and its QR scan, outbound visits and returns.
- The ERP posting alert banner.

**Consequences.**
- New module `core/gate`. New contracts `gate-visit`, `gate-visit-commands`, `purchasing-waiting` and `purchasing-waiting-commands` in `core/contracts`. A `moneySchema` is added to `core/contracts/src/money.ts`, mirrored from `@loomtiq/money`.
- New purchasing tables: `supplier_waiting_terms` and `goods_receipt_waiting_charge` (append-only, listed in `core/purchasing/infra/migration.json`). New gate tables: `gate_visit` and `gate_visit_expected_receipt`.
- `purchasing-design.md` changes in the same pull request:
  - §5.4: the gate visit id on the goods receipt is replaced by the link through the expected receipt;
  - §5.6: the first version of `core/gate`;
  - §7: the new commands and reads;
  - §8: the new keys;
  - §10: the new tables;
  - §12: P8 is partly pulled forward.
- `core/purchasing` gets an injected clock for the status read, as it has `businessDateOf` for dates (Q10).

**Alternatives considered:** the options under D1, D4, D5, D6 and D7.

### Decisions on open questions
- **Q1 Who owes whom:** left neutral, as in D10. The screens say "Waiting charge". The owner decides before the debit-note work.
- **Q2:** `core/gate` now, with the inbound visit only (D1).
- **Q3:** pro rata per whole minute, half-up rounding to the currency (D6). Per started hour is later work.
- **Q4:** paused unloading time is not charged in this version. A rule by reason comes when pause reasons are coded in a pack.
- **Q5:** a timer that never started means no charge row, and the read says "not measured". Skipping the timer is a data gap, not a free pass.
- **Q6:** one charge per visit, recorded at the first confirm, from the earliest unloading start across the visit's receipts.
- **Q7:** no terms screen for the demo. Terms are seeded, and later synced from the ERP by the supplier connector, like units.
- **Q8:** there is no mockup for the waiting display. A Waiting column on the gate table, and a panel beside the unloading timer on the receiving screen, both styled from the existing mockup parts. Gate entry goes in the "Supplier & gate" group of the mockup rail. The visit phase is `waiting`, `unloading` or `unloaded`.
- **Q9:** gate-out is allowed at any time for now. "Only after unloading is complete" is later work.
- **Q10:** the implementer looks for an existing clock in purchasing's deps first. Otherwise purchasing gets an injected `now`, as with `businessDateOf`.
- **Q12:** voiding a wrong gate-in is later work. It's not in the demo.
- **Q13:** the demo seed uses 5 free minutes and 600.00 per hour in the demo currency.
- **Q14:** the demo gate role gets `gate.visit.*` and `purchasing.expected-receipt.view`.
- **Task ids:** the waiting tasks are PUR-T30 to PUR-T37, because PUR-T16 to PUR-T29 are taken.

## Amendment, 19 Dec 2026: visit details are stored at gate-in

Status: **Accepted by the CTO office, 19 Dec 2026** (answer Q1 of the gate entry rebuild). This supersedes the items listed in the 7 Dec "Later" list for weights, seal, container, invoice and delivery note numbers, the security checklist and photos (#708 Q1): the gate stores them now, at gate-in, as optional details of the visit (`gateVisitDetailsSchema`, driver phone, container, seal, invoice and delivery note references, the gross weights, the four security checks and up to ten photo ids). The details are nullable and are written only when the visit is created. The visit still changes once, at gate-out (D3). Visits recorded before this have no details. Exit (tare) weight and the variance stay later: the variance is computed in the screen, not stored. Reject vehicle and dock assignment stay later work.

## Amendment, 20 Dec 2026: an inspect decision holds the goods

Status: **Accepted by the CTO office, 20 Dec 2026** (#753). This narrows §5 ("Purchasing passes no stock status") and its Consequences line on the `ReceiveStock` contract.

- **Decision.** A receipt line may ask inventory to hold it for inspection. Inventory's receive line gets one optional field, `holdForInspection` (a boolean). Inventory holds the line, in `quality_hold` with reason `awaiting_qc`, when the field is true **or** the item's tracking policy says so. Purchasing still passes no status and no reason: only this request to hold.
- **When purchasing sets it.** On a line with a `short` or `excess` discrepancy whose disposition is `inspect`. The whole line's accepted quantity is held. `damaged` and `wrong_item` stay unposted, so `inspect` is not offered for them.
- **What follows unchanged.** Purchasing's existing request path (a line that lands awaiting quality opens an inspection request) and quality's release rule (stock leaves `awaiting_qc` only through a disposition) work as before. No migration, no raw SQL, no new port; the host adapter passes the command through.
- **Rejected.** Passing a status (`quality_hold` without `awaiting_qc` opens no request and skips the guarded reason). Posting `available` and then `ChangeStatus` (two movements, a ledger that briefly shows usable goods, a new port).
- **Tasks.** T1 contract (`receiveLineSchema.holdForInspection`), T2 inventory (hold when flag or policy), T3 purchasing (set the flag for short/excess marked inspect). Tasks and their acceptance tests are on #753.
