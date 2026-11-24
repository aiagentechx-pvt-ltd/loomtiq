# Schema-driven forms, grids and designers

Host-agnostic documents and renderers for forms, grids and line items (technical plan D21 and D22). A form is a JSON Schema draft-07 Data Schema plus an rjsf UI Schema. The packages add their own keys in `x-loomtiq` and `ui:loomtiq`. The renderers read those documents, validate with the same code the server runs, and draw antd controls through tokens and `lmtq-` classes.

Read [AGENTS.md](AGENTS.md) before editing. The format reference is [core/FORMAT.md](core/FORMAT.md).

| Project | Import | What it does |
| --- | --- | --- |
| `schema-core` | `@loomtiq/schema-core` | Schemas, profile check, Ajv validation, server-side submission checks, grid queries, decimal rules, zod bridge. No React |
| `schema-grid` | `@loomtiq/schema-grid` | Grid renderer on TanStack Table and TanStack Virtual. Client and server mode, saved views, row actions |
| `schema-form` | `@loomtiq/schema-form` | Form renderer on react-hook-form and antd controls, with an embedded line-item grid and input sheets |
| `schema-designer` | `@loomtiq/schema-designer` | Form and grid designers on `@dnd-kit`, plus the iframe bridge in `@loomtiq/schema-designer/embed` |
| `schema-conformance` | private | Reference suite against rjsf 6.11.0 and the quality gates |
| `schema-playground` | private | A small Vite app that drives the renderers. The Playwright tests run against its production preview |

`@loomtiq/ui` keeps its AG Grid wrapper for spreadsheet-style screens. The schema packages use TanStack as the grid engine for schema-driven lists and line items. Nothing here shares code with `@loomtiq/ui`, and no shared grid abstraction exists yet.

## Use

```tsx
import { ConfigProvider } from 'antd'
import { SchemaForm } from '@loomtiq/schema-form'
import 'antd/dist/reset.css'
import '@loomtiq/schema-form/form.css'

<ConfigProvider theme={{ cssVar: { key: 'lmtq' } }}>
  <SchemaForm dataSchema={dataSchema} uiSchema={uiSchema} mode="edit" value={record} before={record} onSubmit={save} />
</ConfigProvider>
```

The guide in [docs/getting-started.md](docs/getting-started.md) covers each part below with code that the typecheck compiles.

- **Theming.** Colour, radius, spacing and font come from antd. Wrap the renderers in `ConfigProvider` and import `antd/dist/reset.css` plus the package stylesheet. The stylesheets read antd CSS variables and define no palette of their own. `theme.darkAlgorithm` and the `theme` prop on the form root switch light and dark.
- **Server mode.** `SchemaGrid mode="server"` does not sort or filter loaded rows. It emits a query, and the host runs it after `checkGridQuery` accepts it. See [docs/server-mode.md](docs/server-mode.md).
- **Saved views.** A view is host state: `{ id, name, scope, query, columns? }`. `checkSavedView` rejects a view that names a column or filter the layout does not allow.
- **Input sheets.** In submit mode a line-item grid accepts a pasted table or a CSV file read in the browser. Rows are checked with `validateSubmission` before any row is added, and a sheet with an error adds nothing.
- **Embedding.** `@loomtiq/schema-designer/embed` is a cross-origin bridge for a host that opens the form or the designer in an iframe. Origins are matched exactly and `"*"` is refused. See [docs/embedding.md](docs/embedding.md).
- **Server authority.** Read-only fields are display-only in the browser. The host server calls `validateSubmission` (create) or `checkEdits` then `validateRecord` (edit) before it stores anything.

## Money and decimals

Money, quantities and every other exact decimal are decimal strings end to end (repository rule 3). The Data Schema declares such a field as `type: "string"` with a canonical pattern, and `x-loomtiq` names the kind and the scale:

