# gate

Work only in this module. Domain code does not import Nest, Drizzle, or another module's internals. The public surface is `index.ts`. Postgres schema `gate` is configured in `infra/`. Add tables with a reviewed migration.

Gate imports no peer module (`@loomtiq/purchasing` and the rest). Purchasing data reaches it through ports the host wires. Ids of other modules are checked ids, not foreign keys. Gate-in and gate-out instants are stamped by the server, never taken from the client. The visit changes once, at gate-out. The visit details (phone, container, seal, invoice and delivery note references, the two gross weights) are written at insert only and never updated.
