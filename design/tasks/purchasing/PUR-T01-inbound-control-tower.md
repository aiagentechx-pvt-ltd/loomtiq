# PUR-T01: The inbound control tower list, against an in-memory API (and the `core/purchasing` module)

Drafted by the task-planner agent (30 Nov 2026). **Status: draft; ready when UI-T01 and PUR-T00 are merged.** **Planner (30 Nov): the answers in [PUR-T00](../purchasing/PUR-T00-purchase-order-and-expected-receipt-contract.md#planners-answers-30-nov-2026-binding-for-every-pur-and-qa-task) settle every open question and bind this task. "Draft" here means only "wait for the tasks named".**

Plain words: the **inbound control tower** is the list of what is coming in: expected receipts (a supplier's packing list, ASN), each at a **stage** (expected, at gate, unloading, in review, confirmed, put away). One row is one expected receipt, or a goods receipt made without one.

| Field | Value |
| --- | --- |
| Module | `core/purchasing` (new, from the generator), `core/purchasing/ui/`. Allowed paths outside the module: the `purchasing.*` block in `platform/ui/src/i18n/en.ts`, `products/loomtiq/apps/web/src/modules/purchasing/inbound-board.spec.tsx` (new), and the alias lines the generator writes in `tsconfig.base.json` |
| Goal | A planner or receiving supervisor finds an inbound row by supplier, stage or arrival date and opens it. Built against the read contract and an in-memory API, so it is ready before the backend exists |
| Contract | PUR-T00, merged: `InboundBoardQuery`, `InboundBoardRow`, `InboundBoardPage`, `inboundStages`, `inboundBoardPageSchema`. Don't change it |
| Generator | `pnpm exec nx g @loomtiq/module --tier=core --name=purchasing --dry-run` first. List every file it would write in your report, then run it for real. If Nx cannot find `@loomtiq/module`, try `@loomtiq/workspace-plugin:module` and say which worked |
| Copy this | `core/inventory/ui/` file for file: `inventory-read-api.ts` (port), `memory-inventory-read-api.ts` and `inventory-sample.ts` (memory API and sample), `stock-explorer.tsx`, `stock-filters.tsx`, `stock-table.tsx`, `state-chip.tsx`; `products/loomtiq/apps/web/src/modules/inventory/stock-explorer.spec.tsx` (spec). The paging, loading and `quantityText` helpers come from `@loomtiq/ui/form` after UI-T01. Don't write copies of them |
| Depends on | UI-T01, PUR-T00 (both on `main`) |
| Size | Medium: about 450 lines including tests. **Stop rule: if the diff passes 500 lines (not counting generated files), stop and tell the planner.** |

Read `platform/ui/DESIGN.md` first, and `core/purchasing/AGENTS.md` once the generator has written it.

## What the screen does

- **Filters:** supplier (options are the suppliers in the rows loaded so far, as inventory does for locations), stage, arrival from and to (plain dates). Each change asks the API again from the first page.
- **Table,** one row per `InboundBoardRow`: expected receipt number, goods receipt number, supplier (code and name), expected arrival date, supplier document, vehicle, lines, declared units, stage chip. A missing value is a dash.
- **Stage chip:** a constant map from each of the six stages to a DESIGN category tone (at most five tones on the screen, so two stages share one). The word comes from the catalogue key `purchasing.stage.<key>`. A key with no word shows the key.
- **Paging** is a cursor, with **Load more**, exactly as the stock explorer.
- **Row action:** the row's number is a button that calls the prop `onOpenRow(row)`. The host decides where it goes (the receiving screen, PUR-T01b).
- **States:** loading, empty ("No inbound documents match."), failed.
- **Dates:** the expected arrival date is a business date, shown as given (rule 4).

## Files

| File | What |
| --- | --- |
| `core/purchasing/ui/purchasing-read-api.ts` | Port: `interface PurchasingReadApi { inboundBoard(query: InboundBoardQuery): Promise<InboundBoardPage> }` |
| `core/purchasing/ui/memory-purchasing-read-api.ts` | `MemoryPurchasingReadApi`: sample rows, filters, cursor paging through the shared `memoryPage` helper |
| `core/purchasing/ui/purchasing-sample.ts` | About 55 rows over 3 suppliers and all six stages; a few rows with no expected receipt; some with null vehicle |
| `core/purchasing/ui/inbound-board.tsx` (+ filters and table files if a file nears the limits) | `InboundBoard({ api, onOpenRow })` |
| `core/purchasing/ui/index.ts` | Exports `InboundBoard`, its props type, `PurchasingReadApi`, `MemoryPurchasingReadApi` |
| `core/purchasing/README.md` | Add a short glossary: purchase order, expected receipt (packing list, ASN), goods receipt note, handling unit, stage. And one troubleshooting row |
| `platform/ui/src/i18n/en.ts` | One `purchasing.*` block, kept together, right after the last `inventory.*` key. Check `catalog.spec.ts` for the rules first |
| `products/loomtiq/apps/web/src/modules/purchasing/inbound-board.spec.tsx` | The tests below. Don't touch `registry.ts`, `routes.tsx` or any other web file |

### Sample data (neutral, rule 8)

Suppliers `SUP-001 First Supplier`, `SUP-002 Second Supplier`, `SUP-003 Third Supplier`. Vehicle references like `VEH-0001`. No currency, no industry word, no country, no client or system name.

## Acceptance criteria and checks

Name each test after its case (`PUR-T01 TC1`).

- **AC1** The generator made the module.
  - **TC1** (manual) `core/purchasing` and `core/purchasing/ui` exist with the tags of `core/inventory` and `core/inventory/ui`; no generated file was edited by hand; `nx show project core-purchasing` and `core-purchasing-ui` work; the dry-run file list is in the report.
- **AC2** Rows can be found.
  - **TC2** (spec) The first page shows 50 rows; Load more shows the rest and then disappears.
  - **TC3** (spec) Filtering by stage, then by supplier, shows only matching rows. A date range with no rows shows "No inbound documents match."
- **AC3** Values are honest.
  - **TC4** (spec) A row with a null vehicle shows a dash. A row with no expected receipt number shows its goods receipt number. A stage key the catalogue has no word for shows the key and the screen does not fail.
- **AC4** Opening a row.
  - **TC5** (spec) Activating a row's number calls `onOpenRow` once with that row; the number is a button with an accessible name.
- **AC5** Failures are visible.
  - **TC6** (spec) An API whose `inboundBoard()` throws shows the error state with Retry.
- **AC6** The screen is accessible.
  - **TC7** (spec) `axe.run` finds no violations in the light and the dark scheme (copy T04 TC5 of `platform/ui/src/shell/choose-branch-page.spec.tsx`).
- **AC7** Core stays neutral.
  - **TC8** (manual) The purchasing word check prints nothing: `git grep -n -i -w -E "apparel|fabric|garment|shade|dye|four.point|yarn|roll|rolls|cone|erp|textile|paint|paints" -- core/purchasing`.
- **AC8** Checks pass, run light:
  - `nx run core-purchasing:lint` and `:typecheck`; delete `core/purchasing/dist`, then `nx run core-purchasing:build --skip-nx-cache` (the server build excludes `ui/`, so this proves the skeleton);
  - `pnpm exec nx run loomtiq-web:typecheck` (it typechecks the ui code through the spec; no web build is required, because nothing registers the screen yet);
  - in `platform/ui`: `pnpm exec vitest run src/i18n/catalog.spec.ts`;
  - in `products/loomtiq/apps/web`: `pnpm exec vitest run src/modules/purchasing/inbound-board.spec.tsx` (only this file);
  - `node tools/readability/check-baselines.mjs` and `pnpm readability:knip-jscpd` once at the end.

## Out of scope

Stories (Q13). The HTTP client and endpoints. Registering the page in the web app. Purchase order screens. The receiving screen and everything with GRN commands (PUR-T01b). Dock slots, vehicle tracking, ETA. "Upload packing list" and "New expected receipt" buttons. The inbound summary tiles. Any change to `platform/ui` other than the `en.ts` block, and any change to the contract.

=====
