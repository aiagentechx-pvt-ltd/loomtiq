# INV-T37: The storekeeper home and the stock explorer look like their mockups, as far as today's reads allow

Drafted by the planner's assistant (4 Dec 2026). **Status: draft; waits for SP-T02 merged and SP-T03 merged.** (`ls design/tasks/inventory` and `git grep INV-T37 -- design` found the id free; the last one in use is INV-T36.) No contract change.

Plain words: the owner said the built warehouse screens do not match `design/screens/`. This task fixes the differences that need no new data on the **stock explorer** (`INV-Stock.dc.html`). What needs new reads or a pack is listed under "Not in this task".

| Field | Value |
| --- | --- |
| Module | `core/inventory/ui/`. Allowed paths outside it: the `inventory.*` block in `platform/ui/src/i18n/en.ts` and the two web specs `products/loomtiq/apps/web/src/modules/inventory/stock-explorer.spec.tsx` and `storekeeper-home.spec.tsx`. Do not touch `registry.ts` or `layout.tsx`: SP-T03 owns them |
| Goal | A storekeeper finds stock in the design's card, with labelled filters and an empty state that says whether nothing exists or nothing matches. (The home gets its subtitle from SP-T03 and needs nothing else here) |
| Contract | None changed. Reads `stockSummary`, `stockStateLabels`, `stock` and the `StockLine` type from `core/contracts/src/inventory-read.ts` as merged |
| Generator | None |
| Copy this | `PlanTableCard` from SP-T02. For the filtered empty state: `platform/ui/src/components/list.tsx` lines 69-75 |
| Depends on | **waits for SP-T02 merged** (`PlanTableCard`, header colour) and **SP-T03 merged** (the subtitles) |
| Size | Medium: about 280 changed lines including tests. **Stop rule: if the diff passes 350 lines, stop and tell the planner.** |

Read `platform/ui/DESIGN.md` first. Use `@loomtiq/ui` only (rule 9). Read `core/inventory/AGENTS.md`. Words are catalogue keys (rule 8: no industry, country or client word in `core/`).

## The storekeeper home

1. **Nothing to build in this task.** The home keeps its state tiles and its loading, failed and empty states. Its subtitle comes from SP-T03 (`inventory.home.subtitle`). The mockup's heading is a greeting with the person's name. The name is already in the session (`session.menu.user.displayName ?? loginId`), so no read is missing; but the host frame takes a title key and no variables, so a name in the title is a later host change (see the README). Do not draw a second heading in the body.

## The stock explorer

1. **Page frame and subtitle: nothing to build.** The host draws the title and the subtitle `inventory.subtitle` (SP-T03). `StockExplorer` draws no `PageFrame`.
2. **The card.** Put the filters in the `toolbar` slot of `PlanTableCard` (SP-T02), `StockTable` inside it, and `LoadMore` in the `footer` slot. Name the scroll region with `t('inventory.title')`. Loading, failed and empty states render inside the card's body.
3. **Visible labels and the filtered empty state.** The same two defects as the inbound board, in the same file family: the Location, Status and State selects in `stock-filters.tsx` have `aria-label` only (the search field already has a visible label), and `stock-explorer.tsx` shows `nothing-yet` even when filters are set. Fix both the way PUR-T01c does: `LookupSelect` with `labelKey` and `filter`, narrowing the status value with a type guard over `stockStatuses` (R14); and `EmptyState kind="no-match" titleKey="inventory.empty" actionKey="list.clearFilters"` when any filter is set, `nothing-yet` with a new key `inventory.empty.nothingYet` ("No stock yet.") when none is. `inventory.empty` ("No stock matches.") stays for the filtered case, so INV-T09 TC3 still passes.
4. **The detail drawer** (640 px, `EntityDrawer`) stays as it is. Its two small tables inherit the new header colour from SP-T02.

## Not in this task, and why

- **A shade column or a group-by-shade view** (the mockup's "Group: item → lot → shade" and its Shade column). "Shade" is an industry word; core code must not contain it (rule 8, and the word check below). The value exists as a lot attribute (`StockLine.lot.attributes`, `StockAttribute { code, value, unit?, source }`), so a column is possible, but which attribute code to show, and its heading, are data the apparel pack should name. That needs a pack setting (bucket B) and an apparel edition module or a generic "chosen lot attribute" column. Later (planner, 4 Dec): pack data plus an edition setting. Not built here.
- **Task lists and counts on the home** (Putaway tasks, Picks to issue, Transfers to approve, Cycle counts, the "Next up" table, "Watch out" alerts): no read serves them. Later, with their own contracts.
- **The "Store stock by state" stacked bar** on the home: later (planner, 4 Dec): it needs a kit component first.
- **Scan to look up**, **Save view**, **Export**, **Move / Put on hold / Adjust / Reprint label** in the item view, the **Store** switch, **Group by**, the held-for and age columns: no contract or no screen behind them yet.

## Acceptance criteria and checks

Name each test after its case (`INV-T37 TC1`), in `products/loomtiq/apps/web/src/modules/inventory/storekeeper-home.spec.tsx` and `stock-explorer.spec.tsx`. The existing INV-T09 and INV-T10 tests must still pass; fix a selector only where the markup moved, never an assertion.

- **AC1** The explorer's card.
  - **TC1** The table sits in a named region inside the card, with Load more in the same card.
- **AC2** Labels and empty state.
  - **TC2** Location, Status and State each have a visible label and the same accessible name as before.
  - **TC3** With no filter and no stock, the screen says "No stock yet."; with a status filter that matches nothing it says "No stock matches." and offers Clear filters, which restores the list.
- **AC3** Accessible and neutral.
  - **TC4** `axe.run` finds no violations on the explorer in light and dark.
  - **TC5** (manual) The word check prints nothing: `git grep -n -i -w -E "apparel|fabric|garment|shade|dye|four.point|yarn|roll|rolls|cone|erp|textile|paint|paints" -- core/inventory/ui`.
- **AC4** Checks pass, run light and one at a time:
  - `nx run core-inventory:lint` and `:typecheck` (and the `ui` project's if it has its own); `pnpm exec nx run loomtiq-web:typecheck`;
  - in `platform/ui`: `pnpm exec vitest run src/i18n/catalog.spec.ts`;
  - in `products/loomtiq/apps/web`: `pnpm exec vitest run src/modules/inventory/stock-explorer.spec.tsx src/modules/inventory/storekeeper-home.spec.tsx src/modules/slice-pages.spec.tsx`;
  - `node tools/readability/check-baselines.mjs` and `pnpm readability:knip-jscpd` once at the end.
  - Compare both screens with their mockups at 1440 px in light and dark, and say what still differs.

## Out of scope

Everything under "Not in this task". Stories (Q13). A greeting or the person's name in the page title, and a branch clock or time-of-day greeting. Any change to a contract, to `platform/ui` other than the `en.ts` block, or to a web file other than the two specs (not `registry.ts`, not `layout.tsx`). The movement, allocation and MIS screens.

=====
