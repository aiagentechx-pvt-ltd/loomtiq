# SP-T02: The table header colour and a card to hold a plan table

Drafted by the planner's assistant (4 Dec 2026). **Status: ready.** No contract change. The owner's decision that screens follow `design/screens/` is the reason for this task.

Plain words: every mockup table has a teal header row with white bold text, and sits in a white rounded card with its tabs, filters and pager. `platform/ui/DESIGN.md` documents the header colour as `--lq-table-header` (lines 211 and 289), but nothing defines it: `git grep lq-table-header -- platform/ui/src` finds nothing. And the screens built so far put a bare `<table className="lq-plan-table">` on the page with no card. This task defines the colour and the table header style, and adds one small card component the screens can use.

| Field | Value |
| --- | --- |
| Module | `platform/ui` (`src/theme/`, `src/components/patterns.tsx`, `src/form/entry.ts`) |
| Goal | A `.lq-plan-table` has the design's teal header with white 600-weight text in light and dark, passing `contrast.spec.ts`; and a screen can put a plan table, its filters and its Load more in one card without writing CSS |
| Contract | None |
| Generator | None |
| Copy this | For the colour: how `--lq-muted` flows from `palette.ts` through `extra.ts` into `focus.css`. For the card: `Stack` and `FormCard` in `src/components/patterns.tsx`, and the `.lq-list-card` rules in `focus.css` (line 110). For the spec: `src/components/states.spec.tsx` |
| Depends on | Nothing (SP-T01 is independent) |
| Size | Medium: about 250 changed lines including tests. **Stop rule: if the diff passes 350 lines, stop and tell the planner.** |

Read `platform/ui/DESIGN.md` first. Use `@loomtiq/ui` only (rule 9). This task is inside the kit, so it may use `antd` tokens and CSS where the kit already does, but no screen in `core/` is touched.

## Part 1: the colour and the header style

1. **Where the value lives.** `DESIGN.md` says every colour value lives in `src/theme/palette.ts` and nowhere else. Add two fields to `SchemeColours`: `tableHeader` (the fill) and `tableHeaderText` (the text on it). Give both schemes values.
   - Light: `tableHeader: '#00789B'` (DESIGN.md line 289). White text on it is about 5.0:1 (worked by hand at drafting time; you must print the real number, see "How it was checked").
   - Dark: the planner's default is `#0B5A70` (white on it is about 7.7:1 by hand). It is darker than the dark card surface `#192C30`, so the header still reads as a band. Keeping `#00789B` in dark would also pass; use it if `#0B5A70` looks wrong beside the dark surface, and say which you chose.
   - `tableHeaderText: '#FFFFFF'` in both schemes. Don't reuse `onInverse` (it is dark ink `#111F22` in the dark scheme) or `--lq-chrome-text-active` (it belongs to the chrome regions).
2. **The variables.** In `src/theme/extra.ts`, `extraCssVariables` emits `--lq-table-header` and `--lq-table-header-text` next to `--lq-muted`. (The brief named only the first; the second is needed because the text colour must also be a variable. Say so in the pull request.)
3. **The style.** In `focus.css`, `.lq-plan-table thead th` (line 1319) changes to `background: var(--lq-table-header)`, `color: var(--lq-table-header-text)`, `font-weight: 600`. Keep its height and font size.
4. **How it was checked.** `contrast.spec.ts` must keep passing, and nothing in it is removed or weakened. It does not iterate this new pair (it walks the chrome colour sets), so the planner decided (4 Dec) to **add one pair**, "Table header text on its fill", for both schemes, using `contrastRatio` from `src/theme/contrast.ts`, next to the other `text(...)` pairs. Adding a check removes and reclassifies nothing. Write the two printed ratios in the report.
5. Check `theme.contract.spec.ts` and `theme-variables.spec.tsx`: if either lists the variables or the palette keys, add the new ones there. If `palette.spec.ts` enumerates `SchemeColours` keys, the same.
6. **DESIGN.md.** Lines 211 and 289 already document the variable. Update them to name both variables and the dark value. Say in line 211 that `.lq-plan-table` uses it.

**Who draws `.lq-plan-table`.** `git grep -l lq-plan-table -- core platform` finds only the components: `core/access/ui/plan-usage-screen.tsx`, `core/inventory/ui/attribute-section.tsx`, `ledger-section.tsx`, `stock-table.tsx`, `core/org/ui/cost-centre-screen.tsx`, `core/purchasing/ui/inbound-table.tsx`, `core/quality/ui/worklist-table.tsx`, and the rule itself in `platform/ui/src/theme/focus.css`. The specs and stories that render them don't contain the class name, so a second search is needed. Do it and list what you find in the report: the web specs `products/loomtiq/apps/web/src/modules/inventory/stock-explorer.spec.tsx` and `purchasing/inbound-board.spec.tsx`, `quality/inspector-worklist.spec.tsx`, the specs and stories for `PlanUsageScreen` and `CostCentreScreen` (`git grep -l -E "PlanUsageScreen|CostCentreScreen|StockExplorer|InboundBoard|InspectorWorklist" -- '*.spec.*' '*.stories.*'`). None of them should need an edit, because none asserts the header colour. Run the ones in `core/` and `platform/ui` that you find, one at a time, and say which you ran. Axe checks in them (`axe.run`) already cover contrast of the new header in light; look for one in dark too.

