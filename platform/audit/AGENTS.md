# platform/audit

Append-only field history for every product. No product domain and no imports from `products/`.

Migrations live in `infra/`. Raw SQL lives in `*.sql-escape.ts`. Do not add retention, purge, or outcome auditing here.

Integration tests use `@loomtiq/testing`. Do not add a private test database.
