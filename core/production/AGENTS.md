# production

Work only in this module. Domain code does not import Nest, Drizzle, or another module's internals. The public surface is `index.ts`. Postgres schema `production` is configured in `infra/`. Add tables with a reviewed migration.

The design is [ADR-0039](../../design/decisions/0039-production-orders.md).

- Import inventory only through its `index.ts`. Inventory never imports production: it names an order by the source document on a movement (type `production_order`).
- Production writes no stock table and keeps no balance. Its commands call inventory's commands in the same transaction, each with a command id derived from the outer one.
- Name no industry here, in code, tests or docs. What one industry needs alone belongs in its edition module.
