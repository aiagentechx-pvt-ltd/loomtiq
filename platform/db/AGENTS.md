# platform/db

Database foundation for every product. Drizzle helpers, the app role, and the forward-only migration runner. No product domain and no imports from `products/`. Row-level security policies and the scope resolver live in `platform/tenancy`.

Columns follow technical plan D14 and [ADR-0016](../../design/decisions/0016-foreign-keys-and-module-boundaries.md):

- An enumerated value is `text` with a CHECK constraint generated from the contract's `z.enum`. Do not use a PostgreSQL enum type or an integer code explained in a comment.
- A reference that is not set is `NULL`, never `0` or an empty string.
- A reference is a composite foreign key with `tenant_id`, or an entry in the relation registry.

Module migrations stay in that module's `infra/` folder. Raw SQL stays in `*.sql-escape.ts`. Do not add a Kubernetes migration job, `CREATE INDEX CONCURRENTLY`, or an audited system role in this project.
