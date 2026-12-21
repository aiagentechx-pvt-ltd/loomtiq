# Purchasing and goods receipt: design

| | |
| --- | --- |
| Status | Accepted with [ADR-0025](decisions/0025-purchasing-and-goods-receipt.md), 30 Nov 2026. **The ADR's "Owner's answers" win over this design where they differ.** In particular: one transaction for receipt confirm (D32), and items in master data (ADR-0027) |
| Scope | Suppliers, purchase orders, expected receipts (advance shipping notices), goods receipt and its discrepancies, and the gate entry that starts a receipt. The module is `core/purchasing`, with two small additions in `core/master-data` and `core/gate` |
| Decision record | [ADR-0025](decisions/0025-purchasing-and-goods-receipt.md). Owner decisions D26 and D27 |
| Related | [Inventory design](inventory-design.md), [ADR-0008 idempotent commands](decisions/0008-idempotent-commands.md), [ADR-0011](decisions/0011-inventory-allocation-and-stock-segregation.md), [ADR-0012 integration framework](decisions/0012-integration-framework.md), [warehouse UI plan](tasks/warehouse-ui/README.md), [inventory plan](tasks/inventory/README.md) |

## 1. Summary

Inventory is the stock ledger. Purchasing is the document side of buying: what we ordered, what the supplier says is coming, and what the warehouse counted at the dock. When a goods receipt is confirmed, purchasing asks inventory to post the stock, in the same transaction. Purchasing never writes an inventory table (rule 2).

In one paragraph: **a supplier (a party in master data) receives a purchase order; the supplier may declare an expected receipt (packing list); a vehicle arrives at the gate; the receiving clerk records what was counted in a goods receipt note (GRN); differences are recorded as discrepancies with a reason and a disposition; confirming the GRN posts inventory `receipt` movements; put-away is inventory's `put_away`.** Purchase orders are entered or imported in loomtiq for now (D26). Later an ERP connector fills the same tables through the same commands. Every purchase order carries an external reference for that. The supplier portal comes later (D27), so the expected receipt can be created by a buyer today and by a supplier user later, with no change to its shape.

## 2. Goals and non-goals

| ID | Goal |
| --- | --- |
| G1 | **One receipt path.** A GRN and its stock commit together or not at all. Nothing is edited after confirmation; a mistake is reversed by a new document (rule 7). |
| G2 | **Exact.** Quantities are decimal strings with a unit; prices are money with a currency (rule 3). Business dates are plain dates, instants are UTC (rule 4). |
| G3 | **Neutral.** The core says lot, handling unit and attribute. Rolls, shade and four-point scores are pack data; country documents are pack or edition (rule 8). |
| G4 | **Retry-safe.** Every command has a `commandId` (rule 11). A scanner that resends a receipt line never receives twice. |
| G5 | **Ready for connectors and the portal.** Every document has a source and a supplier, and the same commands serve screens, imports, connectors and later the portal. |

**Not in the first version:** supplier sign-in and the portal screens (D27); ERP connectors (D26, [ADR-0012](decisions/0012-integration-framework.md)); requisitions, quotations and supplier selection; invoices and three-way match; landed cost; supplier return documents; quality inspection itself (an interface only, §5.4); dock booking and weighbridge integration; put-away suggestion rules; taxes and country documents.

## 3. Vocabulary

| Term | Meaning |
| --- | --- |
| Party | A person or organisation we deal with, in `core/master-data`. It has one or more roles (supplier, later customer, subcontractor). |
| Purchase order (PO) | What we ordered from one supplier for one branch. It has lines. |
| Revision | A numbered version of a confirmed PO. A change adds a revision; the earlier ones stay readable. |
| Expected receipt | What a supplier says it is sending against one or more POs: a packing list or advance shipping notice (ASN). Optional. |
| Declared unit | One handling unit (roll, box, pallet) listed on an expected receipt, with its lot and attributes. |
| Gate visit | One vehicle at the gate, in and out, with its checks. In `core/gate`. |
| Goods receipt note (GRN) | The record of what was counted and accepted at the dock. Confirming it posts the stock. |
| Discrepancy | A difference between what was expected and what was counted: short, excess, damaged, wrong item. |
| Disposition | What we do about a discrepancy: accept, return, claim, inspect. |
| Tolerance | How far received may differ from ordered before approval is needed. Configuration, not code. |

## 4. Who owns what

