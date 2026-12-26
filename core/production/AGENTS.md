# production

Work only in this module. Domain code does not import Nest, Drizzle, or another module's internals. The public surface is `index.ts`. Postgres schema `production` is configured in `infra/`. Add tables with a reviewed migration.

The design is [ADR-0039](../../design/decisions/0039-production-orders.md).

- Import inventory only through its `index.ts`. Inventory never imports production: it names an order by the source document on a movement (type `production_order`).
- Production writes no stock table and keeps no balance. Its commands call inventory's commands in the same transaction, each with a command id derived from the outer one.
- Lock order of a command that posts stock for an order, cancels it or completes it: its material request, then the order, then stock (`holdOrderWithRequest`). A store's issue holds the request while it tells this module, so the other way round is a deadlock. An order has one request, raised by its release: inventory's public routes refuse to name an order.
- A step that moves an order writes one row in its status history (`moveOrder`, or `releaseDraftOrder` for a release) and audits the order. `noteRequestIssued` runs inside a command of inventory, so it audits the order itself.
- Name no industry here, in code, tests or docs. What one industry needs alone belongs in its edition module.
