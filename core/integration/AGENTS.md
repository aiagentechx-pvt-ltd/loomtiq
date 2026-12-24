# integration

Work only in this module. Domain code does not import Nest, Drizzle, or another module's internals. The public surface is `index.ts`. Postgres schema `integration` is configured in `infra/`. Add tables with a reviewed migration.

The design is [design/integration-design.md](../../design/integration-design.md).

- Write "external system". Never name a system, a client or an industry here: what is special to one system belongs in its adapter.
- Import no peer module (`@loomtiq/inventory` and the rest) and no adapter. The host wires what this module reads as ports. Ids of other modules are checked ids, not foreign keys.
- Only `infra/` writes the tables. `unit_mapping` is append-only: it is listed in `infra/migration.json`, so the app role cannot update or delete it. A change is a new version of the whole set.
- Never call an adapter, the disk or the network inside a database transaction.
- `connection.settings` never holds a secret.
