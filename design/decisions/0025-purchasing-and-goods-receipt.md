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

## Amendment, 25 Dec 2026: a vehicle held or turned away at the gate, dock doors and booked slots

Status: **Accepted by the owner and the CTO office, 26 Dec 2026**, as written (#1726). It replaces the last sentence of the amendment of 19 Dec 2026 ("Reject vehicle and dock assignment stay later work") and adds to the amendment of 7 Dec 2026, whose D3 and D6 stand. Its decisions are numbered G1 to G6.

**Context.** The owner asked on 25 Dec 2026 for every flow of the approved screens and every step of the customer's inward process in the app. What they show and what the code does today, checked on develop at `89de58eb`:

- The customer's process has a gate check (step P04, gate G1) that ends in let in, hold or turn away, and a dock slot before it (step P03).
- `GRN-Gate` draws "Reject vehicle", "Assign dock" with the free doors, and a vehicle "Waiting for dock". `MOB-GatePass` draws "Reject", "Hold" and "Approve gate in" on the guard's phone. `GRN-Inbound` draws today's dock schedule by door and hour: booked, unloading and late.
- Today a gate visit is created at gate-in and changes once, at gate-out (7 Dec, D3). Nothing records a vehicle that was not let in, and there is no door.
- The waiting time that is charged runs from the visit's gate-in to the first unloading start (7 Dec, D6).
- An expected receipt can be on one visit that has not left. A partial unique index enforces it.
- Gate has three keys: `gate.visit.view`, `gate.visit.save` (gate-in) and `gate.visit.edit` (gate-out). In this product the action `approve` means a second person, who did not enter the document (D31).

**Decision.**

**G1. A vehicle that is not let in is a record of its own, a gate stop.**
- A stop holds: branch, vehicle reference, driver name, zero to ten expected receipts, a reason code, a note, up to ten photo ids, who stopped the vehicle and when. The server sets the instants, as for a visit.
- A stop is `held`, and it changes once: to `let_in` or to `turned_away`, with who decided and when. A vehicle that is turned away at once is a stop created as `turned_away`. A vehicle that is let in at once has no stop: gate-in works as today.
- Letting a held vehicle in is the gate-in command, naming the stop. In one transaction the stop becomes `let_in` and the visit is created with the stop's id.
- A stop may name no expected receipt. A vehicle that nobody expects is the plain case of turning away.
- One open stop for an expected receipt, enforced by the database as for a visit. A stop is refused for an expected receipt that is on site.
- Gate-in is refused for an expected receipt that has an open stop, unless it names that stop. Otherwise a plain gate-in would pass the hold by.
- Options:
  - (a) Give the visit states: held, on site, turned away, left. Rejected. The visit would change more than once (D3). A visit that never entered would sit among the vehicles on site unless every read leaves it out. And gate-in would no longer mean the moment of entry, which the waiting charge is counted from.
  - (b) A record of its own. *Chosen.* The visit and its charge do not change, and the stop follows the visit's own rule: it changes once.

**G2. Time on a stop is never charged.**
- The visit starts when the vehicle is let in, so the waiting time of D6 (7 Dec) starts then.
- A vehicle is held at the gate for a reason on its own side, such as missing papers. A vehicle that waits because no door is free is let in and waits on site, where the supplier's waiting terms apply.
- The time held is the stop's own figure, for the gate page and the reports. The receiving screen shows it beside the waiting charge, with its reason, so that a hold cannot hide a wait.
- Whether time on a stop is ever charged is decided with the debit note, as for paused unloading (7 Dec, D10). Until then it is not.

**G3. Who may hold, let in and turn away.**
- Hold: a new key, `gate.stop.save`, for the guard. A reason code from the pack is required, and a note when the code is `other`.
- Turn away, and let in a held vehicle: a new key, `gate.stop.edit`, for the person in charge of the gate. Turning away needs a reason code. Letting in may carry a note. Reading stops needs `gate.stop.view`.
- The action is `edit`, not `approve`, because no second person is required here (D31). Nothing is posted and no money moves, so the key and the audit row are the control. A site with one supervisor on a night shift must still be able to turn a vehicle away.
- The reason codes are a new gate topic of the pack. Core ships none (rule 8).

**G4. The expected receipt of a vehicle that was turned away does not change.**
- It stays `submitted`. It is not voided: the vehicle may return, or another may bring the goods. It may be named by a new stop or a new gate-in.
- Voiding it stays the act of the buyer or the supplier, as today.
- The gate page and the inbound board show the newest stop of an expected receipt, with its time and reason, until a newer visit exists. Purchasing gets it through the port that already tells it about visits. Gate still reads no purchasing table.
- No visit means no waiting charge.
- The supplier portal does not show it in this version (ADR-0031 D6). Telling the supplier belongs to alerts, which are a separate decision.

**G5. A dock door is master data of the branch, in gate. One vehicle on a door at a time.**
- A door has a code, a name and a status, and belongs to a branch. It is inactivated, never deleted (rule 7). Inactivating is refused while a vehicle or an open slot is on the door. Keys: `gate.dock-door.view` and `gate.dock-door.save`.
- A door is given at gate-in or later, while the vehicle is on site. The assignment is a row of its own: visit, door, who and when. A change of door adds a row. The visit row is not touched, so D3 stands. A vehicle on site with no door is "waiting for a door".
- The database refuses a second vehicle on a door. The assignment row has a flag that says the vehicle is on the door, with a partial unique index over it. A change of door and gate-out clear the flag, as gate-out clears `on_site` for an expected receipt today.
- Giving a door at gate-in needs `gate.visit.save`. Giving or changing it later needs `gate.visit.edit`.
- Starting to unload does not need a door: purchasing does not know doors.
- Options:
  - (a) Gate's own table. *Chosen.* A door holds a vehicle, not stock, and gate imports no other module.
  - (b) An inventory location of a dock type. Rejected: stock is received into a quality or quarantine place today, and a place at the dock would change put-away and the stock picture for the sake of a queue of vehicles. A client that stages stock at the dock can give a location the door's code later.

**G6. A booked slot is a plan: one to ten expected receipts, a door and a time window.**
- Receiving staff book it. Keys: `gate.dock-slot.view`, `gate.dock-slot.save`, `gate.dock-slot.edit` and `gate.dock-slot.cancel`. A supplier does not book or change a slot in this version.
- A slot names the expected receipts that one vehicle brings, as a visit does. One open slot for an expected receipt. Two slots on one door may not overlap. The command checks this while it holds a lock on the door row, so no database extension is needed.
- The schedule leaves out a slot once every expected receipt of it is voided. Gate asks purchasing through the port it already uses at gate-in.
- A slot is changed in place, with a version and the audit trail, until its vehicle is let in. From then on it is history.
- "Late" is worked out when the schedule is read: the window has started and there is no visit. It is not stored.
- A slot does not bind the gate: the guard may give another free door (G5).
- G6 is built after G1 to G5. It gives the dock schedule of the inbound board.

**Decisions on open questions.** Each has a recommended default.

| # | Question | Default |
| --- | --- | --- |
| Q1 | A second person to turn a vehicle away | No, so the key's action is `edit` and not `approve` (G3) |
| Q2 | A limit on how long a vehicle is held | None. The gate page shows how long each one has been held |
| Q3 | Must the gate-in of a held vehicle name the stop's expected receipts | No. The papers may have been corrected, so the gate-in names its own |
| Q4 | What a stop records about the vehicle | Vehicle, driver, reason, note and photos. Weights, the seal and the security checks are taken at gate-in, as today |
| Q5 | The first reason codes in the apparel pack | `papers_missing`, `seal_broken`, `not_expected`, `outside_hours` and `other` |
| Q6 | The length of a slot | The person who books sets both ends. A default length per door is later |
| Q7 | The handheld | The same commands. `MOB-GatePass` gets Hold and Reject once the web has them |
| Q8 | Voiding a wrong stop | Not in this version, as for a wrong visit (7 Dec, Q12) |

**Consequences.**
- New gate tables: the stop and its expected receipts, the dock door, the door of a visit, and the dock slot. Each has `tenant_id`, forced row-level security and the two-tenant suite. No raw SQL file and no new dependency.
- New contracts for the stop, the door and the slot, and one optional field on gate-in (the stop), so an old retry keeps its fingerprint (rule 11). The visit read gains the door. The port from gate to purchasing gains the newest stop.
- New keys: `gate.stop.view`, `gate.stop.save`, `gate.stop.edit`, `gate.dock-door.view`, `gate.dock-door.save`, `gate.dock-slot.view`, `gate.dock-slot.save`, `gate.dock-slot.edit` and `gate.dock-slot.cancel`.
- A new pack topic for the gate's reason codes, and the pack check learns it.
- Gate has its own migration chain, so these tables do not wait for purchasing's turn.
- Not in this amendment: doors for outbound loading (ADR-0030), gate-out only after unloading is complete, weighbridge and number-plate checks, alerts and messages to the supplier, and a supplier booking its own slot.

**Alternatives considered:** the options under G1 and G5.

## Amendment, 25 Dec 2026: a delivery received in parts

Status: **Accepted by the owner and the CTO office, 26 Dec 2026**, as written (#1726). R6 was changed on 29 Dec 2026, accepted by the owner (CTO office): the shortages of a line are added up over all its parts (#2182). It changes what the inbound stage and the expected receipt status mean, adds one decision to the dispositions of §7, sets what the tolerance of §7 is judged against, and changes D6 of the amendment of 7 Dec 2026 for a later visit (R8). Its decisions are numbered R1 to R9.

**Context.** The customer's inward process has a deviation step (P05a) in which a delivery that is short is confirmed for what arrived, and the rest stays expected. `GRN-Confirm` draws it: the decision "Keep open — backorder" on a missing package, and the choice between "Full GRN: close the ASN; missing packages become a claim" and "Partial GRN: confirm 82 rolls now; keep 4 open". What the code does today, checked on develop at `89de58eb`:

- A short line must be explained by discrepancies, and a discrepancy is decided as `accept`, `return`, `claim` or `inspect`. None of them means "it is still coming".
- A second goods receipt for the same expected receipt is not refused once the first is confirmed. But it is compared with the full declared quantity again (`findExpectedQuantities`), and nothing knows what is still expected.
- The inbound stage treats any confirmed goods receipt as the end (`newestReceipt` in `core/purchasing/domain/inbound-stage.ts`).
- The expected receipt status `received` is in the contract, and no command writes it.
- Whether a line needs a second person is judged against the order line's open quantity (`checkTolerance(line.openValue, line.countedValue)`), not against what the packing list declares. A packing list for part of an order line is therefore "under" today.
- At the gate, an expected receipt may be named by a new visit after the first has left (7 Dec, D3), and each visit has its own waiting charge. The charge takes the earliest unloading start of every goods receipt of the expected receipt (`findVisitUnloadingEvents`), so a second visit would get a waiting time of zero.
- A supplier's document number is unique among expected receipts that are `draft` or `submitted` (`liveSupplierDocumentWhere`).
- An expected receipt is not voided while a goods receipt names it.
- Quality stores a result for a whole receipt against one goods receipt (`receipt_result`).
- A supplier user holds `purchasing.expected-receipt.edit` (ADR-0031 D5).

**Decision.**

**R1. One expected receipt may have several confirmed goods receipts.**
- Each is a posted document of its own, with its number, its movement and its discrepancies (rule 7). A later one changes nothing of an earlier one.
- Options:
  - (a) One goods receipt for an expected receipt, and the rest becomes a new expected receipt. Rejected: the supplier sent one packing list, its document number is unique among live expected receipts, and its declared packages would have to move to another document.
  - (b) Several goods receipts against the same expected receipt. *Chosen.* The gate already allows a second visit for it, and no table forbids it. What is missing is the knowledge of what is still expected.

**R2. "Still expected" is a decision on a shortage.**
- A `short` discrepancy gets a fifth decision, `keep_open`: this quantity, and these declared packages, are still expected on this expected receipt.
- It is decided line by line, so one confirmation can claim one shortage and keep another open. "Partial GRN" on the page sets every shortage to `keep_open`, and "Full GRN" leaves none.
- `keep_open` is offered for `short` only, and only on a goods receipt that has an expected receipt.
- A goods receipt with no `keep_open` works as today.

**R3. What is still expected is a projection, written in the confirm transaction.**
- For each line of the expected receipt: declared, received so far, shortage closed, and still expected. It is written when a goods receipt is confirmed or reversed, and it can be rebuilt from the goods receipts, like the received quantity of an order line (§3).
- A new draft for the expected receipt is compared with what is still expected, not with the declared quantity.
- A declared package is received once. A package on a confirmed goods receipt that was not reversed is refused on another.

**R4. The expected receipt stays `submitted` until nothing is expected, and the board gets a stage for the wait.**
- It becomes `received` when a goods receipt is confirmed and nothing is still expected, or when the rest is closed (R5). The status exists, and gets its meaning here.
- The key that keeps a supplier's document number unique covers `received` too. That is what happens today, because nothing sets `received`. A number is free again only when its expected receipt is voided.
- The inbound stages gain `part_received`, between `in_review` and `confirmed`: at least one goods receipt is confirmed, something is still expected, and no draft is open. With a draft open the stage is `unloading` or `in_review`, as for a first part.
- `confirmed` means that nothing is still expected.

**R5. The rest is closed by a person, with a reason.**
- One command closes what is still expected on an expected receipt: for each line the quantity, a decision (`accept` or `claim`) and a reason code. It is a record of its own, append-only. No goods receipt is edited.
- It needs `purchasing.goods-receipt.save`, the key of the person who receives. It is not `purchasing.expected-receipt.edit`, which a supplier user holds.
- Nothing closes the rest by itself in this version. The board shows since when it has been expected.
- Goods that arrive after the rest was closed come on a new expected receipt, as today.
- Closing the rest of an expected receipt does not close the order line: the supplier may still deliver it under another packing list.

**R6. Tolerance: what is kept open is not short, and a packing list is judged against itself.**
- The lower limit is judged against what the expected receipt still expects, when the goods receipt has one. Without one it is judged against the order line's open quantity, as today. This changes today's rule, in which a packing list for part of an order line needs a second person.
- For the lower limit, a quantity that is kept open counts as if it had arrived. A part that is complete apart from what is still expected needs no second person for being a part.
- The upper limit is judged as today, against the order line's open quantity, which earlier parts have already reduced.
- **The open quantity is the one at the confirm** (29 Dec 2026, #2301; a clarification of the line above, no rule change). The confirm locks the order line, works out what is open on it then, and judges the upper limit against that, not against the quantity of the last save. It stores the quantity on the goods receipt line, so its open quantity reads the same later. Two drafts of one order line can no longer both take the same open quantity.
- **Accepting more than the upper limit needs an excess discrepancy** (29 Dec 2026, #2308, #2359): it covers all that is accepted above what is expected or open. The limit is judged against what is expected and against what is open on the order line, both at the confirm. Damaged, wrong and returned goods are taken off first.
- **An excess entry is at most what is above what is due** (30 Dec 2026, #2371, #2386). What is due is the smaller of what is expected and what is open on the order line, both at the confirm. The most that can be on record as excess is the count, less the damaged and wrong goods, less what is due, over all lots of the order line and whatever is decided about the excess.
- **A short claim covers only goods that are missing, damaged or wrong** (29 Dec 2026, #2364; limited further by C5 of the amendment of 30 Dec 2026). At most what is due can be claimed, less the good pieces that came, less what is kept open, less what is claimed as damaged or wrong already. An excess entry never makes goods missing.
- **Taking off much as damaged or wrong needs the second person** (30 Dec 2026, #2386, D31). When more than the under-tolerance of what is due is on record as damaged or wrong, over all lots of the order line and whatever is decided about it, someone else with `purchasing.goods-receipt.approve` must confirm, even when the count is within the tolerance.
- **What is short, damaged or wrong is added up** (30 Dec 2026, #2390, D31), so a loss cannot be split between them or over several parts. On one goods receipt the sum is judged against the under-tolerance of what is due. Over all parts of the delivery it is judged against the under-tolerance of the declared quantity, at the confirm and when a rest is closed. A part that loses nothing more is not asked for a second person. Examples: 4 short and 4 damaged of 86 need the second person, 2 and 2 do not; of 100 in parts, 4 damaged on the first and 3 on the second need the second person at the second.
- **The shortages of a line are added up over all its parts** (29 Dec 2026, #2182). What a part leaves short and does not keep open is added to the shortages already closed on the line, at confirm or by closing the rest, and the sum is judged against the declared quantity. Beyond the tolerance a second person must confirm, even when each part alone is within it. Example, for a line of 100: two parts that each leave 3 short need the second person at the second part; one part that leaves 4 short does not. The second person is the one of every confirm: anyone with `purchasing.goods-receipt.approve` who did not last save this part. A part that leaves nothing more short is not asked for one. Without this rule, many parts could each close up to 5 % and nobody would approve.
- Closing the rest (R5) is judged like a shortage at confirm. The quantity closed is added to the shortages already closed on the line and to what the parts recorded as damaged or wrong (#2390), and the sum is judged against the declared quantity. Beyond the tolerance, the person who closes needs `purchasing.goods-receipt.approve` and must not be the person who confirmed the goods receipt that kept the shortage open (D31). Otherwise keeping a shortage open and closing it later would be a way round the second person.
- Approval levels ("Approve and confirm" on the page) belong to approvals, which are a separate decision.

**R7. The figures.**
- The time per stage, and dock to stock, are measured for each goods receipt, as today.
- On time: the first goods receipt of the expected receipt has a business date on or before the expected date. Both are business dates, and no instant is turned into a date (rule 4). A stop at the gate is not an arrival.
- In full: the expected receipt is `received`, and no shortage of it was decided as `accept`, `claim` or `return`, at confirm or when the rest was closed. While something is still expected it counts as open: neither in full nor failed.

**R8. The waiting time of a visit ends at the first unloading start after its own gate-in.**
- Today the earliest start of any goods receipt of the expected receipt is taken (7 Dec, D6). For a second visit that start lies before its gate-in, so its waiting time would be zero and its charge with it.
- One charge for a visit stays, and so does everything else of D6 and D7.

**R9. What does not change.**
- The gate: one vehicle of an expected receipt on site at a time (7 Dec, D3). The gate pass stays one for an expected receipt, so a second vehicle is let in without one, as any vehicle may be.
- Quality: each confirmed goods receipt opens its inspection requests. The receipt level of ADR-0026 D6 is the goods receipt, as it is stored today: a result for one part stops the releases of that part. A result for the whole expected receipt is not built, and is not decided here.
- The supplier portal does not show "part received" in this version (ADR-0031 D6).
- Before any part is confirmed, a correction of an expected receipt is a void and a new one (§6). After that the void is refused, as today, and a wrong part is corrected by reversing it (Q7).

**Decisions on open questions.** Each has a recommended default.

| # | Question | Default |
| --- | --- | --- |
| Q1 | Two vehicles of one packing list on site together | No. One packing list for a vehicle, or the second vehicle waits. `GRN-Confirm` draws "2 vehicles". Allowing it means that a goods receipt names its visit, which reverses D4 of 7 Dec |
| Q2 | The lower limit is judged against the packing list, not the order line | Yes (R6). It changes today's rule |
| Q2a | A second person for a part whose whole shortage is kept open | No. `GRN-Confirm` still asks for one on a partial receipt. Here it is asked when the shortage becomes final (R6) |
| Q3 | Closing the rest after a number of days | No. A setting can follow, with alerts |
| Q4 | Who closes the rest | `purchasing.goods-receipt.save`, and beyond the tolerance a second person (R5, R6) |
| Q5 | The word on the screen | "Still expected". The mockup's "backorder" is a sales word |
| Q6 | A limit on the number of parts | None |
| Q7 | A reversal of one part | It gives its quantities and packages back to "still expected". An expected receipt that was `received` becomes `submitted` again: it is not a posted document, and its document number was never free (R4) |

**Consequences.**
- Contracts: the decision `keep_open`, the stage `part_received`, the quantities still expected on the expected receipt and on the draft, and the command that closes the rest. A new request field is optional, so an old retry keeps its fingerprint (rule 11).
- Purchasing tables: the projection for each expected receipt line, and the rows that close a rest (append-only, listed in `core/purchasing/infra/migration.json`). The index on a supplier's document number is widened (R4). One migration, which takes its turn in purchasing's queue after #1553. Each new table has `tenant_id`, forced row-level security and the two-tenant suite. No raw SQL file and no new dependency.
- `newestReceipt`, the draft's comparison, the tolerance check, the read of unloading starts for a waiting charge and the dock-to-stock read change. Inventory, quality and gate do not.
- The tasks are written after the answer.

**Alternatives considered:** the options under R1, and one more.
- **One switch for the whole goods receipt** ("the rest is expected: yes or no"). Rejected: one confirmation could not claim one shortage and keep another open, which the table on `GRN-Confirm` does.

## Correction, 26 Dec 2026: facts found while the tasks of the two amendments of 25 Dec were written

Status: **a correction of fact, not a new decision** (#1726). Each line says which sentence above it corrects.

- **No goods receipt is reversed today.** §5 describes `ReverseGoodsReceipt`, and it was never built: a goods receipt is `draft`, `confirmed` or `discarded`. So Q7 of the amendment on parts, and the half of R3 that says the projection is written "at reversal", apply when a reversal of a goods receipt is designed. Until then the projection is written at confirm only.
- **Gate gains one read.** The Consequences of the amendment on parts say that inventory, quality and gate do not change. Gate's read for purchasing gives the newest visit of an expected receipt only, so an earlier part could no longer find its own gate-in once a second vehicle came. Gate therefore gains a read of every visit of an expected receipt, and purchasing matches each goods receipt to its own visit for dock to stock and for R8. Inventory and quality do not change.
- **The stop reaches purchasing through a read of its own.** G4 says purchasing gets the newest stop "through the port that already tells it about visits". That port answers with a visit, and a vehicle that was turned away has none, so the stop comes through a second read beside it.
- **Two schema turns, and one changed check.** The amendment on parts names one migration. Purchasing needs two turns: the decision check on a discrepancy gains `keep_open`, the supplier document index widens and the table that closes a rest is added in the first; the projection table in the second.
- **A posted goods receipt is read again under R6.** A goods receipt line stores no tolerance result, so a line is judged by today's rule when it is read. A part of an order line that was confirmed with approval before R6 now reads as within the tolerance. The reverse happens too (29 Dec 2026, #2182): a later part that one person confirmed under the old rule, and that itself left something short, reads as needing approval when it and the shortages closed before it are beyond the tolerance. Nothing stored changes.

## Amendment, 30 Dec 2026: a claim has its own record

Status: **Accepted by the owner, 30 Dec 2026** (#2365). It adds a record for each claim against a supplier. It changes R6 of the amendment "a delivery received in parts" in one point: what can be claimed as short (C5). Its decisions are numbered C1 to C8.

**Context.** `claim` is a decision on a discrepancy, and on a rest that is closed. It is stored on a posted record, so nothing says later whether the supplier replaced the goods. An order of 100 shows what is missing:

- The first delivery of 50 counts 40 and claims 10. A delivery of 10 replaces them. The last delivery of 50 counts 45, and its 5 missing goods must be claimable.
- Without the delivery of 10, the last delivery of 60 counts 50 and could claim the same 10 again.

On the figures alone, the two cannot be told apart.

**C1. What gets a record.**
- Each discrepancy decided as `claim` gets one claim when its goods receipt is confirmed. Its kinds are short, damaged, wrong and excess.
- Each line of a rest that is closed with the decision `claim` gets one claim too, of the kind short. Otherwise a shortage kept open and claimed later could be claimed twice.
- A claim names the supplier, the order line, its source (the discrepancy of a goods receipt, or the line closure), the kind, the quantity with its unit, the reason code and the branch's business date.
- It holds quantities only, no money. A credit note stays outside.
- Claims made before this change get no record.

**C2. The states.** A claim is `open`, `partly_settled`, `settled` or `withdrawn`. What is still open of it is stored beside its quantity. The state follows from the two:

| State | Still open | How it is reached |
| --- | --- | --- |
| `open` | all of it | made at the confirm or the closing |
| `partly_settled` | some of it | settled for less than its quantity |
| `settled` | nothing | settled for all of it |
| `withdrawn` | nothing | a person withdrew what was still open |

**C3. The history.** Every settlement and withdrawal adds an entry to an append-only table: what was done, the quantity, the goods receipt or the reason, who and when. An entry is never changed. A posted goods receipt never changes either (rule 7).

**C4. Settling is a person's act.** Nothing is settled by guessing: a delivery that is large enough settles nothing by itself.
- **With goods:** the person names the confirmed goods receipt that brought the replacement. It has goods of the same order line, it was confirmed after the claim was made, and it settles no more than it accepted of that order line, over all the claims it settles. An excess claim is not settled with goods: nothing is owed for goods that were too many.
- **Without goods,** such as an agreement with the supplier: a written reason is required.
- **Withdrawing** takes all that is still open, with a written reason.
- All three need `purchasing.goods-receipt.approve`. There is no new permission.

**C5. What can be claimed as short.**
- The rule of R6 stays: at most what is due and missing on this goods receipt.
- In addition, no more than what is missing of the order line: its open quantity, less the good pieces that came, less what is kept open, less what is claimed as damaged or wrong on this goods receipt, less what is still open of its earlier claims. Earlier claims of the kinds short, damaged and wrong count. An excess claim does not.
- The same limit holds for a rest that is closed with the decision `claim`.
- The refusal names how much is still open in earlier claims.
- Damaged, wrong and excess claims are not limited by it: those goods were counted.

**C6. "These goods replace claim …" on the receiving page.**
- A line of a draft can name the claims that its goods replace, with a quantity for each. The page lists the open claims of the order line.
- The claims are settled when the goods receipt is confirmed, in the same transaction, under the rules of C4. This happens before C5 is judged, so a replacement that falls short can be claimed again.
- A confirm that settles a claim needs `purchasing.goods-receipt.approve`, also within the tolerance. Anyone who may save the draft may name the claims.

**C7. The list of open claims.** A person with `purchasing.goods-receipt.view` reads the claims of the branch by supplier, state and order line, and the history of each. Settling and withdrawing start there.

**C8. The supplier does not see claims in this version.** The three tables are closed to a supplier session (ADR-0031 D4), as discrepancies are.

**Consequences.**
- Purchasing tables: `supplier_claim`, `supplier_claim_entry` (append-only, listed in `core/purchasing/infra/migration.json`) and `goods_receipt_claim_replacement` (what a draft line names). One turn in purchasing's migration queue. Each has `tenant_id`, forced row-level security and the two-tenant suite. No raw SQL file and no new dependency.
- Contracts: the reads of claims, the commands that settle and withdraw, and the field `replacesClaims` on a draft line. The field is optional, so an old retry keeps its fingerprint (rule 11).
- Locks: the confirm and the closing take the order lines first and the claims last, in the order of their ids. A settlement with goods holds the goods receipt, then the claim.
- An open claim that nobody settles lowers what can be claimed later. The refusal says so, and the list is where it is put right.
- Inventory, quality and gate do not change.

**Alternatives considered.**
- **Let every earlier claim count, without a record.** Rejected: a replaced claim would still count, and the true claim of the first example would be refused.
- **Settle a claim with the next goods that arrive.** Rejected: the goods may be the rest of the order, and the claim would be lost without anyone deciding it.
- **A state on the discrepancy.** Rejected: it belongs to a posted goods receipt, which never changes.
