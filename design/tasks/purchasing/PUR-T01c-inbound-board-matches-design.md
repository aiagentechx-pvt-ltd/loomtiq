# PUR-T01c: The inbound board looks like its mockup, as far as the current contract allows

Drafted by the planner's assistant (4 Dec 2026). **Status: draft; waits for SP-T02 merged and SP-T03 merged.** No contract change: this task uses `InboundBoardQuery` and `InboundBoardRow` exactly as they are in `core/contracts/src/purchasing-read.ts` today. Everything that needs the new fields (tiles, tabs, search, purchase order column, package words, receiving start time, late flag) is PUR-T00c (the contract, waits for the owner's approval), PUR-T07 (backend) and PUR-T01d (the screen's second half). Those are not this task.

Plain words: the owner compared the built **inbound board** with its mockup (`design/screens/GRN-Inbound.dc.html`) and said it does not match. A review found seven differences that need no new data. This task fixes those, and only those.

| Field | Value |
| --- | --- |
| Module | `core/purchasing/ui/`. Allowed paths outside it: the `purchasing.*` block in `platform/ui/src/i18n/en.ts`, and `products/loomtiq/apps/web/src/modules/purchasing/inbound-board.spec.tsx`. Do not touch `registry.ts` or `layout.tsx`: SP-T03 owns them |
| Goal | A receiving supervisor opens the inbound board and sees the mockup's frame: a title with a subtitle (from SP-T03), a card holding labelled filters, a table with the design's header and column order, honest stage colours and an empty state that says whether nothing exists or nothing matches |
| Contract | None changed. Reads `InboundBoardQuery`, `InboundBoardRow`, `inboundStages` (4 values) from PUR-T00 as merged |
| Generator | None |
| Copy this | `PlanTableCard` from SP-T02, used the way that task's spec shows. For the filtered empty state: `platform/ui/src/components/list.tsx` lines 69-75 |
| Depends on | **waits for SP-T02 merged** (the header colour and `PlanTableCard`) and **SP-T03 merged** (the subtitle) |
| Size | Medium: about 300 changed lines including tests. **Stop rule: if the diff passes 400 lines, stop and tell the planner.** |

Read `platform/ui/DESIGN.md` first. Use `@loomtiq/ui` only (rule 9): no `antd` import, no `.ant-*` style. Read `core/purchasing/AGENTS.md`.

## What changes

All visible words are catalogue keys in `platform/ui/src/i18n/en.ts`, kept together in the existing `purchasing.*` block (read `catalog.spec.ts` first).

1. **Page frame and subtitle: nothing to build.** The host frame draws the title and, once SP-T03 is merged, the subtitle `purchasing.subtitle`. `InboundBoard` draws no `PageFrame` of its own. Check in the browser that there is one heading and one subtitle above the card.
2. **The card.** Put the filters in the `toolbar` slot and the table in the card, with `LoadMore` in the `footer` slot of `PlanTableCard` (SP-T02). The scroll region's name is `t('purchasing.title')`. `InboundResults` keeps its loading, failed and empty branches; those render inside the card's body, below the toolbar.
3. **Visible filter labels.** `inbound-filters.tsx` uses the kit `Select` with an `aria-label` and no visible label (lines 38 and 46). `DESIGN.md` line 36: fields have persistent labels. Replace both with `LookupSelect` (from `@loomtiq/ui/form`) with `labelKey` (`purchasing.filter.supplier`, `purchasing.filter.stage`, which already exist) and `filter` set (drawn filled, as a filter field). Its `onChange` gives a plain `string`: narrow the stage with a small type guard over `inboundStages`, not an `as` (R14). The accessible names stay "Supplier" and "Stage", so the existing spec's lookups still work.
4. **The empty state.** `inbound-board.tsx` line 53 shows `nothing-yet` even when a filter is set. When any filter differs from `noInboundFilters`, show `<EmptyState kind="no-match" titleKey="purchasing.empty" actionKey="list.clearFilters" onAction=... />` where the action resets the filters. With no filter set and no rows, show `nothing-yet` with a new key `purchasing.empty.nothingYet` ("Nothing is expected yet."). `purchasing.empty` ("No inbound documents match.") is kept for the filtered case, so the existing PUR-T01 TC3 still passes.
5. **Stage chip tones.** `stage-chip.tsx` lines 5-10 map expected to `info`, unloading to `primary`. The mockup draws: Expected gray, Unloading blue, review amber, confirmed green. Change to `expected: 'neutral'`, `unloading: 'info'`; `in_review: 'warning'` and `confirmed: 'success'` already match. Check each against the kit's `ChipTone` meanings in `DESIGN.md` (Status and chips) and write what you checked. At most five tones on the screen.
6. **Column order.** The mockup's order is: ASN or packing list, supplier, purchase order, category, packages, ETA or arrived, stage, inspection, ERP sync, action. The row type has no purchase order, category, inspection or ERP field, so build the closest order the row allows: expected receipt (number, which is the button), supplier, supplier document, declared units, expected arrival, stage, goods receipt, vehicle, lines. Keep every column that exists today; change only the order, and the label of `purchasing.column.declaredUnits` only if you find it wrong. Keep the number as a button (`onOpenRow`). Missing values stay a dash. No new column.
7. **History.** The mockup has a "History" tab (confirmed receipts). With today's query a person already gets that by choosing Confirmed in the Stage filter, and an "Active" view (every stage but confirmed) needs the `stages` field of PUR-T00c. So **no tab strip is built here**; the three tabs (Active, Next 7 days, History) come with PUR-T01d. Say this in the report so the owner knows it is deliberate.

## Header actions: out of scope, and why

The mockup has "Upload packing list (Excel)" and "+ New ASN". Checked at drafting time:
- `saveExpectedReceiptSchema` exists in `core/contracts/src/purchasing-commands.ts`, and the server command exists (`core/purchasing/application/expected-receipt.ts`).
- There is no UI port method for it (`PurchasingApi` in `purchasing-read-api.ts` has none), no HTTP client method, and no web screen or form.
- There is no packing-list import contract and no import screen.

So neither button can do anything yet. Build neither, and draw no dead button. They need their own tasks (a form for the command; an import contract) after the planner decides.

## Acceptance criteria and checks

Name each test after its case (`PUR-T01c TC1`), in `products/loomtiq/apps/web/src/modules/purchasing/inbound-board.spec.tsx`. The existing `PUR-T01 TC2` to `TC6` tests must still pass; fix a selector only where the markup moved, never an assertion.

- **AC1** The card (the title and subtitle are checked in SP-T03).
  - **TC1** The table sits in a region named "Inbound" inside the card, and Load more is inside the same card.
- **AC2** Filters are labelled.
  - **TC3** The Supplier and Stage filters each have a visible label, and each is reachable by that name (`getByRole('combobox', { name: 'Stage' })` and the label's text is on the screen).
- **AC3** The empty state tells the truth.
  - **TC4** With no filter and no rows, the screen says "Nothing is expected yet." With a stage filter that matches nothing, it says "No inbound documents match." and offers Clear filters; pressing it restores the full list.
- **AC4** Stage colours.
  - **TC5** (spec) The tone for `expected` is `neutral` and for `unloading` is `info`; a stage key with no word still shows the key.
- **AC5** Column order.
  - **TC6** The header cells read, in order: Expected receipt, Supplier, Supplier document, Declared units, Expected arrival, Stage, Goods receipt, Vehicle, Lines. Activating a row's number still calls `onOpenRow` once.
- **AC6** Accessible and neutral.
  - **TC7** `axe.run` finds no violations in the light and the dark scheme (the existing PUR-T01 TC7 pattern).
  - **TC8** (manual) The purchasing word check prints nothing: `git grep -n -i -w -E "apparel|fabric|garment|shade|dye|four.point|yarn|roll|rolls|cone|erp|textile|paint|paints" -- core/purchasing`.
- **AC7** Checks pass, run light and one at a time:
  - `nx run core-purchasing:lint` and `:typecheck`; `pnpm exec nx run loomtiq-web:typecheck`;
  - in `platform/ui`: `pnpm exec vitest run src/i18n/catalog.spec.ts`;
  - in `products/loomtiq/apps/web`: `pnpm exec vitest run src/modules/purchasing/inbound-board.spec.tsx src/modules/slice-pages.spec.tsx` (the second opens the board route);
  - `node tools/readability/check-baselines.mjs` and `pnpm readability:knip-jscpd` once at the end.
  - Look at the board in the browser or Storybook at 1440 px, light and dark, beside `GRN-Inbound.dc.html`, and say what still differs. Say plainly what you did not check.

## Out of scope

The subtitle mechanism (SP-T03). Everything in PUR-T00c's list: tiles, tabs, search box, the purchase order and package columns, receiving start time, the late flag. The dock schedule, vehicle tracking and ETA, the ERP sync column and chips, the gate and put-away stages, weighbridge, sampling picks, the category filter, the inspection column. "Upload packing list" and "New ASN". A tab strip or History tab (item 7). Stories (Q13). The receiving screen. Any change to the contract, to `platform/ui` other than the `en.ts` block, or to any web file other than the spec (not `registry.ts`, not `layout.tsx`).

=====
