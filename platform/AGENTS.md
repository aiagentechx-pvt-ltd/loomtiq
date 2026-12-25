# Platform

Read this file before editing `platform/`. Do not import `products/`. Do not add a platform project without a reason that the technical plan supports. Shared code stays free of product domain rules. `platform/db` is the database foundation. `platform/tenancy` is session context and row-level security. `platform/auth` is the OIDC client and permission checks. It does not store roles. `platform/ui` is the shared UI.

`ui` and `schema` are the two platform areas that carry presentation code (ADR-0013 in `design/decisions/`). Read `platform/ui/AGENTS.md` before editing it. Office code imports `@loomtiq/ui`. The login shell imports `@loomtiq/ui/shell` so it does not load AG Grid. The grid wrapper is `@loomtiq/ui/grid`.

`iam` is the identity service. Read `platform/iam/AGENTS.md` before editing it. Do not import it into a product, and do not import ui into its sign-in page.

`platform/audit` is the append-only field history. Read `platform/audit/AGENTS.md` before editing it.

`platform/entitlements` is the plan, its limits and the ledger of units in use (ADR-0019). Read `platform/entitlements/README.md` before editing it. Only the operator command writes a plan; the ledger only inserts the default-plan row a reservation locks.

`platform/testing` is the test harness. Read `platform/testing/AGENTS.md` before editing it.

`platform/write` is the single write path. Read `platform/write/AGENTS.md` before editing it.

`platform/decimal`, `platform/quantity` and `platform/money` are the exact-number packages (ADR-0014 in `design/decisions/`). Quantity never imports money, and decimal imports neither.

`platform/schema` is the schema-driven forms, grids, line items and designers, in several projects (`schema-core`, `schema-form`, `schema-grid`, `schema-designer`). Read `platform/schema/AGENTS.md` before editing it.

`platform/csv` is the one place that writes CSV and makes spreadsheet cells safe (technical plan D40). An export on the server or in the browser uses it. Do not write a second rule.
