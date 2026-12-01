# purchasing

Work only in this module. Domain code does not import Nest, Drizzle, or another module's internals. The public surface is `index.ts`. Postgres schema `purchasing` is configured in `infra/`. Add tables with a reviewed migration. Only `infra/` writes this module's tables. Ids of other modules (supplier, item, location, movement) are checked ids, not foreign keys. Tolerance and accepted-quantity rules are pure functions in `domain/`.

Commands are factories exported from `index.ts` (`savePurchaseOrderCommand` and so on). Each closes over the request's branch and company and a ports object; the host wires the ports. This module imports no peer module. Numbers are issued at confirm and submit with `@loomtiq/numbering`; the seed creates the series.


Routes are in `api/purchasing.controller.ts`. Reads (`application/read-*.ts`) run in the caller's scope, so a branch user sees only that branch. A command runs at the principal's active branch and refuses with AUTH-006 when none is chosen. The host registers the module with `PurchasingModule.register` and the ports.
