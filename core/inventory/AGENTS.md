# inventory

Work only in this module. Domain code does not import Nest, Drizzle, or another module's internals. The public surface is `index.ts`. Postgres schema `inventory` is configured in `infra/`. Add tables with a reviewed migration.

`item_copy` and `item_variant_copy` are written only by `applyItemChange` (and the later backfill), never by hand. The master item tables live in `core/master-data`; do not import `@loomtiq/master-data` here.

Only the posting path creates stock keys. A posting creates its stock keys with one `internStockKeysInOrder` call, after every line is checked; never one line at a time. Lot, serial, handling-unit, segment and party ids on a key are checked ids until their tables and foreign keys arrive. An inbound variant must belong to the line's item (`assertInboundVariantsBelong`); otherwise the write would hit `stock_key_variant_fk`.

Only the posting writes balances; do not add a balance write helper outside the reviewed posting path.

Shared move helpers live in `application/move-stock.ts`. Status change, placement (`postPlacement` / `place-stock.ts`) and sink posting (`postSinkMovement` / `sink-stock.ts`) use them for keys and the ledger; do not copy ledger writes into a new posting file. Inbound creates (`create-stock.ts`) are shared by receipt and opening balance; both leave the virtual side's balance untouched. Opening balance (`postOpening` / `opening-balance.ts`) creates keys like a receipt, from the virtual `opening` location. A production report (`postProduction` / `production-report.ts`) posts consumption (sink shape) and output (inbound shape) in one movement; genealogy of which inputs made which outputs arrives in M2. A reversal (`postReversal` / `reverse-movement.ts`) mirrors a posted movement's lines and nets balances to zero; at most one reversal per original (unique index). It labels each prepared base quantity with the item's base unit (via `ports.unitCodes`), not the entered unit. The ledger returns `reversalOf` and keeps a source document that has a type even when its id is null.

Only the posting writes movements and movement lines. Those tables are append-only: the application role may insert, never update or delete.

Ports are wired by the host (`InventoryPorts` for writes, `InventoryReadPorts` for reads); inventory imports no peer module. Only the posting path (`infra/posting.sql-escape.ts` and the commands that call it) writes balances and movements. Reads live in `application/read-*.ts` and `infra/*-queries.ts`; they run in the caller's scope and never open pack files (the host resolves labels).

Routes are in `api/inventory.controller.ts` (locations, tracking policy, reads) and `api/movement.controller.ts` (every M1 movement under `/movements/…`). The host registers with `InventoryModule.register` and the combined ports. Commands run at the principal's active branch; a missing branch is AUTH-006. Screens post through `httpInventoryCommandApi` from `@loomtiq/inventory/ui`; `WriteErrorFilter` maps by refusal code (`insufficient_stock`, `route_not_allowed`, `reversal_not_allowed`) to HTTP 422.

Attribute codes and handling-unit types come only from the pack topics `attribute-definitions` and `handling-unit-types`; never write one in code or tests of this module except as a neutral sample (`attr_a`, `type_box`). `checkTrackingPack` is the cross-topic check, and the host runs it. The host hands the checked result to inventory through `InventoryPorts.trackingDefinitions()`; inventory never opens a pack file.

Only `infra/material-request-repository.ts` writes `material_request` and `material_request_line`. A request is raised and cancelled by `raiseMaterialRequestCommand` and `cancelMaterialRequestCommand`; a request number comes from `allocate` for document type `material_request`, with the company from the `InventoryPorts.companyOfBranch` port.

An allocation is planned by `application/allocation-plan.ts` (`planAllocation`), which only reads: one candidate query for every item asked (`infra/allocation-queries.ts`), then `allocateStock` line by line in needed-by, request number and line order, sharing what earlier lines took. The hold command reuses it; never plan a second way. The policy comes from the optional `InventoryPorts.allocationPolicy`; without it the plan refuses with `no_allocation_policy` and never assumes an order.

The allocate command (`application/allocate-stock.ts`) is the only place that raises `reserved_base`: it calls `reserveBalance` in `infra/posting.sql-escape.ts` (the third raw statement, CTO office reviewed), for every taken key in stock key id order across the whole command, then inserts reservations through `infra/reservation-repository.ts`. A statement that returns nothing refuses the whole command with `insufficient_stock`.

Holds are let go only by `application/release-reservations.ts` (`releaseOpenReservations`, used by the release command and by `cancelMaterialRequestCommand`): it sets `released_base` with a version check, then calls `unreserveBalance` in `infra/posting.sql-escape.ts` (the fourth raw statement, CTO office reviewed) in stock key id order. A statement that returns nothing is a ledger and reservation mismatch and throws an error naming the key and the quantity.

An issue against a request (`application/issue-against-request.ts`) raises no balance statement of its own: it records `consumed_base` through `infra/reservation-repository.ts` with a version check, calls `unreserveBalance` in stock key id order, then runs `issueToProductionCommand` nested with a derived command id so the whole tested issue path posts the movement. The movement names the request as its source document, so it cannot be reversed; leftovers return with `return_production`.