| Concern | Owner | How purchasing uses it |
| --- | --- | --- |
| Supplier (party) master | `core/master-data` | Reads through its `index.ts`. Stores `supplier_id` with no cross-schema foreign key ([ADR-0016](decisions/0016-foreign-keys-and-module-boundaries.md)) |
| Item, variant | `core/master-data` ([ADR-0027](decisions/0027-item-master-in-master-data.md)) | Reads them by id through master data's `index.ts` |
| Location, lot, handling unit, stock | `core/inventory` | Reads location by id through inventory's `index.ts`. Posts only through inventory's commands |
| Units and conversions | `core/reference`, `platform/quantity` | Ordered and received quantities carry units; inventory converts to the base unit |
| PO, expected receipt, GRN, discrepancy | `core/purchasing` | Owns and writes these tables, through `platform/write` |
| Gate visit and gate pass | `core/gate` | A GRN may name a gate visit; purchasing never reads gate tables |
| Approvals | `core/approvals` (not built yet) | Asked through its `index.ts`; v1 uses a permission check (§8) |
| Inspection | `core/quality` (not built yet) | Interface only (§5.4) |
| Numbers | `platform/numbering` | PO and GRN numbers, server-issued and gapless |
| Tolerance and defaults | `platform/rules`, `platform/settings` | One decision table (§5.5) and branch settings |
| File import | `platform/migration` | PO import (§5.2) |

Purchasing imports `core/master-data` and `core/inventory` only through their public `index.ts`. Inventory and master data never import purchasing. The tier rules in [ADR-0002](decisions/0002-tiers-platform-core-editions.md) hold.

## 5. Model

### 5.1 Suppliers

`core/master-data` has organisation, company, branch, org-unit and cost-centre tables today and no parties. [Platform plan](platform-plan.md) Phase 2 lists parties as a master. We add **one `party` table with roles**, not a supplier table, because customers and subcontractors (inventory §6.10) need the same thing.

| Table | Fields in the first version |
| --- | --- |
| `party` | id, code (unique per tenant, from numbering), legal name, short name, status (`active` or `inactive`), default currency, default lead time in days (nullable), contact name, contact email, contact phone, address lines as text |
| `party_role` | party id, role key (`supplier` first), effective dates. A party can be a supplier at one company and not at another by a row per company |
| `party_identifier` | party id, identifier type (a key from the pack, for example a tax number), value |

- Identifier types, address formats and tax rules are **pack data**. Core stores type and value, and validates only what the pack says (rule 8).
- Parties are inactivated, never deleted (rule 7). An inactive supplier cannot get a new PO; existing documents stay readable.
- A supplier **user** (D27) will later link to a party. Not designed here.
- Commands: `SaveParty`, `ChangePartyStatus`. Import by `platform/migration`.

### 5.2 Purchase order

**Header** (`purchase_order`): id, number, revision, company, branch, supplier id, order date (a business date), currency, status, note, and a **source**.

**Line** (`purchase_order_line`): stable line id, line number, item id, variant id (nullable), ordered quantity `{ value, unit }`, expected date (a date), unit price (money, optional), line status, note.

**Source:** `{ systemKey, externalId, externalVersion? }`. `systemKey` is `loomtiq` for documents entered here, `import` for files, and a connector key later. A unique index on tenant, system key and external id makes a re-sent document an update of the same one, not a duplicate. Connectors use the external number as the `commandId` source (ADR-0008 point 5).

**Status** of the header: `draft`, `confirmed`, `cancelled`, `closed`. How far goods have arrived is **not stored on the PO**. It is read from the receipt progress (below): `not_received`, `partly_received`, `fully_received`.

| Status | Editable? | How it changes |
| --- | --- | --- |
| `draft` | Everything, in place (it is not a posted document) | `ConfirmPurchaseOrder` |
| `confirmed` | Nothing in place. A change adds a **revision**: the full new header and lines, the earlier revision kept | `AmendPurchaseOrder`, `CancelPurchaseOrder`, `ClosePurchaseOrder` |
| `cancelled` | Nothing. Allowed only while nothing is received on it | final |
| `closed` | Nothing. Closing leaves a short-received line short; it is the buyer's "no more is coming" | final |

