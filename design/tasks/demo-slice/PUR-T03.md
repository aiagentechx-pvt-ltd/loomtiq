# PUR-T03: Purchase order and expected receipt commands (create, confirm, submit) with numbers

| Field | Value |
| --- | --- |
| Module | `core/purchasing` only |
| Goal | A purchase order is created and confirmed, and an expected receipt against it is created and submitted, through commands with receipts, so the demo seed (and later screens) can put real documents in. Numbers are issued gaplessly at confirm and submit |
| Contract | Merged: `savePurchaseOrderSchema`, `confirmPurchaseOrderSchema`, `purchaseOrderResultSchema`, `saveExpectedReceiptSchema`, `submitExpectedReceiptSchema`, `expectedReceiptResultSchema`, `purchasingCommandErrors`. ADR-0025 owner's answers; PUR-T00 planner's answers Q3 and Q3b |
| Generator | None. No table change |
| Copy this | `core/inventory/application/receive-stock.ts` (INV-T14: a command factory with a port) and `core/master-data/application/item.ts` (`invalid`, audited rows); `platform/numbering/README.md` for `allocate`; `platform/write/tests/integration/command-receipt.integration.spec.ts` for running a command in a test |
| Depends on | PUR-T02 merged |
| Size | Medium to large: about 480 lines of source. **Stop rule: if it passes 560, stop and tell the planner** |

**Design decisions**
1. **Factories** `savePurchaseOrderCommand`, `confirmPurchaseOrderCommand`, `saveExpectedReceiptCommand`, `submitExpectedReceiptCommand`, each taking `PurchasingCommandOptions { branchId, companyId, ports, granted }` (the rules block): `executeCommand` definitions in module `purchasing` with receipts. `companyId` is for number allocation only.
2. **Ports (`application/ports.ts`)**, used here and in PUR-T04/T05:
   - `lookupItems(tx, ids)`, `lookupSuppliers(tx, ids)`, `lookupLocations(tx, ids)` return maps of id to `{ id, code, name, active }` (locations: `{ id, code }`);
   - `receiveStock(call)` and `createInspectionRequest(call)` are cross-module call ports with the `{ executeNested, branchId, command }` shape (used in T04);
   - `companyOfBranch(request context, branchId)` is used by the controller (T05).
3. **`savePurchaseOrder`: create only** (a null `purchaseOrderId`). A non-null id is refused with `notSupportedYet` (draft change is outside the slice, Q7). Checks: the supplier exists and is active (else `supplierInactive`); every item exists and is active; `variantId` must be null; the order currency rule is in the contract. The status is `draft`; the number is null. Stores `source_system_key` `loomtiq` when `source` is null.
4. **`confirmPurchaseOrder`:** permission `purchasing.purchase-order.approve`; version guard (a mismatch is `WRITE-003`); draft only, else `purchaseOrderNotOpen`. Allocates the number with `allocate(tx, { companyId, documentType: 'purchase_order' })` after validation (late, to keep the row lock short), sets `confirmed`, bumps the version. Result `{ commandId, purchaseOrderId, revision, status }`.
5. **`saveExpectedReceipt`: create only.** The supplier is active; each line names a line of a confirmed PO of **the same supplier** with an open status (else `purchaseOrderNotOpen` or `purchaseOrderLineClosed`); the line unit must equal the PO line's unit (else `unitNotAllowed`); `units` must be empty (`notSupportedYet`). Status `draft`.
6. **`submitExpectedReceipt`:** permission `purchasing.expected-receipt.edit`; draft to `submitted`, `submitted_by` `buyer`, allocates `expected_receipt` number; version guard.
7. **Numbers.** No series is created here. The seed creates the four series (`purchase_order`, `expected_receipt`, `goods_receipt`, `inspection_request`) with `saveSeries` and templates with no `{branch}` token (for example `PO-{seq:5}`). A missing series is the numbering package's `series_not_found`, shown as is.
8. **Permissions** (`domain/permissions.ts`): `purchaseOrderSave`, `purchaseOrderApprove`, `expectedReceiptSave`, `expectedReceiptEdit` (group `transaction`). Add to `permissions`; export. T04 and T05 add theirs.
9. **Repositories** (`infra/purchase-order-repository.ts`, `infra/expected-receipt-repository.ts`): `insertPurchaseOrder`, `insertPurchaseOrderLines`, `findPurchaseOrder`, `findPurchaseOrderLines`, `confirmPurchaseOrderRow`, and the expected-receipt equivalents. Version-guarded updates, no deletes (rule 7).
10. **Audit.** One audited row per document (`entity` `purchase_order` or `expected_receipt`).

