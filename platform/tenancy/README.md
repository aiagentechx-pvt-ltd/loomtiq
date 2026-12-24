# platform/tenancy

Session context and row-level security. The platform owns the transaction wrapper, the policy helpers, the scope-resolver port, and the CI check. The org module owns the org tables and the resolver implementation. This package does not create those tables.

PostgreSQL 18. Local credentials in `.env.example` are development defaults.

## Session

`withScopedTransaction` sets `app.tenant_id`, `app.branch_ids`, `app.company_ids`, and `app.user_id` with `set_config(..., true)`. The values come from the verified auth context and a `ScopeResolver`. An optional request object is accepted and ignored.

`app.branch_ids` and `app.company_ids` are comma-separated UUIDs. After commit, Postgres leaves a custom setting as `''` for the rest of that session. Policies treat NULL and `''` as no scope, so the next checkout of a pooled connection sees no rows until a new transaction sets the context again.

```ts
await withScopedTransaction(
  db,
  auth,
  resolver,
  async (tx) => {
    const row = requireScopedRow(await loadById(tx, id));
    return row;
  },
  request,
);
```

`auth.tenantId` and `auth.userId` come from the verified token. `auth.assignment` is `branch`, `company`, or `corporate`, from server-side grants. The resolver turns that into branch and company id sets. It runs before `SET LOCAL` and must not read `app.*`.

| Assignment | branch ids                                    | company ids                  |
| ---------- | --------------------------------------------- | ---------------------------- |
| Branch     | That branch                                   | The branch's current company |
| Company    | Branches in the tenant with that `company_id` | That company                 |
| Corporate  | Every branch in the tenant                    | Every company in the tenant  |

The org module implements the port over `org.branch.company_id`. A branch user sees company-owned rows of their current company. Narrowing those rows to the branches a warehouse serves is still open.

`requireScopedRow` throws `ScopedRecordNotFoundError` (`code: 'not_found'`) when a read returns nothing. A hidden id and a missing id look the same.

## Policies

Put this in a reviewed migration. `standardColumns()` from `@loomtiq/db` supplies `tenant_id`. It does not supply `branch_id` or `company_id`.

```ts
import { rowLevelSecuritySql } from '@loomtiq/tenancy';

rowLevelSecuritySql({ schema: 'inventory', table: 'stock_lot', ownership: 'branch' });
rowLevelSecuritySql({ schema: 'inventory', table: 'warehouse', ownership: 'company' });
rowLevelSecuritySql({ schema: 'master_data', table: 'material', ownership: 'tenant' });
```

| Ownership | Columns the policy reads                    | Session                               |
| --------- | ------------------------------------------- | ------------------------------------- |
| Branch    | `tenant_id`, `branch_id`. No company column | `app.tenant_id` and `app.branch_ids`  |
| Company   | `tenant_id`, `company_id`                   | `app.tenant_id` and `app.company_ids` |
| Tenant    | `tenant_id`                                 | `app.tenant_id`                       |

Each helper enables and forces row level security and adds one permissive `tenant_isolation` policy for `ALL`. `USING` and `WITH CHECK` are the same predicate. Without session settings the predicate matches nothing: reads return no rows, and a write is rejected.

To change the text of the helper, add a migration to every module whose tables it covers: `drop policy "tenant_isolation"` without `if exists`, then the new output, with a short `lock_timeout` first. `live-policies.integration.spec.ts` in `apps/api` compares every live policy with the helper and declares the ownership of every table: add a new table there.

`branchScopeColumns()` adds `branch_id`. `companyScopeColumns()` adds `company_id`. Tenant-owned tables add neither.

## CI check

```bash
pnpm db:migrate
pnpm db:rls:check
```

The check reads module schemas from `infra/migration.json`. It fails if a schema is missing or a table is not covered. A table is covered when row level security is enabled and forced, and every permissive policy references `app.tenant_id`. `USING (true)` fails the check. `<schema>.schema_migration` is exempt: it is the migration journal, it has no tenant column, and the app role has no privileges on it.

`pnpm db:rls:check` uses `MIGRATION_DATABASE_URL` so a missing grant cannot hide a table. CI runs it in the existing pull-request job, after `pnpm db:migrate:check`.

## Design notes

1. **Session names.** The settings are `app.tenant_id`, `app.branch_ids`, `app.company_ids`, and `app.user_id`. The two lists are comma-separated UUIDs with no spaces. There is no single `app.company_id` or `app.branch_id`.
2. **Scope columns.** Company-owned rows use `company_id`. Branch-owned rows use `tenant_id` and `branch_id` and do not store the company. `standardColumns()` omits `branch_id` and `company_id`.
3. **Assignment sets.** Branch resolves to that branch and the branch's current company. Company resolves to every branch in the tenant with that `company_id`, plus that company. Corporate resolves to every branch and company in the tenant. A branch user therefore sees every company-owned row of that company. Limiting warehouses to the branches they serve is not modelled. The resolver runs before `SET LOCAL` and is not given the transaction.
4. **What the check covers.** Ordinary and partitioned tables in module schemas. `<schema>.schema_migration` is exempt. Views and materialized views are not checked.
5. **Policy shape.** One permissive `tenant_isolation` policy, `FOR ALL`, `TO PUBLIC`, with `USING` and `WITH CHECK` equal. `nullif(current_setting(..., true), '')` makes a missing setting and the post-commit `''` match nothing without throwing on `''::uuid`. The check rejects any permissive policy that does not reference `app.tenant_id`, so `USING (true)` cannot sit beside a stricter policy. There is no `BYPASSRLS` role.
6. **Not-found.** The database returns zero rows. `requireScopedRow` throws `ScopedRecordNotFoundError` with `code: 'not_found'` so API code does not reveal that a hidden id exists.
7. **Resolver trust.** The wrapper does not prove that the resolved branch and company ids belong to the tenant. The resolver is server code, not the request. A branch id from another tenant still matches nothing, because the policy also requires `tenant_id`.
8. **`app.user_id`.** It is set for later audit and is not part of the row predicate.
9. **CI.** `pnpm db:rls:check` is one step in the existing 10-minute job, after migrate-check, on every non-doc pull request. That matches migrate. Integration tests stay on `nx affected`.
10. **Not covered.** An audited system role and a PgBouncer transaction-mode test are not part of this package.
11. **The list in a subselect.** The branch or company list is read in a subselect, so PostgreSQL splits it once for each statement instead of once for each row it filters; the tenant is not, because the planner uses its value to judge how many rows that tenant has, and wide reads of a large tenant became up to five times slower without it (#531). A cursor that stays open keeps the list it started with.
