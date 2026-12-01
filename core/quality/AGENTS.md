# quality

Work only in this module. Domain code does not import Nest, Drizzle, or another module's internals. The public surface is `index.ts`. Postgres schema `quality` is configured in `infra/`. Add tables with a reviewed migration.

Quality imports no peer module (`@loomtiq/purchasing`, `@loomtiq/inventory`, `@loomtiq/master-data`). Items, suppliers and stock-status changes arrive through `QualityPorts`, wired by the host. A request number is allocated after validation, never before.
