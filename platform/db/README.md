# platform/db

Drizzle, database roles, and the forward-only migration runner. One Postgres schema per module. The migration owner role for that schema owns the tables. The runtime role `loomtiq_app` has DML only, so it cannot bypass row-level security by owning tables.

PostgreSQL 18. Local credentials in `.env.example` are development defaults, not production secrets.

## Roles

| Role                          | Login | Owns tables            | Privileges                                                                                                                                                                  |
| ----------------------------- | ----- | ---------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `MIGRATION_DATABASE_URL` user | yes   | no (superuser locally) | Runs the runner. `SET LOCAL ROLE` to the schema owner while applying SQL                                                                                                    |
| `<schema>_owner`              | no    | yes                    | One role per module schema, for example `master_data_owner`                                                                                                                 |
| `loomtiq_app`                 | yes   | no                     | `SELECT`, `INSERT`, `UPDATE`, `DELETE` on module tables, less what `appendOnlyTables` and `prunableTables` take back. No `CREATE`. No access to `<schema>.schema_migration` |

`loomtiq_app` session defaults:

| Setting                               | Value |
| ------------------------------------- | ----- |
| `statement_timeout`                   | `15s` |
| `lock_timeout`                        | `3s`  |
| `idle_in_transaction_session_timeout` | `30s` |

The runner revokes `CREATE` on the database from `PUBLIC` so the app role cannot create schemas. The migration journal is `<schema>.schema_migration` (`tag`, `sha256` hash, `applied_at`). Tables named in a module's `migration.json` `appendOnlyTables` keep `SELECT` and `INSERT` only: after each grant the runner revokes `UPDATE`, `DELETE`, and `TRUNCATE` on them. A listed table that is still missing after that module's last grant fails the migrate. The error names `schema.table` and the `migration.json`. Grants before that last one skip a table the migrations have not created yet.

Tables named in `prunableTables` keep `SELECT`, `INSERT`, and `DELETE`: after each grant the runner revokes `UPDATE` and `TRUNCATE` on them, so a module can prune old rows but never rewrite them. A table cannot be in both lists. A listed table that is still missing after the module's last grant fails the migrate, and the error names `prunableTables`. Use it only for bookkeeping rows, never for masters or posted documents (rule 7).

## Configure a module

Each module has `infra/migration.json`, `infra/schema.ts`, `infra/drizzle.config.ts`, and `infra/migrations/meta/_journal.json`. `nx g @loomtiq/module` writes these. `platform/db` discovers `infra/migration.json` from the workspace. It does not import the product.

`infra/schema.ts` uses `moduleSchema` from `@loomtiq/db` so the module's tables live in its own `pgSchema`. The module `tsconfig.build.json` maps that import to `platform/db/dist` so `tsc` does not pull platform sources into the module output. Standard columns and UUIDv7 primary keys:

```ts
import { moduleSchema, standardColumns, uuidV7PrimaryKey } from '@loomtiq/db';

export const inventory = moduleSchema('inventory');

export const item = inventory.table('item', {
  id: uuidV7PrimaryKey(),
  ...standardColumns(),
});
```

`standardColumns()` is `tenant_id`, `created_by`, `created_at`, `updated_by`, `updated_at`, and `version`. Call it once per table. The write API sets `updated_at` and increments `version`. There is no database trigger. `branch_id` and `company_id` are not in the helper. Branch-owned rows add `branch_id` and company-owned rows add `company_id` from `@loomtiq/tenancy`.

`uuidV7PrimaryKey()` mints an RFC 9562 UUIDv7 in the application, including offline clients. PostgreSQL has no `uuidv7()` in the versions we target; the application still mints the id.

`withTenantTransaction()` sets `app.tenant_id`, `app.branch_ids`, `app.company_ids`, and `app.user_id` with `set_config(..., true)`. The two id lists are comma-separated UUIDs. The values last for that transaction only. After commit, Postgres resets a custom setting to an empty string for the rest of the session, which matches no tenant. A new session starts unset. Pass ids from `@loomtiq/tenancy`, which reads the verified auth context, not from the request. Policies in that package treat both NULL and `''` as no scope (`nullif(current_setting(..., true), '')`).

## Create a migration

From the module's `infra/` directory the generate target is already pointed there:

```bash
pnpm exec nx run core-master-data:db:generate -- --name add_item_category
```

Hand-written SQL (deferrable constraints, exclusion constraints, policy edges that drizzle-kit does not emit):

```bash
pnpm exec nx run core-master-data:db:generate -- --custom --name effective_dating
```

Replace the placeholder in the new `.sql` file. Commit the `.sql` file, `meta/_journal.json`, and `meta/*_snapshot.json` together. drizzle-kit needs the snapshot chain for the next generate.

## Review a migration

Read the SQL before it merges.

- Names are schema-qualified. No cross-schema foreign keys or joins.
- No `BEGIN`, `COMMIT`, `ROLLBACK`, or `END`. The runner wraps each migration in one transaction and rolls that transaction back on failure.
- No `CREATE INDEX CONCURRENTLY`. The runner rejects it. Concurrent indexes are not supported.
- Editing a migration that has already been applied fails the next run (sha256 mismatch). Add a new file.
- Migrations are forward-only. There is no down migration.
- Order across modules is the journal timestamp (`when`), then schema name, then journal index. Inside one module, applied rows must stay a prefix of the journal.

`master_data` has one reviewed hand-written migration that comments the schema. Business tables arrive with the master-data module. Exclusion constraints use this same custom-SQL path.

## Apply and test

```bash
pnpm db:up
# Or, without Docker, against a local PostgreSQL 18:
# set DB_ADMIN_URL in your own .env, then pnpm db:setup:native
cp .env.example .env
pnpm db:migrate
pnpm db:migrate:check
pnpm integration-test
```

`pnpm db:migrate` creates roles, schemas, and journal tables, then applies pending migrations. A second run applies nothing. `pnpm db:migrate:check` exits non-zero when anything is still pending and does not apply SQL.

Role creation, alteration, and grants take an advisory lock on the `postgres` database. Advisory locks do not cross databases, and roles are shared by the whole cluster, so two migrators on different databases would otherwise update the same role row together. The per-database migration lock still orders journal writes on one database.

The api uses `DATABASE_URL` (`loomtiq_app`). Start it after the first migrate. `GET /health` pings through `@loomtiq/db`. A host that pings often creates one `createProbePool(url)` once and calls `pingPool(pool)` on it: one connection is reused, the call returns `true` or `false` and never throws, and the host ends the pool.

`pnpm test` does not need Postgres. `pnpm integration-test` does. It checks ownership, DML, the app role's inability to run DDL, the three timeouts, a full rollback, and the compiled runner's exit code.

CI (pull requests) starts PostgreSQL 18 in the existing 10-minute job and always runs `pnpm db:migrate`, `pnpm db:migrate:check`, and `pnpm db:rls:check`. Integration tests run with `nx affected -t integration-test` on the same base and head as lint, typecheck, test, and build, so a pull request that does not touch the database skips them. See `.github/workflows/ci.yml`.
