# integration

Work only in this module. Domain code does not import Nest, Drizzle, or another module's internals. The public surface is `index.ts`. Postgres schema `integration` is configured in `infra/`. Add tables with a reviewed migration.

The design is [design/integration-design.md](../../design/integration-design.md).

- Write "external system". Never name a system, a client or an industry here: what is special to one system belongs in its adapter.
- Import no peer module (`@loomtiq/inventory` and the rest) and no adapter. The host wires what this module reads as ports. Ids of other modules are checked ids, not foreign keys.
- Only `infra/` writes the tables. `unit_mapping` and `delivery_attempt` are append-only: they are listed in `infra/migration.json`, so the app role cannot update or delete them. A changed mapping is a new version of the whole set. The four `stock_` tables are append-only too: a new upload or a new check is new rows.
- `delivery.id` is the reference written into the external document. Never change it, and look a document up by it before sending it again.
- An open run and a delivery that is `sending` have a `lease_until`. After it, the worker that held them has stopped.
- Never call an adapter, the disk or the network inside a database transaction. The one exception is an adapter's `checkSettings`, which only looks at the values.
- `connection.settings` never holds a secret.
