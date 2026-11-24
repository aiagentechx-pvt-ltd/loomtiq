# ADR-0013: Schema-driven forms, grids and designer (`platform/schema`)

| | |
| --- | --- |
| Status | Accepted, 25 Nov 2026 |
| Amends | [Technical plan](../technical-plan.md) D21 (web UI) and D22 (metadata-driven screens) |
| Builds on | [ADR-0014](0014-quantity-and-money.md) (decimal strings) |

## Context

Customers reshape their own forms and transaction types. Screens must be drawn from a stored, versioned definition that a tenant edits without a deployment, and that the server validates again on every save (D22).

D21 named Ant Design 6 in `platform/ui`, AG Grid for grids and react-hook-form for forms. It also said `platform/ui` is the only platform package with presentation code.

## Decision

1. **Adopt `platform/schema` for every schema-driven screen.** Its packages:

   | Package | What it does |
   | --- | --- |
   | `schema-core` | Documents, definition checks, server-side submission validation, grid query checks. No React |
   | `schema-form` | The form renderer, with an embedded line-item grid |
   | `schema-grid` | The list renderer |
   | `schema-designer` | The form and grid designers |

   It is the second platform area allowed to carry presentation code. Its packages render through the controls of `@loomtiq/ui` (`@loomtiq/ui/controls`), not through `antd`. One wrapper means one place to fix a control and one place to replace the component library.
   - `@loomtiq/ui/controls` exports low-level controls and the theme provider. Labels are plain text, because schema labels come from tenant documents. Props expose no Ant Design types. The entry doesn't load the shell, the translation catalogue or AG Grid, so the embeddable designer stays small.
   - Only `platform/ui` imports `antd`. The private test projects of the schema area are exempt.
2. **Document format.** The extension keys are `x-loomtiq` (data schema) and `ui:loomtiq` (UI schema). CSS classes use the `lq-` prefix.
3. **Money and quantities are decimal strings** in every document, with a scale and a currency or a currency pointer. A JSON number in a money or quantity field is a definition error.
4. **Grid engines.** TanStack Table is the default for schema-driven lists and line items. AG Grid stays available through `platform/ui/grid` for screens with real spreadsheet needs. A spike validates the boundary before any shared grid abstraction is built.
5. **One source of truth per field.** The zod contract is authoritative for built-in fields, and a generator produces their data schema, so the API, the screen and the server check can't drift. The stored document is authoritative only for a tenant's custom fields and layout. The server merges the two and validates every submission against the stored, published version, never against a document a client sends.
6. **New dependencies:** `@tanstack/react-table`, `@tanstack/react-virtual`, `ajv`, `ajv-formats`, `@dnd-kit/core` and `@dnd-kit/sortable`.

**Scope amendment.** The first inventory masters are hand-built, not rendered from `platform/schema`, because no product yet has the definition store, the view-schema endpoint and the schema cache. Each master has its own routes and contracts and a hand-built screen on `@loomtiq/ui`. Decision 1 still holds for new schema-driven screens. Moving a hand-built master onto a schema later is a screen change: its routes and contracts become the schema's data source, and its validation stays in its domain layer.

## Consequences

- The definition half of configurable masters and transaction types is still new work: definition storage with versioning and publishing, typed dimensions on headers and lines, per-field locks on built-in fields, tabs and fixed-value lookup filters.
- Loading `schema-core` turns off zod's just-in-time compilation for the whole process. Measure the effect on hot API paths in the load test.
- The schema area keeps its own quality gates: per-package coverage thresholds, Playwright end-to-end and accessibility tests, bundle budgets and an import-policy check.
- The 10,000-row grid budget can be scaled on a machine slower than the reference machine. CI runs that test in a step of its own, at a scale that still blocks a large slowdown. The strict budget is held on the reference machine in the load test.
- Each schema package moves onto `@loomtiq/ui/controls` in its own change. Until it moves, a package adds no new `antd` import.

## Spike acceptance

The spike passes when all of these work:

- An administrator adds a custom field to a master in the designer, moves it to another section, marks it mandatory and filters a lookup by another field. Users see the change without a deployment.
- A transaction type is created fresh and another by cloning, each with masters placed in the header or the body. Header values are copied onto lines when saved.
- Item lines are filtered by item type, and the server rejects a value outside the filter.
- The document is numbered from the transaction type's own series and shows an exact net total.
- A 50,000-row server-mode list and a 2,000-line document meet the performance budgets (D25).
