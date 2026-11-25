# INV-T09: The stock explorer screen, against an in-memory API

| Field | Value |
| --- | --- |
| Area | `core/inventory` (new, from the generator), `core/inventory/ui/` (the screen, the API port, the memory API); two allowed paths outside the module: the `inventory.*` block in `platform/ui/src/i18n/en.ts`, and `products/loomtiq/apps/web/src/modules/inventory/stock-explorer.spec.tsx` (new) |
| Goal | The stock explorer (INV-02): find stock lines, see one line's detail and its ledger history. Built against the read contract and an in-memory API, so it is ready before the backend exists |
| Contract | [INV-T02](INV-T02-read-contract.md), merged: `core/contracts/src/inventory-read.ts` (`StockLine`, `LedgerRow`, `StockStateLabel`, `StockQuery`, `LedgerQuery`, `StockPage`, `LedgerPage`). Don't change it. If it's wrong, stop and ask |
| Generator | The module generator from INV-T01, with `--tier core --name inventory`. `tools/workspace-plugin/generators.json` registers it as `@loomtiq/module`; find the exact `nx g` spelling from the plugin's `package.json` or README (INV-T01's `@loomtiq/workspace-plugin:module` may not match). Run it with `--dry-run` first and list every file it would write in your report |
| Copy this | `core/org/ui/branch-list.tsx` (the list, `ListPage` from `@loomtiq/ui/grid`, messages through `useMessages`); `core/org/ui/branch-api.ts` and `memory-branch-api.ts` (port and memory API); `products/loomtiq/apps/web/src/modules/master-data/branch-screen.spec.tsx` (screen tests). Don't copy from `hierarchy-screen.tsx` or `cost-centre-screen.tsx`: they are long and baselined |
| Depends on | INV-T01, INV-T02 (both on `main`) |
| Size | Medium. About 500 lines including tests |

Read `platform/ui/DESIGN.md` before building the screen, and `core/inventory/AGENTS.md` once the generator has written it.

## What the screen does

- **Filters:** search (item code or name), location, status (`stockStatuses` from the contract) and state (from the state labels). Each change asks the API again from the first page.
- **Table,** one row per stock line: item, variant, location (code), state, on hand, lot, handling unit, last movement.
- **Paging is a cursor:** the contract pages with `nextPageToken`. `ListPage` and the grid's server-row adapter page by offset, so don't adapt the grid. Use whichever of these fits with no change to `platform/ui`: `ListPage` given all rows loaded so far, or a plain table as `core/org` uses. Below the table, a **Load more** button asks for the next page and appends it. It is hidden when `nextPageToken` is `null`.
- **Detail:** choosing a row opens the line's detail (use `EntityDrawer` from `@loomtiq/ui` if it fits, otherwise a side panel). It shows the line's fields, the lot and handling unit with each attribute's code, value, unit and **source** (supplier or measured), and the ledger for that stock key (`ledger({ stockKeyId })`, newest first, with Load more).
- **States:** loading, empty ("no stock matches") and failed (the API threw), using `LoadingState`, `EmptyState` and `ErrorState`.

### How values are shown

- **State chip:** the state's label and tone come from `stockStateLabels()`. `StatusChip` takes a semantic `ChipTone`, and only its `dot` takes a palette tone, so render `<StatusChip tone="neutral" dot={label.tone}>{label.label}</StatusChip>` (from `@loomtiq/ui/form`). A `stateKey` with no label shows the key itself with no dot. Don't change `platform/ui` and don't cast.
- **Quantities** are shown as the decimal string and the unit code, exactly as received (`12.500 MTR`). Never pass them through `Number()`, `parseFloat` or arithmetic (rule 3). If `platform/quantity` already exports a display formatter, use it (R10); don't write one there.
- **Instants** (`lastMovementAt`, `postedAt`) through `formatBranchDateTime`; **business dates** (`businessDate`) shown as given (rule 4).
- `null` values (`variant`, `lot`, `handlingUnit`, `segment`, `statusReason`, `reserved`, `availableToPromise`) show a dash, never "0".

## Files