- Each status change is a row in an append-only `purchase_order_event` (who, when, reason). Rule 7 is kept by never changing content of a confirmed document, only its lifecycle.
- A revision keeps each line's stable id. A removed line gets line status `cancelled`. A revision may not set a line's quantity below what is already received, and may not change its item.
- A revision with a changed line raises an event so a portal or connector can ask the supplier to accept it later.
- **Receipt progress** is a projection table, `purchase_order_line_progress` (line id, received quantity in the line's unit, `updated_by_receipt_id`). It is written in the GRN confirm transaction and can be rebuilt from confirmed GRNs, the way inventory rebuilds balances. This keeps rule 7 and a fast control tower.
- **Entering on screen:** a form with the supplier, branch and lines. Apparel's colour-by-size grid is an edition screen that expands into ordinary lines.
- **Import from a file** uses `platform/migration` (upload, map, validate, dry run, commit, reconcile). Rows are grouped by external id into POs, and each PO is committed through `SavePurchaseOrder` with source `import`. A bad row is reported in the dry run and nothing is written.

### 5.3 Expected receipt (advance shipping notice)

**Header** (`expected_receipt`): id, number, supplier id, branch, status (`draft`, `submitted`, `voided`, `received`), expected arrival date, `submittedBy` kind (`buyer` or `supplier`; the portal will set `supplier`), supplier's document reference (their packing-list or delivery-note number), vehicle reference (text), `replaces` (an earlier expected receipt, nullable), source (as for a PO).

**Line:** PO line id, item id, variant id, declared quantity `{ value, unit }`, supplier lot code (nullable), and zero or more **declared units**: type key (from the pack: roll, box, pallet), supplier's label, quantity, attributes `{ code, value, unit?, source: 'supplier' }`.

- It may span several POs of the same supplier and branch, and each line points to one PO line. A line that points to no PO line is refused.
- It is optional. A GRN can be made without one.
- Submitting freezes it. A correction is a **void** plus a new one with `replaces` set (ADR-0011 §7). A voided expected receipt never posts anything. A used one is never deleted.
- It posts nothing to inventory. Declared units seed the receiving screen: the clerk confirms or corrects each, so one scan matches one declared unit.
- Import from a file (a packing-list template) uses the same toolkit as POs.

### 5.4 Goods receipt note

**Header** (`goods_receipt`): id, number, kind (`receipt` or `reversal`), branch, supplier id, status, received-on business date, `startedAt` and `confirmedAt` instants, supplier's delivery-note reference, expected receipt id (nullable), `reversalOf` (nullable), note, and after confirmation the inventory `movementId`s.

**Line** (`goods_receipt_line`): PO line id, item id, variant id, **expected quantity** (what the expected receipt declared, else the PO line's open quantity when the line was added; kept on the line so history is stable), **counted quantity**, **accepted quantity** (what is posted), unit, target location id, lot (`code`, attributes), received units (handling-unit code or null, type key, quantity, attributes `source: 'measured'`), and zero or more discrepancies (§5.5).

**Lifecycle.** `draft` (editable in place, autosaved; each save is an idempotent command) → `confirmed` (never changes again) or `discarded` (a draft thrown away; kept as a record). A confirmed GRN is undone only by a `reversal` GRN (§6).

- **Partial receipts.** One PO line can be received by many GRNs. Each GRN counts only what arrived. The line stays open until the buyer closes it or the PO.
- **No PO, no receipt (v1).** Every accepted line names a PO line. Goods that match no PO line are recorded as a `wrong_item` discrepancy and not posted (§5.5). This can be relaxed by configuration later.
- **Status of new stock.** Purchasing does **not** pass a stock status. It may only ask inventory to hold a line for inspection (`holdForInspection`, set for a `short` or `excess` line whose disposition is `inspect`; [ADR-0025](decisions/0025-purchasing-and-goods-receipt.md), amendment of 20 Dec 2026). Otherwise inventory sets it from the item's tracking policy (inventory §6.1: a status-controlled item lands in `quality_hold`, reason `awaiting_qc` from the pack; others land `available`). This is the [warehouse UI mapping](tasks/warehouse-ui/README.md#32-stock-states-decision-d8-approved-25-nov-the-mapping-below): Received is a receipt into a `receiving` location; QC pending is `quality_hold` with `awaiting_qc`.
- **Target location.** The receiving screen defaults it from branch settings: `purchasing.receiving_location` normally, `purchasing.inspection_location` (a `quality` location, which the `receipt` type allows) when inspection is required.
- **Inspection trigger (interface only).** Purchasing defines a port `InspectionPolicy.requires(item, supplier, branch) → boolean`. The first implementation reads the item's tracking policy. When `core/quality` exists it supplies the real answer, and consumes `purchasing.goods_receipt_confirmed.v1` to open inspection requests. Release from `quality_hold` is inventory's `ChangeStatus`, done by quality, never by purchasing.
- **Gate visit.** A goods receipt has no gate visit column. Its visit is found through its expected receipt: purchasing asks gate, through a port, for the newest visit that names the receipt's expected receipt ([ADR-0025](decisions/0025-purchasing-and-goods-receipt.md), amendment of 7 Dec 2026, D4). A goods receipt without an expected receipt has no visit.
- **Put-away is not a purchasing document.** It is inventory's `PutAway` on stock sitting in a `receiving` location (§6).

### 5.5 Discrepancies and tolerance

A discrepancy belongs to a GRN line: kind, quantity `{ value, unit }`, reason code (from the pack), disposition, note, photo references (`platform/files`).

| Kind | Meaning | Posted to stock? |
| --- | --- | --- |
| `short` | Counted less than expected | The counted quantity is posted |
| `excess` | Counted more than expected | Within tolerance: posted. Beyond: needs approval; if refused, the excess is `return`ed and not posted |
| `damaged` | Counted but not usable | Not posted in v1 (see open question Q1) |
| `wrong_item` | Does not match any PO line | Not posted |

| Disposition | Effect |
| --- | --- |
| `accept` | Posted as received. Needs approval when beyond tolerance |
| `return` | Not posted. Recorded for the supplier and the buyer |
| `claim` | Not posted. Opens a claim, resolved later by `ResolveDiscrepancy` |
| `inspect` | Posted with `quality_hold`, reason `awaiting_qc`: purchasing marks the line `holdForInspection` and an inspection request opens (short and excess only; not offered for damaged or wrong item) |

- **Backorder is not a disposition.** A short line simply stays open on its PO.
- **Tolerance** is a decision table in `platform/rules`, `purchasing.receipt_tolerance`, versioned and date-effective, picked by precedence: supplier and item, supplier, item class, branch, default. It returns `overPercent`, `underPercent` (decimal strings) and `approvalBeyond` (boolean). It is measured against the PO line's open quantity. A pack seeds the defaults.
- **Approval.** A GRN with any discrepancy beyond tolerance cannot be confirmed by the person who counted it. In v1 a user with `purchasing.goods-receipt.approve`, who is not the clerk, confirms it. When `core/approvals` exists, the same rule becomes an approval request ([ADR-0011](decisions/0011-inventory-allocation-and-stock-segregation.md) §6).
- **What the buyer sees:** discrepancies per PO, per supplier and per reason, with open claims and their age. **What the supplier will see (portal, later):** only discrepancies and claims for its own party, and it replies to a claim. Every query takes a supplier filter so the portal can force it from the session. The reply is a note on the discrepancy, added by a command.
- Events carry the discrepancy so a connector can send a claim to the ERP.

### 5.6 Gate entry and gate pass

The warehouse design has a gate entry (a vehicle arrives) and a gate pass register with two-level approval, for inbound and outbound vehicles and returnable goods. Outbound passes have nothing to do with purchasing.

**Decision: a separate `core/gate` module**, built after the first receipt flow ([ADR-0025](decisions/0025-purchasing-and-goods-receipt.md) §4).

- `gate_visit`: id, direction (`in` or `out`), branch, vehicle reference, driver name, seal reference, arrived and left instants, entry weight and exit weight (quantities with units), checklist results, linked documents as a list of `{ type, id }` (an expected receipt, a PO, a delivery order).
- **First version (ADR-0025 amendment, 7 Dec 2026, D1 to D3).** Only the inbound visit: branch, vehicle reference (text), driver name, one to ten expected receipts (table `gate_visit_expected_receipt`), gate-in and gate-out instants (UTC, set by the server), and who recorded it. A visit changes once, at gate-out. An expected receipt can be on only one visit that has not left (`expected_receipt_on_site`). Everything else in the list above, and the gate pass, stays later, except the visit details (ADR-0025 amendment, 19 Dec 2026): the seal, container, invoice and delivery note references, the driver's phone, the gross weights, the four security checks and the photo ids are stored at gate-in as optional `details`, written only at gate-in.
- `gate_pass`: id, number, type key (from the pack), visit id, status, approval levels and limits (from a decision table), returnable flag.
- Neutral fields only. A government transport document is a **pack-defined document type** attached to the visit (type key, number, file), validated by the pack (rule 8).
- Purchasing does not store a gate visit id on a GRN and does not read gate tables; gate does not read purchasing tables. The host wires two small ports: gate asks purchasing for expected receipts by id, and purchasing asks gate for arrivals by expected receipt id. The control tower and the gate entry screen read both modules through their query contracts.
- Until `core/gate` exists, a GRN works without a gate visit, and the receiving screen has a free-text vehicle reference.

## 6. Confirming a goods receipt

`ConfirmGoodsReceipt` runs in **one database transaction**:

1. `platform/write`: contract, permission, branch scope, idempotency receipt on `commandId` (ADR-0008).
2. Re-check each line: PO confirmed, line open, quantities and units valid, tolerance applied, approval rule met. A failed check aborts with a structured error (§7).
3. Call inventory through an **application port**, `ReceiveStockPort.receive(command)`, implemented by inventory's public API and given the same transaction. The command is inventory's `ReceiveStock`: one line per accepted line, with lot, handling units (one stock line per received unit), target location, `sourceDocument { type: 'goods_receipt', id, code }`. The inventory `commandId` is **derived from the GRN's `commandId`** (as connectors derive theirs), so a replay returns the same movement.
4. Store the returned `movementId` on the GRN and write the `purchase_order_line_progress` rows.
5. Write the outbox events (§7) and audit, then commit.

If inventory refuses (period closed, policy violation), the GRN stays `draft` and the clerk sees the structured error. A GRN is never `confirmed` without its stock. This is failure mode 3 in [inventory §2](inventory-design.md#2-why-a-new-model-the-failure-modes-it-avoids), solved by one transaction, not by retries.

**Put-away.** The clerk or forklift driver puts stock away with inventory's `PutAway` command (`receiving` to a `storage` bin). Purchasing adds nothing; the screen reads stock in `receiving` locations from inventory and shows the GRN number from the source document. The "put away" stage on the control tower is read from inventory's ledger filtered by source document.

**Reversal.** `ReverseGoodsReceipt` creates a new GRN of kind `reversal`, with `reversalOf`, a reason, and the same lines negated. It calls inventory's `Reverse` (the `reversal` movement type) on the original movement in the same transaction and subtracts from the PO progress. If the stock has moved on, inventory refuses with `insufficient_stock`; the stock is then returned by a supplier-return movement instead, which is later work. The original GRN is never changed. A reversal needs `purchasing.goods-receipt.cancel`.

## 7. Commands, queries and events

Every command goes through `platform/write` and carries a `commandId` (UUIDv7). The branch comes from the session. Contracts live in `core/contracts` (`purchasing-commands`, `purchasing-read`), like inventory's.

| Command | Inputs (short) | Inventory command |
| --- | --- | --- |
| `SaveParty`, `ChangePartyStatus` | party fields and roles; party id and status | none (master-data) |
| `SavePurchaseOrder` | header, lines, source. Create or change a draft; or upsert by source for imports | none |
| `ConfirmPurchaseOrder` | PO id | none |
| `AmendPurchaseOrder` | PO id, expected revision, new header and lines, reason | none |
| `CancelPurchaseOrder`, `ClosePurchaseOrder` | PO id, reason | none |
| `ImportPurchaseOrders` | an `platform/migration` job id (the toolkit stages and validates) | none |
| `SaveExpectedReceipt` | header, lines, declared units, source | none |
| `SubmitExpectedReceipt`, `VoidExpectedReceipt` | id, reason (void) | none |
| `SaveGoodsReceiptDraft` | header, lines, counts, units, discrepancies. Autosave | none |
| `ConfirmGoodsReceipt` | GRN id | `ReceiveStock` (§6) |
| `DiscardGoodsReceiptDraft` | GRN id, reason | none |
| `ReverseGoodsReceipt` | GRN id, reason | `Reverse` |
| `ResolveDiscrepancy` | discrepancy id, resolution note | none |
| `SaveSupplierWaitingTerms` | supplier id, free minutes (0 to 1440), hourly rate with currency, expected version. Changes the row in place; an ERP connector will use the same command | none |
| `RecordGateIn`, `RecordGateOut` (`core/gate`) | vehicle, driver, expected receipt ids (gate-in); visit id (gate-out). The server sets the instants | none |
| `PutAway` (inventory's own) | stock key, quantity, target location | `PutAway` |

| Query | Serves |
| --- | --- |
| `GET /v1/purchasing/purchase-orders`, `…/{id}` (with revisions and receipt progress) | PO list, PO detail, supplier view later |
| `GET /v1/purchasing/expected-receipts`, `…/{id}` | Control tower, receiving |
| `GET /v1/purchasing/goods-receipts`, `…/{id}` | Receiving, confirm |
| `GET /v1/purchasing/discrepancies` (supplier, reason, state, period) | Discrepancy view, dashboard |
| `GET /v1/purchasing/waiting-status` (expected receipt ids) | Gate and receiving screens: phase (`waiting`, `unloading`, `unloaded`), waiting time so far, terms, chargeable minutes and amount so far, as of a server instant. `GoodsReceiptDetail.waitingCharge` holds the recorded charge, or null |
| `GET /v1/purchasing/inbound-board` | Control tower: expected receipts with their stage (expected, at gate, unloading, in review, confirmed, put away) |
| `GET /v1/purchasing/inbound-summary` (period) | Inbound dashboard: on-time and in-full rate, unloading time, discrepancy percentage, open claims |
| `GET /v1/master-data/parties` | Supplier pick lists |

Lists use cursor paging as in the [inventory read contract](tasks/inventory/README.md#4-the-read-contract-for-inv-01-and-inv-02). Quantities are `{ value, unit }`, never numbers.

**Events** (versioned, from the outbox, at-least-once, written by purchasing in the same transaction):

| Event | When |
| --- | --- |
| `purchasing.purchase_order_confirmed.v1`, `…_amended.v1`, `…_cancelled.v1`, `…_closed.v1` | A PO lifecycle change; a revision carries the changed lines |
| `purchasing.expected_receipt_submitted.v1`, `…_voided.v1` | |
| `purchasing.goods_receipt_confirmed.v1` | Lines with item, variant, lot, handling units, accepted quantity, target location, `movementId`, `inspectionRequired`, supplier, PO line. **`core/quality` consumes this** |
| `purchasing.goods_receipt_reversed.v1` | |
| `purchasing.discrepancy_recorded.v1`, `…_resolved.v1` | For the portal and connectors |

**Errors** (structured, as inventory): `po_not_open`, `po_line_closed`, `unit_not_allowed`, `over_receipt_not_approved` (carries tolerance and open quantity), `approval_required`, `same_person_approval`, `supplier_inactive`, `expected_receipt_voided`, `version_conflict`, `idempotency_conflict`. Inventory's errors (`period_closed`, `policy_violation`) pass through with their codes.

## 8. Permissions

Keys are `<module>.<menu>.<action>`, with the actions `save`, `view`, `edit`, `cancel`, `approve`, `print`, `export` only.

| Key | Allows |
| --- | --- |
| `master-data.party.view`, `.save`, `.edit` | See, create, and edit or inactivate suppliers |
| `purchasing.purchase-order.view`, `.save`, `.edit`, `.cancel`, `.approve`, `.print`, `.export` | `save` creates and imports; `edit` amends; `cancel` cancels and closes; `approve` confirms |
| `purchasing.expected-receipt.view`, `.save`, `.edit`, `.cancel` | `save` creates; `edit` submits; `cancel` voids |
| `purchasing.goods-receipt.view`, `.save`, `.cancel`, `.approve`, `.print`, `.export` | `save` records and confirms within tolerance; `cancel` reverses or discards; `approve` confirms beyond tolerance; `print` prints receiving tags |
| `purchasing.discrepancy.view`, `.edit`, `.export` | `edit` resolves |
| `gate.visit.view`, `.save`, `.edit` | `save` records a gate-in; `edit` records a gate-out (ADR-0025 amendment, 7 Dec 2026) |
| `purchasing.supplier-terms.save` | Changes a supplier's waiting terms |
| `gate.pass.view`, `.save`, `.approve`, `.print` | Later, with the gate pass |

`waiting-status` needs `purchasing.expected-receipt.view`; `waitingCharge` on a goods receipt needs `purchasing.goods-receipt.view`.

The person who counted a GRN cannot approve it (separation of duties, checked on the server). Putting stock away uses inventory's keys.

## 9. Screens

All screens use `@loomtiq/ui` only (rule 9) and the shared parts in `platform/ui`. Sample data is neutral ("Example Textiles"). Each screen task states its field list in its issue.

| Screen | Reads | Writes |
| --- | --- | --- |
| Purchase order list, detail and entry (new; the approved screen design shows it only on the supplier side) | `purchase-orders`, `parties` | `SavePurchaseOrder`, `ConfirmPurchaseOrder`, `AmendPurchaseOrder`, `CancelPurchaseOrder`, `ImportPurchaseOrders` |
| Inbound control tower (GRN-01) | `inbound-board`, `inbound-summary` | Row actions open the other screens. "Upload packing list" runs the expected-receipt import; "New ASN" is `SaveExpectedReceipt` |
| Gate entry (GRN-02) | gate visits (`core/gate`), `expected-receipts` | Gate commands, later. Until then the receiving screen takes a vehicle reference |
| Receiving (GRN-03) | `expected-receipts/{id}`, `purchase-orders/{id}` with open quantity and tolerance | `SaveGoodsReceiptDraft` (autosave), tag printing |
| Discrepancy and confirm (GRN-04) | `goods-receipts/{id}` with discrepancies and tolerance result | `SaveGoodsReceiptDraft`, `ConfirmGoodsReceipt`, `DiscardGoodsReceiptDraft` |
| Put-away (GRN-05) | inventory `/stock` filtered to `receiving` locations | inventory `PutAway`. Bin suggestions are an inventory feature, not part of the first version |
| Inbound dashboard (GRN-MIS) | `inbound-summary`, `discrepancies` | none |
| Handheld receive and put-away (M-01, M-02) | as above | the same commands, queued offline with `commandId` and device sequence |

What the approved screen design shows that the first version does not serve: dock slots and dock assignment, weighbridge weights, vehicle tracking and ETA, sampling picks (belong to quality), supplier-side screens (D27), and the connector status chips. Each is a later task with its own contract.

## 10. Physical schema (schema `purchasing`)

Every table has `tenant_id`, forced row-level security and the standard columns, and passes the two-tenant suite (rule 1). Masters are inactivated, never deleted. Posted documents are never updated (rule 7); the lifecycle and projection tables above are the only mutable rows, and they are stated.

| Table | Notes |
| --- | --- |
| `purchase_order`, `purchase_order_line`, `purchase_order_event` | Revisions are rows; unique source index; events append-only |
| `purchase_order_line_progress` | Projection of confirmed GRNs; rebuildable |
| `expected_receipt`, `expected_receipt_line`, `expected_receipt_unit` | Unit attributes are typed rows, not JSON (inventory §6.5) |
| `goods_receipt`, `goods_receipt_line`, `goods_receipt_unit`, `goods_receipt_discrepancy` | No update after `confirmed` |
| `supplier_waiting_terms` | One row per supplier and branch: free minutes, hourly rate with currency, version. Changed in place by one command, with the audit trail |
| `goods_receipt_waiting_charge` | Append-only. One row per gate visit, recorded at the first confirm in the same transaction; copies the terms and instants it used |

In `master_data`: `party`, `party_role`, `party_identifier`. In schema `gate` (`core/gate`, its own migration chain): `gate_visit` and `gate_visit_expected_receipt`. Cross-module references (supplier, item, location, gate visit) are ids checked through the owner's public API, with no cross-schema foreign key. Quantities are `NUMERIC(20,6)` with a unit id; money is an amount with a currency code.

## 11. Correctness and tests

| ID | Invariant |
| --- | --- |
| P1 | A confirmed GRN has its inventory `movementId`; a draft has none. |
| P2 | For every PO line, progress equals the sum of confirmed GRN lines minus reversal lines. |
| P3 | A confirmed GRN, PO revision or expected receipt is never updated. |
| P4 | Replaying `ConfirmGoodsReceipt` with the same `commandId` posts once. |
| P5 | Received beyond tolerance is never confirmed without approval from a second person. |
| P6 | Tenant A can never read or change tenant B's documents. |

- Unit and property tests (fast-check) for tolerance and progress arithmetic on decimal strings.
- Integration tests on PostgreSQL, including RLS, the two-tenant suite, and a confirm that rolls back when the inventory port fails.
- A contract test that purchasing's `ReceiveStockPort` matches inventory's `receiveCommandSchema`.
- A golden dataset in the apparel acceptance suite: a PO, an expected receipt with rolls, a partial GRN with a short line, a reversal.

## 12. Delivery milestones

Two lanes, as for inventory: **contract first**, then **screens against an in-memory API**, and in parallel **schema, commands, read API**.

| Milestone | Scope | Lane | Needs | Size |
| --- | --- | --- | --- | --- |
| **P0 Contracts** | `purchasing-read` and `purchasing-commands` in `core/contracts`; party read contract; the `purchasing` module skeleton from the generator | both | INV-T01 | M |
| **P1 Screens on memory** | PO list, detail, entry; control tower; receiving; discrepancy and confirm; inbound dashboard; each against `memory-purchasing-api` with neutral sample data. The memory API applies the tolerance and progress rules so the screens behave like the real thing | screen | P0 | L, split by screen |
| **P2 Suppliers** | `party` tables, `SaveParty`, read API, supplier pick list | backend | master-data schema task | M |
| **P3 Purchase orders** | `purchasing` schema for PO and events; save, confirm, amend, cancel, close; read API; numbering | backend | P2 | L, may split |
| **P4 Expected receipts and PO import** | expected receipt tables and commands; file import for POs and packing lists with `platform/migration` | backend | P3 | M |
| **P5 Goods receipt** | GRN tables; draft, discrepancy, tolerance decision table; `ConfirmGoodsReceipt` through `ReceiveStockPort` (a fake until inventory posting exists); progress projection; reversal | backend | P3, INV-T03 | L, may split |
| **P6 Real receipt** | Swap the fake port for inventory's `ReceiveStock` (INV-T14); the transaction test; the events | backend | P5, INV-T14 | S |
| **P7 Put-away and inbound stages** | Put-away screen on inventory stock; the ledger filter by source document; the stage column on the control tower | both | P6, INV-T17 | M |
| **P8 Gate** | `core/gate` design, gate visit, gate pass with approval levels. **Partly pulled forward** (ADR-0025 amendment, 7 Dec 2026): the inbound visit and the waiting charge (GATE-T00 to GATE-T04, PUR-T30 to PUR-T37). The gate pass and its approval levels stay here | both | P6, `core/approvals` design | L, its own plan |
| **P9 Supplier portal** | Supplier users and their sign-in, the database's supplier scope, the portal reads, and the packing-list and gate-pass screens ([ADR-0031](decisions/0031-supplier-portal.md)) | both | P4, the gate pass | L, its own plan |
| **Later** | `core/quality` consumes the GRN event; ERP connectors fill the same commands (D26, ADR-0012); supplier return documents; bin suggestions; dock booking; landed cost and invoice match | | | |

Shared hand-edited files (`app.module.ts`, `permissions.ts`, the web route registry) are touched only by single tasks that run alone, as for inventory.

## 13. Open questions for the owner

| # | Question | Recommendation |
| --- | --- | --- |
| Q1 | Rejected or damaged goods still sit on the dock until collected. Should the ledger show them (as `blocked` or `damaged` stock) or not at all? | Not at all in v1: they are not ours until accepted. Add a posting later if finance wants it. |
| Q2 | May a receipt be made with no PO (blind receipt)? | No in v1. Make it a setting later. |
| Q3 | Do POs carry prices in the first version? Inventory valuation (M4) needs a unit cost at receipt. | Yes, optional unit price with currency. No taxes or discounts. |
| Q4 | Does a PO need approval before it is confirmed? | One permission (`purchase-order.approve`) in v1. Levels and limits wait for `core/approvals`. |
| Q5 | Is `core/gate` the right home for gate entry and the gate pass register, built after the first receipt flow? | Yes (§5.6). The alternative is to put gate visits in purchasing now and split later. |

## 14. Risks

| Risk | Mitigation |
| --- | --- |
| `ConfirmGoodsReceipt` and `ReceiveStock` must share one transaction, and INV-T03 may not let a caller pass its own | Settle in the first P5 task. If it cannot, the fallback is one command in inventory that takes the GRN as its source document and a purchasing write in the same unit of work, decided by the CTO office |
| The `receive` contract has no status, no reason and no PO line reference | Inventory sets status from policy; the PO line id travels in the GRN, and the source document id links the two. If a line reference is needed on the movement, it is a contract change for the inventory planner |
| `core/approvals` does not exist yet | v1 uses a permission and a second-person rule, stated in §5.5 |
| Receipt volume at shift start | A 500-line GRN is inside inventory's §4.2 target; purchasing adds one batch write and no per-line queries (R23) |
