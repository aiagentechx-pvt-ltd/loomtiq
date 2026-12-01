# purchasing

Work only in this module. Domain code does not import Nest, Drizzle, or another module's internals. The public surface is `index.ts`. Postgres schema `purchasing` is configured in `infra/`. Add tables with a reviewed migration. Only `infra/` writes this module's tables. Ids of other modules (supplier, item, location, movement) are checked ids, not foreign keys. Tolerance and accepted-quantity rules are pure functions in `domain/`.
