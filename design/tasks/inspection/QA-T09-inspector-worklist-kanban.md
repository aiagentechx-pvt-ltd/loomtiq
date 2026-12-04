# QA-T09: The inspector worklist is a kanban of four columns, by request state

Drafted by the planner's assistant (4 Dec 2026). **Status: draft; waits for SP-T03 merged.** No contract change and no dependency: it reads `WorklistQuery`, `WorklistRow` and `WorklistPage` exactly as merged in QA-T00. (Id check: `ls design/tasks/inspection design/tasks/quality` and `git grep QA-T09 -- design` found it free. The inspection tasks live in `design/tasks/inspection`; `design/tasks/quality` holds code-quality tasks, so this file is in the first.)

Plain words: an **inspection request** moves through states: requested, ready (the material is at the inspection place), in progress, awaiting decision. The mockup (`design/screens/INS-Worklist.dc.html`) shows the worklist as four columns, one per state, each with a count and a card per request. `design/quality-design.md` §10 (line 280) says the same: "kanban: requested, ready, in progress, awaiting decision". The built worklist is a row of state tabs above one table, so it does not match.

| Field | Value |
| --- | --- |
| Module | `core/quality/ui/`. Allowed paths outside it: the `quality.*` block in `platform/ui/src/i18n/en.ts`; `products/loomtiq/apps/web/src/modules/quality/inspector-worklist.spec.tsx`; and the three kanban CSS rules `.lq-kanban`, `.lq-kanban-column` and `.lq-kanban-card` in `platform/ui/src/theme/focus.css` (see "The layout"; the planner allowed them on 4 Dec). Do not touch `registry.ts` or `layout.tsx`: SP-T03 owns them |
| Goal | An inspector sees the worklist as the mockup draws it: four columns by state, each headed by its count, each card showing what they need to pick the next request, opening a request from its number |
| Contract | None changed. `worklistQuerySchema` (`state`, `kind`, `search`, `dueTo`, `inspectorId`, `pageSize`, `pageToken`), `worklistRowSchema` and `worklistPageSchema` (`rows`, `nextPageToken`, `countsByState`) in `core/contracts/src/quality-request.ts` |
| Generator | None |
| Copy this | The current `inspector-worklist.tsx` for the load pattern and `request-chips.tsx` for the flags |
| Depends on | **waits for SP-T03 merged** (the subtitle; nothing else) |
| Size | Medium to large: about 400 changed lines including tests and the rewritten spec. **Stop rule: if the diff passes 500 lines, stop and tell the planner.** |

Read `platform/ui/DESIGN.md` first. Use `@loomtiq/ui` only (rule 9). Read `core/quality/AGENTS.md`. Words are catalogue keys; industry words (a test name, "rolls") never go in `core/` (rule 8): kinds and states come from the contract's keys, as today.

## What the screen does

- **Four columns**, in this order, one per state: `requested`, `ready`, `in_progress`, `awaiting_decision`. The heading is the existing `quality.state.<state>` word. Next to it, the column's count from `countsByState` (a chip). An unknown count shows no chip, never a zero.
- **One read per column.** The worklist read takes a single `state`, and a page holds 50 rows of mixed states, so one query cannot fill four columns. Each column is its own small component with its own `usePagedLoad`, asking `api.worklist({ state, pageSize: 20, ...filters })`, with its own **Load more** at its foot. That is four reads in parallel when the screen opens or a filter changes; it is not a query in a loop (R23) because the four columns are four components, not an array walked in code. Say in the report if you think otherwise.
- **Counts.** `countsByState` ignores the `state` filter and follows the others, so any column's response carries all counts. Keep the latest one in the board and pass each column its own number.
- **Filters** stay: search, kind, due by. Keep `WorklistFilters`, with the labelled-field fix below. The state tabs (`state-tabs.tsx`) go: the columns are the states.
- **A card** shows: the request number as a button (calls `onOpenRequest(row)`), the flags from `RequestChips` (urgent, overdue, concession asked, no standard) beside it, the kind word, the item (code and name), the lot code and quantity (`quantityText`), the supplier name when there is one, the due date (a business date, shown as given; rule 4), and in the In progress column the inspector's name. A missing value is left out of the card, not drawn as a dash line. No Start or Decide button: starting an inspection and deciding are other screens (QA-T01b is the decision screen) and `onOpenRequest` is the single door.
- **States.** Loading, failed (with Retry) and empty are per column: a failed column does not hide the other three. A column with no rows shows a short quiet line, `quality.column.empty`. When every column is empty and a filter is set, show the kit's `no-match` empty state with `list.clearFilters` instead of four empty columns; with no filter, `nothing-yet` with the existing `quality.empty`.
- **The table goes.** `design/quality-design.md` shows no table alternative, so `worklist-table.tsx` and `state-tabs.tsx` are removed with their tests. Nothing else imports them (check with `git grep`). If the planner wants the table kept as a second view, that is a separate task.

## The page frame

Nothing to build. The host draws the title and, from SP-T03, the subtitle `quality.subtitle`. `InspectorWorklist` draws no `PageFrame` of its own.

## The layout

