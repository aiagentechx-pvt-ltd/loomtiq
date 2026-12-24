# platform/testing

Postgres test harness. Depends on `@loomtiq/db` and `@loomtiq/tenancy`.

## Database

`useTestDatabase()` starts one server per vitest process. `TEST_DATABASE_URL` wins, then `MIGRATION_DATABASE_URL`. If neither is set, it starts Testcontainers `postgres:18` and stops that container in `afterAll`.

Migrations run once into `loomtiq_testing_template`. Each worker gets a clone named `loomtiq_testing_<project>_w<pool>`. With `LOOMTIQ_DB_LANE` set (see Lanes) the names are `loomtiq_testing_template_<lane>` and `loomtiq_testing_<lane>_<project>_w<pool>`. `reset()` truncates application tables as the migration superuser. That transaction sets `session_replication_role = replica` so append-only triggers, including `audit.audit_entry`, allow the truncate. The app role never receives that setting. `schema_migration` is kept. The `loomtiq` database is not truncated.

## Lanes

Worktrees that run integration tests at the same time on one server each need their own databases, or one tree's unmerged migrations break the others. Set an optional `LOOMTIQ_DB_LANE` (1 to 8 lowercase letters or digits) in the worktree's `.env`, for example `LOOMTIQ_DB_LANE=a`, and point `DATABASE_URL`, `MIGRATION_DATABASE_URL` and `IAM_DATABASE_URL` at lane databases such as `loomtiq_a` and `iam_a`. `pnpm db:setup:native` takes the database names from `MIGRATION_DATABASE_URL` and `IAM_DATABASE_URL` in the environment or `.env`, and falls back to `.env.example` only when they are unset, so a lane's `.env` alone selects its databases. Never run `pnpm db:reset:native` against the shared `loomtiq` and `iam` names. Without `LOOMTIQ_DB_LANE`, nothing changes.

| Symptom | Check |
| --- | --- |
| `local-database.integration.spec.ts` fails with `spawnSync docker ENOENT` or an error about `!override` | It starts the real `compose.yaml`, so it needs Docker Compose 2.24.4 or later, even when a database URL is set |
| "applied migrations that are not in the journal" | Another tree's migrations are in your database: use a lane |

## Seed

`buildOrgGraph`, `twoTenantFixture`, and `demoSeed` build an in-memory graph. `fixtureScopeResolver` applies the tenancy rules to that graph. `applyOrgSeed` writes `org.company` and `org.branch` when those tables exist, and throws `OrgSchemaMissingError` when they are missing. Users stay on the graph. There is no `pnpm db:seed` command.

## Tokens and isolation

`createTestIssuer()` signs EdDSA access tokens in memory: `iss`, `aud`, `sub`, `tenant_id`, a 15-minute `exp`, `azp`, `scope`, and `login_id`. The header has `alg` and `kid` only. `jwks()` returns the public key. `issueIdToken` signs an id token with that key. Access tests verify with `createLocalJWKSet(issuer.jwks())`.

`asUser` opens `withScopedTransaction`. `asEndpoint` checks the bearer token, then does the same. `defineTenantIsolation(subject)` registers the two-tenant suite. Call it from the product test. For an append-only table (ledger, outbox, audit), use `defineAppendOnlyTenantIsolation` instead: it proves the other tenant stays hidden, foreign inserts and all updates fail with 42501, and a refused foreign update leaves the owner row unchanged.

## Counting statements

`countingDatabase(url, poolMax)` returns `{ db, statements(), reset(), end() }`: a database on its own pool whose logger counts every statement. `begin`, `commit`, `rollback` and savepoint statements are counted, so one select costs 1 and one transaction with one select costs 3 (`begin`, the select, `commit`). `countingResolver(inner)` returns `{ resolver, calls(), reset() }` and counts each `resolve`. Call `end()` on the database when the test is done.

## Audit probe

`auditEntryProbe` is a Drizzle table for `audit.audit_entry` (entity, entity id, action, field, before and after values). Integration specs read it through `asUser` to check what a command audited; never define the table again in a spec.

## Glossary

| Term | Meaning |
| --- | --- |
| Append-only subject | An `AppendOnlyTenantIsolationSubject`: same fields as a normal isolation subject, except `attemptUpdateById` must be refused (no UPDATE grant). Use it for tables the application may only insert into. |
| SQLSTATE | Five characters, each a digit or a capital letter, from a Postgres error (or its `cause` chain). Read with `postgresCode`; assert with `expectPostgres(code, run)`. |

The signed-in browser test of the whole product is in [products/loomtiq/e2e](../../products/loomtiq/e2e/README.md).
