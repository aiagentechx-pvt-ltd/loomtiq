# purchasing

Work only in this module. Domain code does not import Nest, Drizzle, or another module's internals. The public surface is `index.ts`. Postgres schema `purchasing` is configured in `infra/`. Add tables with a reviewed migration. Only `infra/` writes this module's tables. Ids of other modules (supplier, item, location, movement) are checked ids, not foreign keys. Tolerance and accepted-quantity rules are pure functions in `domain/`.

Commands are factories exported from `index.ts` (`savePurchaseOrderCommand` and so on). Each closes over the request's branch and company and a ports object; the host wires the ports. This module imports no peer module. Numbers are issued at confirm and submit with `@loomtiq/numbering`; the seed creates the series.

Confirming a goods receipt calls the inventory and quality ports with `executeNested` and ids from `deriveCommandId`, so a failure in either undoes the number, the posting and every row. Each nested call carries `companyId` (from the confirm factory) so the host's quality adapter can number the request without auth or a second lookup. Map a receive result back to receipt lines by the index of the lines sent, not by item; `receiveLinesOf` (`application/received-unit-posting.ts`, pure) gives the lines and a parallel list of the receipt line and unit each came from. `heldLinesOf` (`application/held-lines.ts`, pure) groups the held results by receipt line, so a held line of units opens one inspection request with a stock key for each held unit.

`importPurchaseOrderCommand` saves and confirms one order from another system with `executeNested`; its command id is `purchaseOrderSourceCommandId(source)` and the unique index on the source decides a race, so a second import is refused with `purchase_order_already_arrived`, never a second order. Receipts expire after 90 days (ADR-0008), so the source lookup is what keeps an old import from repeating.

Routes are in `api/purchasing.controller.ts`; the gate pass, package weight and received-package routes are in `api/receiving-depth.controller.ts`, and every controller binds `WriteErrorFilter` itself. Reads (`application/read-*.ts`) run in the caller's scope, so a branch user sees only that branch. A command runs at the principal's active branch and refuses with AUTH-006 when none is chosen. The host registers the module with `PurchasingModule.register` and the ports.

`commitPackingList` re-runs the preview, then calls `saveExpectedReceiptCommand` and `submitExpectedReceiptCommand` as separate `executeCommand` calls (two transactions) with ids from `deriveCommandId`. Replace and one-live-document rules are PUR-T10d2.

`commitPurchaseOrderImport` re-runs the preview; any refused row refuses the file with `order_rows_refused`. Otherwise it runs `importPurchaseOrderCommand` once per order with `purchaseOrderSourceCommandId`, so a repeat is replayed and a race on one order refuses only that order while the others arrive.

Received units and pallets are written only by the per-scan commands (`recordReceivedUnitCommand` and the pallet close), each in its own tables under the receipt row lock. They never change the receipt's version, so the clerk's draft save stays valid; the draft save keeps refusing units. The draft save takes the same lock first and refuses a changed expected receipt once a pallet exists, because a pallet always holds a unit.

A new table needs a party-scope kind in `infra/party-scope.ts` (`own`, `follows` or `closed`) and its policies from `partyScopeSql`; `tests/policies.spec.ts` fails until it has both. The policies go in a new `NNNN_<name>_party_scope.sql` custom migration, with the table's scope appended at the end of `partyScopes`: the spec reads every `*_party_scope.sql` in order and compares them with `partyScopes` in order, so never append to a merged migration.

Supplier portal routes (`api/supplier-portal.controller.ts`) never read a supplier from the query or the body: `portalSupplier(request)` takes it from the signed-in user and refuses a user with none with 403 `not_a_supplier_user`. `supplierPortalRouteKeys` and `supplierRoleKeys` are the lists the host passes to access.

The inbound board's At gate and Awaiting put-away tiles read their counts through optional `TileSource` props (`vehiclesOnSite`, `awaitingPutAway`), each a `TileCountSource` or `NO_ACCESS` when the user may not read the figure, never by importing the gate or inventory module; the host wires them. The Posting issues tile is a slot until a connected system exists.
