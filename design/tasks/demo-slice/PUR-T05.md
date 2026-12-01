# PUR-T05: Purchasing reads and HTTP: inbound board, order, expected receipt, goods receipt

| Field | Value |
| --- | --- |
| Module | `core/purchasing` only (`application/` reads and the `api/` layer) |
| Goal | The control tower and the receiving screen read real documents, and the goods receipt commands are served over HTTP with the active branch |
| Contract | Merged: `inboundBoardQuerySchema`, `inboundBoardPageSchema`, `purchaseOrderDetailSchema`, `expectedReceiptDetailSchema`, `goodsReceiptDetailSchema`, `purchasingReadPaths`, and `purchasingCommandPaths` (DEMO-C1) |
| Generator | None. No table change |
| Copy this | `core/inventory/api/*` and `core/finance-core/api/*` (INV-T17: module, deps, tokens, request, filter, controller); `core/inventory/application/read-stock.ts` (INV-T16: branch-scoped reads, cursors, one query per kind) |
| Depends on | PUR-T04 merged |
| Size | Large: about 520 lines of source. **Stop rule: if it passes 580, stop and tell the planner.** The split point is the controller and module (they move to PUR-T05b) |

**Design decisions**
1. **`PurchasingModule.register({ databaseUrl, catalogue, resolver, ports, db?, pool? })`** like INV-T17. `ports` is the whole `PurchasingPorts` of PUR-T03.
2. **Reads** (`application/read-*.ts`), each parsed with its contract schema:
   - **Inbound board:** rows come from **expected receipts** (status `submitted` or `received`), each with its newest goods receipt, if any. Stage: no GRN is `expected`; a draft GRN is `unloading`; a confirmed one is `confirmed` (`in_review` is unused in the slice). Filters: supplier, stage, arrival dates. Paging by expected receipt id (cursor = base64 of the id). Goods receipts with no expected receipt are not listed (Q7). `declaredUnitCount` is 0. Supplier `namedRef` from `lookupSuppliers`.
   - **Purchase order detail:** header, lines with `receivedQuantity` (the sum of `accepted_value` over **confirmed** GRN lines for that PO line, exact decimals) and `openQuantity` (ordered minus received, never below zero), item and supplier names from the ports, `events` empty, `source` from the source columns.
   - **Expected receipt detail:** header, lines (PO number from the PO), `units` empty, `replaces` null.
   - **Goods receipt detail:** header, lines with `toleranceCheck` from `checkTolerance(open_value, counted)` (stored `open_value`, so history is stable), `needsApproval`, discrepancies, `acceptedQuantity`, location `{id, code}` from `lookupLocations`, `createdBy` and `lastSavedBy` as `{ id, name }` from the snapshots.
3. **Routes** (controller `purchasing`):
   - `GET inbound-board` (`purchasing.expected-receipt.view`), `GET purchase-orders/:id` (`purchasing.purchase-order.view`), `GET expected-receipts/:id` (`purchasing.expected-receipt.view`), `GET goods-receipts/:id` (`purchasing.goods-receipt.view`);
   - `POST goods-receipts` (save draft, `…goods-receipt.save`), `POST goods-receipts/:id/confirm` (`…save`; the command checks approval itself with `granted`), `POST goods-receipts/:id/discard` (`…cancel`).
   - The id in the URL is checked against the body's `goodsReceiptId`; a mismatch is `WRITE-001`.
   - The branch is `activeBranchId`; the company is `ports.companyOfBranch`. `granted` is the principal's permissions.
4. **Permissions** added to `domain/permissions.ts`: `purchaseOrderView`, `expectedReceiptView` (group `transaction`, same screens as their save keys) and `goodsReceiptView` (group `transaction`).
5. Delete the generated status stub in `api/purchasing.controller.ts`. Copy `request.ts`, `deps.ts`, `tokens.ts` and the error filter from INV-T17 (if jscpd flags them, stop and tell the planner).

**Files:** Create `application/read-board.ts`, `application/read-purchase-order.ts`, `application/read-expected-receipt.ts`, `application/read-goods-receipt.ts`, `infra/read-queries.ts`, `api/deps.ts`, `api/tokens.ts`, `api/request.ts`, `api/write-error.filter.ts`, `tests/route-permissions.spec.ts`, `tests/integration/purchasing-reads.integration.spec.ts`, `tests/integration/purchasing-api.integration.spec.ts`. Change `api/purchasing.controller.ts`, `api/purchasing.module.ts`, `api/index.ts`, `domain/permissions.ts`, `tests/permissions.spec.ts`, `index.ts`, `README.md` (routes table), `AGENTS.md`.

**Acceptance criteria and tests** (`PUR-T05 TC<n>`)
- **AC1** *Given* submitted expected receipts, *when* the board is read, *then* each row has its stage.
  - **TC1** (integration) A submitted expected receipt with no GRN is `expected`; with a draft GRN `unloading`; with a confirmed one `confirmed`; filters by supplier, stage and arrival date work; paging with page size 1 walks all rows once.
  - **TC2** (integration) Rows pass `inboundBoardPageSchema`; supplier names come from the port; a row of another branch is not visible.
- **AC2** *Given* confirmed goods receipts, *when* a PO is read, *then* progress is exact.
  - **TC3** (integration) Ordered 10, two confirmed GRNs accepting `0.1` and `9.9`: received `10`, open `0`; a draft GRN adds nothing.
- **AC3** *Given* a goods receipt, *when* it is read, *then* tolerance and approval are shown.
  - **TC4** (integration) A line 10 percent over its stored open quantity shows `over` and `needsApproval`; a confirmed GRN's tolerance does not change when the PO progress later changes.
  - **TC5** (integration) Expected receipt detail and goods receipt detail pass their schemas; an unknown id is 404.
- **AC4** *Given* the HTTP routes, *when* they are called, *then* permissions and the branch apply.
  - **TC6** (unit) Every route has `@RequirePermission`, and each key is in `permissions`.
  - **TC7** (integration) Through the controller class with a fake principal: save draft then confirm (fake ports) works; a body id that differs from the URL's id is `WRITE-001`; no active branch is `AUTH-006`.
- **AC5** Checks.
  - **TC8** (manual) The same commands as PUR-T02 TC11 for `core-purchasing`, plus the clean build.

**Do (in order):** 1. Confirm PUR-T04 is merged. 2. Failing TC6, then TC1 to TC5, TC7. 3. Queries, reads, controller, module. 4. TC8, README, AGENTS.

**Out of scope:** PO list and amend, goods receipts with no expected receipt on the board, the gate, an HTTP client (PUR-T06), registering the module (HOST-1).
