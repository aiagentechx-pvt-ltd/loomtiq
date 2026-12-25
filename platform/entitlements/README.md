# platform/entitlements

What a customer's plan allows, and the ledger of units in use ([ADR-0019](../../design/decisions/0019-plan-entitlements.md)). One Postgres schema, `entitlement`, with two tables. Both carry `tenant_id`, forced row-level security (`tenant` ownership) and the standard columns from `@loomtiq/db`. The package never imports a product and never reads a product table.

- `entitlement`: one current row per tenant and product. It holds `plan_code`, `is_default`, `features` (opaque keys such as `core`, `food-ops`, `production`, `portals`), `limits` (resource kind to integer; a kind that is missing is unlimited), `valid_from`, `valid_to` (null is open-ended) and `state` (`active`, `suspended`, `expired`). A change is a new version of the row through `executeWrite`. The audit log keeps the history.
- `allocation`: one row per unit in use (resource kind, subject, `allocated_at`, `released_at`, both the database's `now()`). A trigger refuses DELETE. A partial unique index allows one open row per tenant, product, kind and subject.

## Use (inside the caller's transaction)

Every function takes the `tx` of the caller's `executeWrite` session, so a reservation commits or rolls back with the product's change. `today` is the business date at the branch, `YYYY-MM-DD`, and the caller supplies it (rule 4). Nothing here reads the clock.

```ts
import { hasFeature, release, reserve, usage } from '@loomtiq/entitlements';

await hasFeature(tx, 'loomtiq', 'food-ops'); // boolean
await reserve(tx, { product: 'loomtiq', kind: 'named-user', subject: userId, today });
await release(tx, { product: 'loomtiq', kind: 'named-user', subject: userId });
await usage(tx, 'loomtiq', today); // plan, limits, inUse per kind, validity, state on today, blocked
```

- `reserve` and `release` write, so they run only inside an audited write session (`executeWrite` or `withAuditedTransaction`). Without one they throw `AuditSessionError` before writing anything. Each allocation insert and each release is audited in the caller's change.
- `reserve` first makes sure the tenant has a plan row (see the default plan below). It then locks that row (`SELECT ... FOR UPDATE`), counts the open units of the kind, and refuses past the limit with `EntitlementError` `ENT-001` ("Your plan allows 50 named-user, and 50 are in use."; the error carries `limit` and `inUse`). Reserving a subject that already holds a unit does nothing, even at the limit or on a suspended plan. `release` is idempotent too.
- E1: a plan that is `suspended` or `expired`, or whose `valid_to` is before today, refuses new units with `ENT-002`. `hasFeature` and existing units keep working, so `hasFeature` takes no date. A smaller plan never removes anything; it blocks new units until usage falls below the limit.
- `usage(...).state` is the state in force on `today`: an `active` plan whose `valid_to` has passed reports `expired`.
- **No plan applied means the default plan:** `planCode: 'default'`, every feature, no limits, active, and no start date (`validFrom: null`, `features: []`, `isDefault: true`). Existing tenants, dev databases and the demo need no seeding. The first `reserve`, or the first plan change, inserts this default as a row with `is_default = true` and audits the insert. A reservation and a plan change therefore always lock the same row. Units are recorded from the start, so the counts are right when a plan is applied later.
- `EntitlementError` has `code`, `status` (409), `limit`, `inUse` and `toBody()`. It is not a `WriteError`, because that code list is closed. The product maps it to its response; in loomtiq the access module's `EntitlementErrorFilter` answers 409 with `toBody()`.

Tests that need limits call `setEntitlementForTest(tx, { product, limits: { 'named-user': 2 } })` from `@loomtiq/entitlements/testing`. It writes directly and is neither permission-checked nor audited. The main entry does not export it, and lint refuses that entry outside test files.

## Operator command

Only platform operations changes a plan. There is no tenant route and no permission key for it. `applyEntitlement(db, { tenantId, operator, plan, today })` replaces the tenant's plan for a product through `executeWrite`, with an `operator` audit actor (`operator.id` is a UUID, `operator.label` is the name shown in the audit). It creates the default row first when there is none, then updates that row with a version check. So it waits for any open reservation, and a second concurrent change gets `WRITE-003`.

A plan whose `validFrom` is after `today` is refused (`WRITE-001` on `validFrom`). The row holds one current plan, so a future plan cannot wait for its date. Apply it on its start date.

From the command line, write a plan file:

```json
{
  "product": "loomtiq",
  "planCode": "starter",
  "features": ["core", "food-ops"],
  "limits": { "named-user": 50, "site": 12 },
  "validFrom": "2026-11-01",
  "validTo": null,
  "state": "active"
}
```

and apply it:

```bash
pnpm nx run platform-entitlements:apply-entitlement -- \
  --tenant <tenant uuid> --file plan.json --today 2026-11-22 \
  --operator "A. Rao" --operator-id <your operator uuid>
```

Every value is required; `--today` is the tenant's business date. Before writing, the command prints the target host, database and user (with the password masked), the tenant, the operator and the plan. On a terminal it then asks you to type `yes`. Without a terminal it writes only when you pass `--yes`. The command connects with `DATABASE_URL` (the app role, so row-level security applies) and reads `.env` like the other tools. The dev seed does not apply a plan: the default plan covers it.

## Deploy step: count what existed before plans

A product that adds plans to a tenant that already has users and sites must put them in the ledger first, or a limit under-counts them. In loomtiq run `pnpm nx run loomtiq-api:backfill-plan-allocations -- --tenant <tenant uuid> --yes` (or `--all --yes`) **before** `apply-entitlement` with any limit. It reserves a `named-user` for every active user and a `site` for every active branch under a system actor, prints the target and counts first, and is safe to repeat. This package does not read product tables, so the command lives in the product's api host.
