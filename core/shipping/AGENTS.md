# shipping

Work only in this module. Domain code does not import Nest, Drizzle, or another module's internals. The public surface is `index.ts`. Postgres schema `shipping` is configured in `infra/`. Add tables with a reviewed migration.

Shipping imports no peer module (`@loomtiq/inventory` and the rest); the host wires the ports in `application/ports.ts`. Ids of other modules (stock key, item, place, handling unit, movement) are checked ids, not foreign keys. `dispatch_line` is insert-only: it is listed in `infra/migration.json`, so the app role cannot update or delete it. A gate-out of whole units and loose stock posts twice, so it calls the port `lockStockToShip` with all of its stock before the first posting. A dispatch changes once: at gate-out, or when it is cancelled while `ready`. `ShippingRefusal` is exported so the host can rethrow a nested refusal.
