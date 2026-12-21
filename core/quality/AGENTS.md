# quality

Work only in this module. Domain code does not import Nest, Drizzle, or another module's internals. The public surface is `index.ts`. Postgres schema `quality` is configured in `infra/`. Add tables with a reviewed migration.

Quality imports no peer module (`@loomtiq/purchasing`, `@loomtiq/inventory`, `@loomtiq/master-data`). Items, suppliers and stock-status changes arrive through `QualityPorts`, wired by the host. A request number is allocated after validation, never before.

Moving a lot to an inspection place and reading where lots sit need two optional ports: `transferStock` (inventory's transfer as a nested call; the move throws without it) and `lookupStockPlaces` (a stock key to its place; the worklist leaves `place` out without it). Both are wired by the host.

The create command needs `lookupStockPlaces` for a request made from handling units (`stockKeys`) and throws naming the port without it. Its `inspection_request_stock_key` table is append-only (listed in `infra/migration.json`); only `infra/request-stock-key-repository.ts` writes it.
