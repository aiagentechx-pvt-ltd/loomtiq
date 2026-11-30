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
- The `ReceiveStock` contract has no status or PO-line field today. Status comes from policy; the PO line stays on the GRN. If a movement-level PO line reference is wanted, that is an inventory contract change.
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