**Files:** Create `application/ports.ts`, `application/purchase-order.ts`, `application/expected-receipt.ts`, `application/options.ts`, `domain/permissions.ts`, `infra/purchase-order-repository.ts`, `infra/expected-receipt-repository.ts`, `tests/permissions.spec.ts`, `tests/integration/purchase-order.integration.spec.ts`, `tests/integration/expected-receipt.integration.spec.ts`. Change `index.ts`, `README.md`, `AGENTS.md`. Don't touch the schema or migrations.

**Acceptance criteria and tests** (`PUR-T03 TC<n>`; the tests create the number series with `saveSeries`)
- **AC1** *Given* a valid order, *when* it is saved and confirmed, *then* it is stored and numbered.
  - **TC1** (integration) A two-line order from an active supplier is stored as `draft` with a null number, exact quantities and unit codes, status `open` lines. Confirming it sets `confirmed`, number `PO-00001`, version 2. A second order gets `PO-00002`; a rolled-back confirm leaves no gap.
  - **TC2** (integration) Replaying either command with the same id and body returns the same result and stores once; a changed body is `idempotency_conflict`.
- **AC2** *Given* bad orders, *when* they are saved, *then* nothing is stored.
  - **TC3** (integration) An inactive or unknown supplier (`supplier_inactive`), an unknown or inactive item, a non-null variant (`not_supported_yet`) and a non-null `purchaseOrderId` are each refused with their field and value.
  - **TC4** (integration) Confirming with a stale version is `WRITE-003`; confirming twice is `purchase_order_not_open`; a caller without `purchasing.purchase-order.approve` gets `AUTH-005`.
- **AC3** *Given* a confirmed order, *when* an expected receipt is saved and submitted, *then* it is stored against its lines.
  - **TC5** (integration) Saving an expected receipt for two PO lines stores `draft`, a null number, exact quantities; submitting sets `submitted`, `submitted_by` `buyer`, number `ER-00001`.
  - **TC6** (integration) Each is refused with its error constant: a line of a draft PO; a closed line (insert the closed status with the query builder); a PO of another supplier; a line unit that differs from the PO line's; declared units present.
- **AC4** *Given* the ports, *when* a command runs, *then* it uses only the injected ones.
  - **TC7** (unit) A grep-style test (`tests/module-boundary.spec.ts`, copy `core/inventory/tests/module-boundary.spec.ts`) finds no import of another module in this module's source.
- **AC5** *Given* the permissions, *when* they are listed, *then* they follow the design.
  - **TC8** (unit) Each key is `purchasing.<menu>.<action>` with an allowed action, registered once.
- **AC6** Checks.
  - **TC9** (manual) The same commands as PUR-T02 TC11 for `core-purchasing`, plus the clean build.

**Do (in order):** 1. Confirm PUR-T02 is merged. 2. Failing TC7, TC8, then TC1 to TC6. 3. Ports, repositories, commands. 4. TC9, README, AGENTS.

**Out of scope:** Changing a draft PO or expected receipt, amend, cancel, close, void, import, declared units, GRN commands (PUR-T04), reads and HTTP (PUR-T05), the seed (HOST-2).