| File | What |
| --- | --- |
| `core/inventory/ui/inventory-read-api.ts` | The port: `interface InventoryReadApi { stockStateLabels(); stock(query: StockQuery); stockLine(stockKeyId); ledger(query: LedgerQuery) }`, returning the contract's types |
| `core/inventory/ui/memory-inventory-read-api.ts` | `MemoryInventoryReadApi`: sample data, filters, cursor paging (page token = next offset as a string is fine) |
| `core/inventory/ui/stock-explorer.tsx` | The screen: `StockExplorer({ api })`. Split into small files (table, filters, detail, ledger) if a file or function nears the readability limits |
| `core/inventory/ui/index.ts` | Exports `StockExplorer`, its props type, `InventoryReadApi`, `MemoryInventoryReadApi` |
| `platform/ui/src/i18n/en.ts` | One `inventory.*` block of keys, kept together. Check `platform/ui/src/i18n/catalog.spec.ts` for the key rules first |
| `products/loomtiq/apps/web/src/modules/inventory/stock-explorer.spec.tsx` | The tests below. Don't touch `registry.ts`, `routes.tsx` or any other web file (that is INV-T19) |

### Sample data (no industry words, rule 8)

`core` must not know any industry. The memory API's sample data uses neutral words only:

- About 60 stock lines (so paging is exercised at the default page size of 50), over 3 locations and all four statuses.
- Handling-unit types `roll` and `pallet`; lot and handling-unit attributes such as `length` (with a unit), `width` (with a unit) and `grade`, each with `source` `supplier` or `measured`. At least one line where the same attribute has both a supplier and a measured value in different lines.
- State labels with neutral keys and words (for example `available` / "Available", `quality_pending` / "Quality pending", `quality_hold` / "On hold", `blocked` / "Blocked"), using the contract's tone names. The pack's real labels arrive with INV-T08.
- A few ledger rows per stock key, including one reversal (`reversalOf` set).
- Not allowed in `core/inventory`: apparel, fabric, garment, shade, dye, four-point, yarn, cone, a country, a client or an ERP name.

## Acceptance criteria and checks

Name each test after its case (`INV-T09 TC1`).

- **AC1** The generator made the module.
  - **TC1** `core/inventory` and `core/inventory/ui` exist with the tags of `core/org` and `core/org/ui`; no generated file was edited by hand; `nx show project` lists both.
- **AC2** Stock can be found.
  - **TC2** (spec) The first page shows 50 rows; Load more shows the rest and then disappears.
  - **TC3** (spec) Filtering by status, then by state, shows only matching rows; a search with no match shows the empty state.
- **AC3** Values are exact and honest.
  - **TC4** (spec) A line with on hand `"12.500"` `MTR` shows `12.500 MTR`; a line with `reserved: null` shows a dash, not 0.
  - **TC5** (spec) A `stateKey` with no label shows the key, and the screen doesn't fail.
- **AC4** The detail explains the line.
  - **TC6** (spec) Opening a line shows its attributes with their source, and its ledger rows newest first, including the reversal.
- **AC5** Failures are visible.
  - **TC7** (spec) An API whose `stock()` throws shows the error state.
- **AC6** Core stays neutral.
  - **TC8** `git grep -n -i -w -E "apparel|fabric|garment|shade|dye|four.point|yarn|erp" -- core/inventory` prints nothing (`-w`: whole words, so names such as `LedgerPage` don't match).
- **AC7** Checks pass, run light (another agent may be running integration tests on this machine):
  - lint and typecheck of the new projects and `ui`'s `en.ts` change (`nx run <project>:lint`, `:typecheck` where the target exists);
  - the one spec file only: `pnpm exec vitest run src/modules/inventory/stock-explorer.spec.tsx` in `products/loomtiq/apps/web` (not the whole `loomtiq-web` suite, and no build);
  - `node tools/readability/check-baselines.mjs` and `pnpm readability:knip-jscpd`: no baseline grows, and no new file is named in one. New code has zero readability violations.

## Out of scope

The HTTP client and the read endpoints (INV-T16, T17, T18). Registering the page in the web app (INV-T19). The storekeeper home (INV-T10). Actions in the approved screen design: Allocate, Move, Hold, Adjust, Save view, Export, Reprint label. Real pack labels (INV-T08). Any change to `platform/ui` other than the `en.ts` block, and any change to the contract. Stories, unless `DESIGN.md` requires one for a new screen.