```json
{
  "type": "string",
  "pattern": "^-?(0|[1-9][0-9]*)(\\.[0-9]{1,2})?$",
  "x-loomtiq": { "type": "money", "currency": "USD", "scale": 2 }
}
```

| Step | What happens |
| --- | --- |
| Input | The control is a text input. The typed text is the value. Nothing parses it to a number, rounds it or reformats it on blur |
| Paste and CSV import | A decimal cell stays text. `-12.50` is a value, `-1+1` and `=1+1` stay text, and the pattern then rejects them. Exponents, grouping and leading zeros are rejected |
| Validation | More places than the scale fails the pattern, so a value is rejected and never rounded. A JSON number where a string is required fails the type check. Both run in the browser and in `validateSubmission` |
| Line totals | Products, sums, minimums and maximums use `@loomtiq/money`. A product is rounded half up once, at the largest scale of its operands. Whole JSON integers are accepted as operands |
| Display | `formatMoney` and `formatDecimal` from `@loomtiq/money`. An amount with more places than its currency (a unit price at scale 4) keeps every place. A currency outside the money table is a visible error |
| Grid | Sorting compares decimal strings with `compareDecimal`. Display and totals use the same helpers |

Plain `number` and `integer` fields that hold neither money nor a quantity stay JSON numbers. A decimal field may not carry `minimum`, `maximum`, `exclusiveMinimum`, `exclusiveMaximum` or `multipleOf`, because those keywords do nothing on a string. The `signed: false` option removes the minus sign through the pattern, which is how a non-negative amount is declared.

A zod 4 contract becomes a Data Schema with `dataSchemaFromZod`. Declare money with `moneyString({ scale, currency })` and quantities with `decimalString({ scale })`. See [core/README.md](core/README.md).

## What changed from plain JSON numbers

- Money and decimal fields are strings with a pattern and a scale. A document that declares money as a number is a definition error (`DECIMAL_TYPE`, `DECIMAL_PATTERN`, `DECIMAL_BOUNDS`) and `compileDataSchema` refuses it.
- The `money` widget and the `currency` display apply only to decimal fields. A plain number cannot use them.
- `ui:loomtiq.decimals` still sets the digits of a plain number display. A decimal field always shows its scale.
- Computed line columns read decimal strings and whole integers. A non-integer JSON number has no value, so the cell shows an en dash.
- The designer adds a `decimal` field type, and its `money` type writes the string form with the currency's scale.

## Not built yet

- Minimum and maximum on a decimal string. Express a floor of zero with `signed: false`.
- Currency conversion, rounding policy and allocation inside the renderers. Use `@loomtiq/money` in module code.
- A shared grid boundary between these packages and `@loomtiq/ui`. A later spike decides it.
- Server-side range queries on decimal columns beyond the operators `checkGridQuery` already accepts.
- Translation of the renderers' own messages through the platform catalogue. The messages are English strings in the package source.

## Commands

```bash
pnpm exec nx run schema-core:test --output-style=static
pnpm exec nx run-many -t lint typecheck test build -p schema-core schema-grid schema-form schema-designer schema-conformance schema-playground
pnpm exec nx run schema-playground:e2e            # builds the playground and runs Playwright against its preview
pnpm exec nx run schema-core:format-reference      # regenerates core/FORMAT.md
pnpm exec nx run schema-designer:bundle-budget     # gzip budgets for the entries
pnpm exec nx run schema-conformance:guards         # removes each safety guard in turn and expects a failing test
pnpm exec nx run schema-conformance:coverage-suite # one coverage run over every package
pnpm exec nx run schema-conformance:mutation       # Stryker on the critical modules
```

`pnpm exec playwright install chromium` installs the browser once. The 10k-row scroll test and the performance budget in `grid/test/grid-core.test.tsx` are written for a reference machine. A slower machine sets `LMTQ_PERF_BUDGET_SCALE` to a number above 1. The default keeps the budgets as written. CI on shared runners sets 3 and runs this test alone in its own step (ADR-0013).
