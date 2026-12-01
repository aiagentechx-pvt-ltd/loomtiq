# inventory

Work only in this module. Domain code does not import Nest, Drizzle, or another module's internals. The public surface is `index.ts`. Postgres schema `inventory` is configured in `infra/`. Add tables with a reviewed migration.

`item_copy` and `item_variant_copy` are written only by `applyItemChange` (and the later backfill), never by hand. The master item tables live in `core/master-data`; do not import `@loomtiq/master-data` here.


Only the posting writes balances; do not add a balance write helper outside the reviewed posting path.

Only the posting writes movements and movement lines. Those tables are append-only: the application role may insert, never update or delete.