## Part 2: the card

**Decision, with the reasons.** `ListPage` (`platform/ui/src/list/list-page.tsx`) draws `.lq-list-card` around a grid with a page pager. It is not a fit for the screens that use a plain table with a cursor Load more, and screens are not migrated to it. But the card itself is just CSS: `.lq-list-card` (white surface, 1px border, 16px radius, `overflow: hidden`) with child rules for tabs, toolbar and grid. Reuse that class; add a small exported component so each screen does not repeat the markup.

Two traps in reusing the class as is:
- `.lq-list-card` has `overflow: hidden`, so a wide table (the inbound board has nine columns) would be clipped, not scrolled. The table needs its own horizontal scroll region inside the card.
- That scroll region must be keyboard-focusable and named, or axe reports `scrollable-region-focusable`. Give it `role="region"`, an `aria-label` the screen passes, and `tabIndex={0}`.

The component, in `src/components/patterns.tsx` next to `Stack` and `FormCard`, exported from `src/form/entry.ts` (so screens import it from `@loomtiq/ui/form`):

`PlanTableCard({ label, toolbar, footer, children })`
- `label: string` the accessible name of the scroll region (a screen passes its translated title).
- `toolbar?: ReactNode` goes above the table, padded (filters, tabs, a search field).
- `footer?: ReactNode` goes below the table (the screen's `LoadMore`).
- `children` is the table, inside the scroll region.
- Output: `<div className="lq-list-card">`, then the toolbar, then `<div className="lq-plan-table-scroll" role="region" aria-label tabIndex=0>`, then the footer. The component draws nothing for a missing slot.

CSS in `focus.css`, next to the `.lq-list-card` rules: `.lq-list-card > .lq-card-toolbar` (padding, as the list toolbar), `.lq-plan-table-scroll` (`overflow-x: auto`, top border in `--lq-border`), `.lq-list-card > .lq-card-footer` (padding, top border). The table inside has no outer border of its own (the card draws it). Keep it minimal: no new tokens, no hex values.

Do not add the component to any screen in this task. PUR-T01c and INV-T37 use it.

## Acceptance criteria and checks

Name each test after its case (`SP-T02 TC1`).

- **AC1** The header colour.
  - **TC1** (spec, `palette.spec.ts` or `theme.contract.spec.ts`, whichever fits) `extraCssVariables('light', 'compact')` has `--lq-table-header` equal to `#00789B` and `--lq-table-header-text` equal to `#FFFFFF`; the dark scheme has its own values; both variables exist in all three densities.
  - **TC2** (spec, `contrast.spec.ts`) `contrastRatio(headerText, header)` is at least 4.5 in both schemes (the added pair; decided by the planner). Every existing pair still passes unchanged.
  - **TC3** (spec, `focus.spec.ts`, the existing CSS-text tests as the pattern) `.lq-plan-table thead th` reads `--lq-table-header` and `--lq-table-header-text` and has weight 600, and no hex value was added to `focus.css`.
- **AC2** The card.
  - **TC4** (spec) `PlanTableCard` renders the toolbar, the table and the footer in that order, inside an element with class `lq-list-card`; with no toolbar and no footer it renders neither.
  - **TC5** (spec) The scroll region has `role="region"`, the given name and `tabindex="0"`; `axe.run` finds no violations in light and in dark with a plan table and a Load more button inside (copy the `axe` test in `platform/ui/src/shell/choose-branch-page.spec.tsx`).
- **AC3** Nothing else moved.
  - **TC6** (manual) The specs found by the second search above that live in `core/` and `platform/ui` pass, and the Storybook stories of `PlanUsageScreen` and `CostCentreScreen` show a teal header in light and dark (say what you saw).
- **AC4** Checks pass, run light and one at a time:
  - in `platform/ui`: `pnpm exec vitest run src/theme src/components/patterns` (name your new spec file), then `src/i18n/catalog.spec.ts` if you added a key (you should not need to);
  - `nx run platform-ui:lint` and `:typecheck`; `node tools/readability/check-baselines.mjs`.

## Out of scope

Migrating any screen to the card or to `ListPage`. Sticky headers, sorting, row selection, density changes, zebra rows. A dark-mode redesign of tables. Stories for the new component (add one only if the kit's rule requires it). Any edit under `core/` or `products/`.

=====
