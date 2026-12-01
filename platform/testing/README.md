# platform/testing

Postgres test harness. Depends on `@loomtiq/db` and `@loomtiq/tenancy`.

## Database

`useTestDatabase()` starts one server per vitest process. `TEST_DATABASE_URL` wins, then `MIGRATION_DATABASE_URL`. If neither is set, it starts Testcontainers `postgres:18` and stops that container in `afterAll`.

Migrations run once into `loomtiq_testing_template`. Each worker gets a clone named `loomtiq_testing_<project>_w<pool>`. With `LOOMTIQ_DB_LANE` set (see Lanes) the names are `loomtiq_testing_template_<lane>` and `loomtiq_testing_<lane>_<project>_w<pool>`. `reset()` truncates application tables as the migration superuser. That transaction sets `session_replication_role = replica` so append-only triggers, including `audit.audit_entry`, allow the truncate. The app role never receives that setting. `schema_migration` is kept. The `loomtiq` database is not truncated.

## Lanes


| Symptom | Check |
| --- | --- |
| "applied migrations that are not in the journal" | Another tree's migrations are in your database: use a lane |

## Seed

`buildOrgGraph`, `twoTenantFixture`, and `demoSeed` build an in-memory graph. `fixtureScopeResolver` applies the tenancy rules to that graph. `applyOrgSeed` writes `org.company` and `org.branch` when those tables exist, and throws `OrgSchemaMissingError` when they are missing. Users stay on the graph. There is no `pnpm db:seed` command.

## Tokens and isolation

`createTestIssuer()` signs EdDSA access tokens in memory: `iss`, `aud`, `sub`, `tenant_id`, a 15-minute `exp`, `azp`, `scope`, and `login_id`. The header has `alg` and `kid` only. `jwks()` returns the public key. `issueIdToken` signs an id token with that key. Access tests verify with `createLocalJWKSet(issuer.jwks())`.


Playwright and the signed-in web smoke test wait for a real sign-in flow.
