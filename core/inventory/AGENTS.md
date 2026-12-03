# inventory

Work only in this module. Domain code does not import Nest, Drizzle, or another module's internals. The public surface is `index.ts`. Postgres schema `inventory` is configured in `infra/`. Add tables with a reviewed migration.

`item_copy` and `item_variant_copy` are written only by `applyItemChange` (and the later backfill), never by hand. The master item tables live in `core/master-data`; do not import `@loomtiq/master-data` here.


Only the posting writes balances; do not add a balance write helper outside the reviewed posting path.


Only the posting writes movements and movement lines. Those tables are append-only: the application role may insert, never update or delete.

Ports are wired by the host (`InventoryPorts` for writes, `InventoryReadPorts` for reads); inventory imports no peer module. Only the posting path (`infra/posting.sql-escape.ts` and the commands that call it) writes balances and movements. Reads live in `application/read-*.ts` and `infra/*-queries.ts`; they run in the caller's scope and never open pack files (the host resolves labels).

Routes are in `api/inventory.controller.ts` (locations, tracking policy, reads) and `api/movement.controller.ts` (every M1 movement under `/movements/…`). The host registers with `InventoryModule.register` and the combined ports. Commands run at the principal's active branch; a missing branch is AUTH-006. Screens post through `httpInventoryCommandApi` from `@loomtiq/inventory/ui`; `WriteErrorFilter` maps by refusal code (`insufficient_stock`, `route_not_allowed`, `reversal_not_allowed`) to HTTP 422.