The kit has no kanban primitive. Add three small rules to `platform/ui/src/theme/focus.css`, using tokens and the existing variables only (no hex values, no `.ant-*`):
- `.lq-kanban`: a grid, `grid-template-columns: repeat(auto-fit, minmax(min(100%, 230px), 1fr))`, a 12px gap. (This is the mockup's own rule: four columns on desktop, wrapping on a tablet, one column on a phone.)
- `.lq-kanban-column`: a column on the page's quiet fill (`--lq-muted`), 8px radius, padding, a 8px gap between cards, `min-width: 0`.
- `.lq-kanban-card`: the surface fill, a 1px `--lq-border`, 8px radius, 12px padding, a 6px gap.
Each column is a `<section aria-labelledby>` with its heading as an `h3`. This is a change in `platform/ui` made inside a core task; keep it to those three rules and say so in the pull request.

## Fixes that come with it

- `worklist-filters.tsx`: the Kind select has an `aria-label` and no visible label. `DESIGN.md` line 36: fields have persistent labels. Use `LookupSelect` (from `@loomtiq/ui/form`) with `labelKey="quality.filter.kind"` and `filter`; narrow the value with a type guard over `inspectionKinds` (R14), not an `as`. The accessible name stays "Kind".
- Remove what your change leaves unused (R13): the table, the tabs, any `quality.column.*` key only they used. Keep a key another file still reads.

## Not in this task, and why

- **Test-type tabs** (All, 4-point, Shade, GSM, Shrinkage...): the row has `kind` (incoming, retest, ad hoc), not a test type. The test types come from standards and sampling plans, which the worklist read does not return. Needs a contract (bucket B).
- **My work / Team**: `inspectorId` is "the person who started the inspection", and the screen would need the signed-in person's id and a rule for "my work" before the inspection starts. Needs a decision (bucket B).
- **The four tiles** (Due today, Overdue, Awaiting decision, Median turnaround): no summary read exists. Needs a contract (bucket B).
- **"Request material to inspection zone"**: the `CreateInspectionRequest` command exists, but there is no web form for it. Its own task.
- Card details the row does not carry: "Cut in 2 days", pallet location, rolls inspected "8 / 12" and its progress bar, "Paused", "2 rolls failed", "with QA head since 26 h", sample counts.
- **Requests in `needs_standard`, `decided` or `cancelled`** have no column in the design, so they disappear from this screen. `needs_standard` matters: the design says such a request must be "visible, never silent" (`quality-design.md` line 52). **Decided by the planner (4 Dec):** when `countsByState` holds a `needs_standard` count above zero, show one `InlineAlert` (kit, info tone) above the board saying "{count} requests have no standard yet." It has no link, because there is no view to open. The count comes from `countsByState` of a response the board already has; it costs no extra read.

## Acceptance criteria and checks

Name each test after its case (`QA-T09 TC1`), in `products/loomtiq/apps/web/src/modules/quality/inspector-worklist.spec.tsx`. The old QA-T01 table and tab tests (`TC2`, `TC3`) describe the removed layout: rewrite them as the cases below; keep `TC4` to `TC6` in spirit (the chips and dash behaviour move to the card; opening and error stay), and keep their number in the new name only where the case is the same.

- **AC1** The board.
  - **TC1** The screen shows four columns headed Requested, Ready, In progress and Awaiting decision, in that order, each with the count the sample's `countsByState` gives, and and no heading of its own (the host draws it).
  - **TC2** Each request appears in the column of its state and in no other; a card shows its number, kind word, item, lot with quantity as received, supplier, due date, and flags as words. A missing supplier or due date is left out.
  - **TC3** The In progress card shows its inspector's name.
- **AC2** Paging and filters.
  - **TC4** A column with more requests than one page shows Load more at its foot; pressing it appends that column's next page only and leaves the other columns as they were; the button disappears at the end.
  - **TC5** Searching and the Kind filter narrow all four columns, and the counts follow the filters. The Kind filter has a visible label.
  - **TC6** With a filter that matches nothing, the screen shows the `no-match` empty state with Clear filters, which restores the board.
- **AC3** Opening a request.
  - **TC7** Activating a card's number calls `onOpenRequest` once with that row; the number is a button with an accessible name.
- **AC4** Failures are per column.
  - **TC8** If one state's read throws, that column shows the error with Retry and the other three still show their cards; Retry reloads only that column.
- **AC5** Nothing silent.
  - **TC9** When `countsByState` has `needs_standard: 3`, the alert "3 requests have no standard yet." shows; with zero or no entry it does not.
- **AC6** Accessible and neutral.
  - **TC10** `axe.run` finds no violations in the light and the dark scheme. Each column is a named region.
  - **TC11** (manual) The quality word check prints nothing new: `git grep -n -i -w -E "apparel|fabric|garment|shade|dye|four.point|yarn|roll|rolls|cone|erp|textile|paint|paints" -- core/quality/ui`.
- **AC7** Checks pass, run light and one at a time:
  - `nx run core-quality:lint` and `:typecheck`; `pnpm exec nx run loomtiq-web:typecheck`;
  - in `platform/ui`: `pnpm exec vitest run src/i18n/catalog.spec.ts src/theme/focus.spec.ts`;
  - in `products/loomtiq/apps/web`: `pnpm exec vitest run src/modules/quality/inspector-worklist.spec.tsx src/modules/slice-pages.spec.tsx`;
  - `node tools/readability/check-baselines.mjs` and `pnpm readability:knip-jscpd` once at the end.
  - Compare the board with `INS-Worklist.dc.html` at 1440 and 834 px in light and dark, and say what still differs.

## Out of scope

Everything under "Not in this task". The four-point capture, the decision screen, the standards screens. A table view. Stories (Q13). Drag and drop between columns (a column is a state; the state changes through commands elsewhere). Any change to a contract, to `platform/ui` other than the `en.ts` block and the three CSS rules, or to a web file other than the spec (not `registry.ts`, not `layout.tsx`).

=====
