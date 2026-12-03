# platform/testing

Postgres harness, two-tenant fixture, and the tenant-isolation generator. Product tests call this package. This package does not import `products/`.

Do not add Playwright, a dev seed command, or MinIO/DBOS helpers. Do not put probe tables in `infra/migration.json`. Raw SQL stays in `*.sql-escape.ts`. Callers use `useTestDatabase()` and `createTestIssuer()`. Do not add a per-library test database. Append-only tables use `defineAppendOnlyTenantIsolation`. Assert a database error with `expectPostgres`; never copy it into a module.
