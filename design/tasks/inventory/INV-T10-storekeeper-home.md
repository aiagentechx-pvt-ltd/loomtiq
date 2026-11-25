# INV-T10: The storekeeper home, against the in-memory API

| Field | Value |
| --- | --- |
| Area | `platform/ui`: a new `KpiTile` component (with its spec and story) exported from the form entry; `core/inventory/ui/` (the home screen, the memory API's summary and ledger additions); the `inventory.*` block in `platform/ui/src/i18n/en.ts`; `products/loomtiq/apps/web/src/modules/inventory/storekeeper-home.spec.tsx` (new) |
| Goal | The storekeeper home (INV-01) as far as the core model and contract can serve it today: **store stock by state** as tiles, **per unit**. Built against the read contract and INV-T09's in-memory API, so it is ready before the backend exists |
| Contract | INV-T02: `stockSummarySchema` (`rows[{ stateKey, unit, quantity, stockLineCount }]`), `stockStateLabelsSchema`, `ledgerPageSchema`, `inventoryReadPaths`. Don't change it |
| Generator | None |
| Copy this | INV-T09's `core/inventory/ui/` (port, memory API, `StateChip`, loading and error states, its web spec); `platform/ui/src/components/feedback.tsx` and its spec for a small component with a story; `formatDecimal` in `platform/decimal` for grouping digits on a decimal string |
| Depends on | INV-T09, INV-T02 (both on `main`) |
| Size | Medium. About 450 lines including tests |

Read `platform/ui/DESIGN.md` first. The design is INV-01 "storekeeper home" in the approved screen design (its KPI tiles: a label, a large value, an optional small line below; the whole tile can be a link).

## What the approved screen design shows that this task leaves out

| Screen design | Why not now |
| --- | --- |
| Task counts and the task table; Start pick, Assign | No task model yet; pick and count are M3 ([inventory plan §4](README.md)) |
| Allocated and Issued as stock buckets | Reservations are M3; issued stock has left, so it's a flow, not a balance |
| One number per state | Units differ, so the summary is per unit: a tile shows one line per unit |

## Do

1. **`KpiTile` in `platform/ui`** (`runtime:web`, generic, no inventory words): props `label`, `value` (a string the caller has already formatted), optional `detail` (a short line below), optional `tone` (a palette tone name, shown as a dot like `StatusChip`'s), optional `href` or `onOpen` (then the whole tile is one link or button with an accessible name). Theme tokens only. A grid wrapper (`KpiTiles`) that lays tiles out with `auto-fit` and a minimum width, as the design does. A story and a spec (render, link name, keyboard). Export from `@loomtiq/ui/form` beside `StatusChip`. Check `platform/ui/src/stories/catalogue.spec.ts` for what a new story must satisfy.
2. **The port** gains `stockSummary({ locationId? })`, already in the contract. **Recent movements are not in this task:** the contract's `ledgerQuerySchema` asks for one stock key or one item, so it can't ask for "the branch's newest movements". That is a contract addition the planner makes with the read API (INV-T17); the home gets its recent-movements panel then.
3. **The memory API** answers `stockSummary` from its sample lines (sum per state and unit by adding decimal strings exactly: reuse `platform/decimal` if it has addition; never JavaScript numbers), and counts the lines.
4. **`StorekeeperHome({ api, onOpenState })`:** a tile per state, in the labels' `order`, using the label's words and tone; the tile's value is the state's quantity in its first unit, with the other units in `detail` (for example `120 PCS · 3 BOX`); a state with no stock is left out; a `stateKey` with no label shows the key. Choosing a tile calls `onOpenState(stateKey)` (the web app will open the stock explorer filtered to that state, in INV-T19). Loading, empty and failed states as INV-T09 has them.
5. Digits are grouped with `formatDecimal` (or the existing helper INV-T09 uses), never by converting to a number (rule 3).

## Acceptance criteria and checks

Name each test after its case (`INV-T10 TC1`) and the behaviour.

- **AC1** The tile is a reusable, accessible part of the kit.
  - **TC1** (`platform/ui` spec) A tile with `onOpen` is one button named by its label and value; Enter and click call it once. A tile without `href` or `onOpen` isn't focusable.
  - **TC2** The new story passes `catalogue.spec.ts`.
- **AC2** Stock by state is exact and per unit.
  - **TC3** (web spec, memory API) Two lines of `"1.25"` and `"2.50"` `MTR` in the same state show `3.75 MTR`; a state that also holds `PCS` shows the second unit in the tile's detail.
  - **TC4** Tiles follow the labels' `order`; an empty state has no tile; an unlabelled key shows the key.
  - **TC5** Choosing a tile calls `onOpenState` with its key.
- **AC3** Failures are visible.
  - **TC6** A summary read that throws shows the error state.
- **AC4** Core stays neutral: the INV-T09 word check (`git grep -n -i -w -E "apparel|fabric|garment|shade|dye|four.point|yarn|erp" -- core/inventory`) prints nothing.
- **AC5** Light checks: `ui` and `core-inventory` lint and typecheck; `loomtiq-web` typecheck; the new `ui` spec and `catalogue.spec.ts`; the new web spec alone; `node tools/readability/check-baselines.mjs`; `pnpm readability:knip-jscpd` once at the end.

## Out of scope

Recent movements (step 2; with INV-T17). Tasks, Allocated, Issued. The web route (INV-T19). Any change to the contract or to INV-T09's screen.
