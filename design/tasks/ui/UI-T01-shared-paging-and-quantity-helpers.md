# UI-T01: Move the generic paging, loading and quantity helpers from `core/inventory/ui` into `platform/ui`

Drafted by the task-planner agent (30 Nov 2026). **Status: draft. Needs the tech lead's answer to Q14, because it touches two places.** **Planner (30 Nov): the answers in [PUR-T00](../purchasing/PUR-T00-purchase-order-and-expected-receipt-contract.md#planners-answers-30-nov-2026-binding-for-every-pur-and-qa-task) settle every open question and bind this task. "Draft" here means only "wait for the tasks named".**

**Why.** PUR-T01 and QA-T01 need exactly the helpers `core/inventory/ui` has: cursor paging with Load more, a load-once hook, a quantity text, a dash for a null, and an in-memory page helper. Another module may not import inventory's files (rule 6), and copies fail jscpd (R10).

| Field | Value |
| --- | --- |
| Module | `platform/ui` (add), plus one mechanical change in `core/inventory/ui` (switch imports, delete the moved files). **Q14: confirm this exception to "one module per task"** |
| Goal | The helpers live once, in `@loomtiq/ui/form`, and inventory uses them with no change in behaviour |
| Contract | None. The types are structural, so `platform/ui` imports nothing from `core` |
| Generator | None |
| Copy this | Move, don't rewrite: `core/inventory/ui/use-paged-load.ts`, `use-loaded.ts`, `load-more.tsx` (take its label from a `labelKey` prop, or a generic `list.loadMore` key; the text "Load more" stays), `format.ts` (`quantityText`, `groupedQuantityText`, `textOrDash`), and `pageOf` with `offsetOf` from `memory-inventory-read-api.ts` (renamed `memoryPage`, put beside a clear "for in-memory APIs and tests" comment). Export beside `KpiTile` from the form entry |
| Depends on | INV-T09 and INV-T10 merged |
| Size | Small to medium: about 250 changed lines, mostly moves. **Stop rule: over 350, stop** |

## Acceptance criteria and checks

- **AC1** The helpers moved with no behaviour change.
  - **TC1** (spec, `platform/ui`) Port each existing behaviour test: `usePagedLoad` appends a page and hides Load more at a null token; a failed first page gives `failed`; a stale response after a filter change is ignored; `memoryPage` returns the right slice and next token, and throws on a bad token naming it; `quantityText(null)` is a dash and `quantityText({ value: '12.500', unit: 'MTR' })` is `12.500 MTR`.
- **AC2** Inventory uses them.
  - **TC2** (spec) `stock-explorer.spec.tsx` and `storekeeper-home.spec.tsx` pass unchanged. `git grep -n "use-paged-load\|use-loaded\|load-more" -- core/inventory/ui` finds no file of that name left.
- **AC3** `platform/ui` stays free of `core`.
  - **TC3** (manual) The new files import nothing from `@loomtiq/contracts` or any `core/` package (the lint boundary rule passes).
- **AC4** Checks (light): `ui` lint and typecheck; the new spec and `catalog.spec.ts` alone (`ui`'s whole test target is skipped by the local gate, as AGENTS.md explains); `core-inventory:lint`, `:typecheck`; `loomtiq-web:typecheck`; the two inventory web specs alone; `node tools/readability/check-baselines.mjs`; `pnpm readability:knip-jscpd` (the jscpd run must now show no clone between `platform/ui` and `core/inventory/ui`).

## Out of scope

Any new component. Changing inventory's behaviour or wording. Stories.
