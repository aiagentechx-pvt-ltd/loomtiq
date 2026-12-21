# labelling

Work only in this module. Domain code does not import Nest, Drizzle, or another module's internals. The public surface is `index.ts`. Postgres schema `labelling` is configured in `infra/`. Add tables with a reviewed migration.

Labelling imports no peer module (`@loomtiq/inventory`, `@loomtiq/purchasing` and the rest); the host wires the label data later, through ports (ADR-0033 D2). Ids of other modules (handling unit, place, declared package) are checked ids, not foreign keys. `print_job`, `print_job_label` and `print_job_outcome` are insert-only: they are listed in `infra/migration.json`, so the app role cannot update or delete them. Only `printer` changes, through its version. The printer name is unique per tenant and branch ignoring case, by a unique index on `lower(name)`. The printer port is not stored: it is fixed in the contract.
