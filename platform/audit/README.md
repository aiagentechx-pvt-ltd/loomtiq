# platform/audit

Append-only, per-tenant field history. One `audit.audit_entry` row per changed field. Rows written in one transaction share a `change_set_id`.

## Write

`withAuditedTransaction` opens a `withScopedTransaction` from `@loomtiq/tenancy`. That wrapper sets `app.tenant_id`, `app.branch_ids`, `app.company_ids`, and `app.user_id` from the verified auth context and a `ScopeResolver`. This wrapper then sets `app.change_set_id`, `app.actor_type`, `app.actor_id`, and `app.actor_label` for that transaction only. `appendAudit` inserts on that same transaction and rolls back with it. `appendAudits` does the same for a batch of changes: it checks every change, reads the audit session once, then inserts every field row in input order, at most 1,000 rows per statement. The actor is a user or an integrator client, with the name captured at write time. `branchId` is the record's branch, or null for a tenant-level master. When the session branch list is non-empty, a non-null `branchId` must be in that list. A before or after value whose JSON is over 8 KiB is rejected. Names and labels are at most 200 characters.

## Read

`GET /v1/audit/records/:module/:entity/:entityId/history` returns field rows, newest first. `limit` defaults to 50 and stops at 100. `cursor` is a keyset on `(occurred_at, id)`. The branch filter uses the `ScopeResolver` branch ids. The route is `@Authenticated()`. The api host binds the product scope resolver and still uses `denyAllHistoryAuthorizer`, because that authorizer cannot see the request principal. The permission name is `audit.record_history.read`.

## Database

Schema `audit`. `loomtiq_app` has `SELECT` and `INSERT` only (`appendOnlyTables` in `migration.json`). A trigger rejects `UPDATE`, `DELETE`, and `TRUNCATE`. Row-level security is the output of `rowLevelSecuritySql({ schema: 'audit', table: 'audit_entry', ownership: 'tenant' })`: enabled, forced, and one permissive `tenant_isolation` policy. The table stays tenant-owned so a null `branch_id` is valid. Branch narrowing is the read query, using the resolver's branch ids.

Integration tests use `useTestDatabase()` from `@loomtiq/testing` and call `reset()` between tests.

## Read events by range

`listAuditEvents(tx, query)` reads a time range as events, newest first. A stored row is one changed field, so the rows of one record in one change set are one event. The caller passes `EventRule`s (module, entity, optional actions and fields, and who the subject is) to say which rows make up which kind of event, and optional `subjects` to keep one person's events. Paging and the total are counted in the database. The query runs on the caller's scoped transaction, so row-level security keeps it to the tenant, and index `audit_entry_occurred` serves the range. It never writes. The security audit log of the product uses it (`GET /v1/audit/security-events`).

## Host pool

`AuditModule.register` takes an optional `pool` and `db` (give both). With them, history reads use them and closing the module leaves the pool open for the host to close. Without them the module opens and closes its own pool.

## Glossary

| Term        | Meaning                                                                                                                      |
| ----------- | ---------------------------------------------------------------------------------------------------------------------------- |
| Audit batch | The changes one `appendAudits` call stores: one settings read and one insert per 1,000 rows, whatever the number of changes. |

## Troubleshooting

| Symptom                                                                                 | Cause and fix                                                                                                                                                                                 |
| --------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `appendAudits` throws "branchId is outside the session branch list." and stores nothing | One change in the batch has a branch the session cannot see. Every change is checked before the first insert, so none is written. Fix the change, or open the transaction with a wider scope. |
