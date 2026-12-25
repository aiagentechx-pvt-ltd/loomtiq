# Lane D: Stock pages

Folders: `core/inventory`. Tasks are listed in the order they are built. The plan, the rules for every task and what waits for the owner are in [the mockup flows plan](../../mockup-flows-plan.md).

## D1: Reasons for holding, adjusting and scrapping stock

- **Tag:** Phase 1. **Covers:** INV-Stock, INV-Movements, MOB-Lookup.
- **Module:** core/inventory, with its pack data
- **Goal:** The reasons a storekeeper can choose come from the pack and can be read by the web and the handheld.
- **Contract:** Small: a new `core/contracts/src/inventory-movement-reasons.ts`, in its own pull request first.
- **Generator:** None
- **Files:** new `domain/movement-reasons-pack.ts`, `application/read-movement-reasons.ts`, `api/inventory.controller.ts`; the host's `pack-source.ts`; `packs/industry/*/inventory/movement-reasons.json`
- **Copy this:** The label reprint reasons: `core/labelling/pack/label-reprint-reasons-topic.ts` and its read
- **Depends on:** nothing in this plan
- **Out of scope:** Making the posting refuse unknown reasons. The schema is core; the data file goes in both `packs/industry/apparel` and `packs/industry/paints` with its words in `i18n/en.json` and a CHANGELOG line. No industry word in `core/`.
- **Size:** S, about 250 lines
- **Review:** Usual review.

Acceptance tests:

1. **TC1** The read gives the reasons per purpose (hold, adjust, scrap) with their words.
2. **TC2** A pack without the topic gives empty lists, and nothing else changes.
3. **TC3** A repeated code, or the reserved code `awaiting_qc`, is refused by the pack check.
4. **TC4** A posting with any other reason code still works as today.
5. **TC5** `pnpm packs:check` passes for both packs.

## D2: Stock page: move, hold, release and adjust a line

- **Tag:** Phase 1. **Covers:** INV-Stock; P15 by hand.
- **Module:** core/inventory (ui)
- **Goal:** From a selected stock line, a storekeeper moves it, puts it on hold, releases its hold or adjusts it.
- **Contract:** None. The transfer, status-change and adjustment commands exist.
- **Generator:** None
- **Files:** `ui/stock-line-actions.tsx`, new `ui/move-stock-dialog.tsx`, `ui/hold-stock-dialog.tsx`, `ui/adjust-stock-dialog.tsx`, stories, catalogue keys `inventory.detail.*`
- **Copy this:** `ui/use-put-away.ts` and `ui/place-rule-dialog.tsx`
- **Depends on:** D1
- **Out of scope:** Approval of an adjustment (waits for approvals), moving many lines at once. The commands do not change.
- **Size:** M, up to 400 lines
- **Review:** **RBP reads it before it is merged**, after an independent stock review: it moves stock.

Acceptance tests:

1. **TC1** Moving asks for a place and a quantity, and moves a line in a handling unit as the whole unit.
2. **TC2** A place whose zone does not take the stock shows the server's refusal and keeps the form.
3. **TC3** Putting available stock on hold asks for a reason from the pack.
4. **TC4** Stock that waits for quality cannot be released here: the action opens the inspection request.
5. **TC5** Adjusting takes the counted quantity, shows the difference, and asks for a reason.
6. **TC6** Each action needs its own permission, and a lost answer sent again posts once.
7. **TC7** After the action the line and its history show the new state.

## D3: Movements page: start a transfer, a return, a scrap or an adjustment

- **Tag:** Phase 1. **Covers:** INV-Movements.
- **Module:** core/inventory (ui)
- **Goal:** The movements page starts the movements that need no approval, and shows what was posted.
- **Contract:** None. The commands exist.
- **Generator:** None
- **Files:** `ui/movement-list.tsx`, new `ui/new-movement-menu.tsx` and its forms (reuse the dialogs of D2), `apps/web/src/modules/inventory/movements-page.tsx`, catalogue keys `inventory.movementList.*`
- **Copy this:** The dialogs of D2
- **Depends on:** D2
- **Out of scope:** Drafts and approvals.
- **Size:** M, up to 400 lines
- **Review:** **RBP reads it before it is merged**, after an independent stock review: it moves stock.

Acceptance tests:

1. **TC1** Bin transfer, Return from production, Disposal and Adjustment each open a form that finds the stock by scan or search.
2. **TC2** "Cycle count" opens the counts page.
3. **TC3** "Buyer-order transfer" and "Needs my approval" are turned off with their reasons.
4. **TC4** The list can be filtered by type and by date, and the address keeps the filter.
5. **TC5** After a posting the new movement is at the top.
6. **TC6** The page is compared with `design/screens/INV-Movements.dc.html` in a side-by-side picture.

## D7: Storekeeper home: scan box, next up and capacity warning

- **Tag:** Phase 1. **Covers:** INV-Overview.
- **Module:** core/inventory (ui)
- **Goal:** The home page finds anything by scan, lists the next work in order and warns when a zone fills up.
- **Contract:** None. The scan, put-away queue, material request, count and place rule reads exist.
- **Generator:** None
- **Files:** `ui/storekeeper-home.tsx`, `ui/home-slot-cards.tsx`, `ui/watch-out-card.tsx`, `ui/use-home-work.ts`, stories, catalogue keys `inventory.home.*`
- **Copy this:** `ui/home-work-tiles.tsx`
- **Depends on:** D3
- **Out of scope:** Assigning work, transfers to approve (both wait).
- **Size:** M, up to 400 lines
- **Review:** Usual review.

Acceptance tests:

1. **TC1** Scanning a unit, lot, item or place opens its page; an unknown code says so.
2. **TC2** "Next up" lists requests by needed-by date, put-away by age and open counts, with a link to do each.
3. **TC3** The tabs filter the list by kind of work.
4. **TC4** A place above 85 percent of its capacity is named; places without a capacity are not counted.
5. **TC5** "Assigned" shows a dash with its reason, because there are no tasks yet.
6. **TC6** A read that fails does not hide the others.

## D4: Stock grouped by item and lot, or by place

- **Tag:** Mockup. **Covers:** INV-Stock.
- **Module:** core/inventory
- **Goal:** The server gives stock in groups with exact totals, so that a page never adds up only what it has loaded.
- **Contract:** New `core/contracts/src/inventory-stock-groups.ts`, and a `lotId` filter on the stock list query, in their own pull request first.
- **Generator:** None
- **Files:** `application/read-stock-groups.ts`, `infra/stock-group-queries.ts`, `api/inventory.controller.ts`
- **Copy this:** `application/read-stock-totals.ts` and `infra/stock-totals-queries.ts`
- **Depends on:** D7
- **Out of scope:** Grouping by buyer order (stock is not kept by order yet).
- **Size:** S, about 300 lines
- **Review:** Usual review.

Acceptance tests:

1. **TC1** Grouped by item then lot, each group gives its quantity per unit, its packages and its split by state.
2. **TC2** Grouped by place, the same.
3. **TC3** Quantities in different units are never added together.
4. **TC4** The filters of the stock list apply, and groups are paged.
5. **TC5** The totals equal the sum of the lines, on a seeded branch.
6. **TC6** One grouped statement per page.
7. **TC7** The stock list can be filtered by one lot.

## D5: Stock page: grouping, export and saved views

- **Tag:** Mockup. **Covers:** INV-Stock.
- **Module:** core/inventory (ui)
- **Goal:** A storekeeper groups the stock, saves the view and exports it.
- **Contract:** From D4.
- **Generator:** None
- **Files:** `ui/stock-explorer.tsx`, `stock-header-actions.tsx`, `stock-filters.tsx`, `stock-table.tsx`, stories
- **Copy this:** Saved views of the kit (`platform/ui/src/list.tsx` and its story) and the export of `apps/web/src/modules/overview/executive-export.ts`
- **Depends on:** D4, D3
- **Out of scope:** Excel files, sharing a view.
- **Size:** M, up to 400 lines
- **Review:** Usual review.

Acceptance tests:

1. **TC1** The grouping choice shows groups that open into their lines.
2. **TC2** Export gives a CSV of every line that matches the filters, not only the page, and stops with a message above its limit.
3. **TC3** A text that starts with =, +, - or @ is not run as a formula by a spreadsheet.
4. **TC4** A saved view keeps filters and grouping for that person.
5. **TC5** Without a grouping the page looks as today.

## D6: Allocation board: who holds the stock, and release it

- **Tag:** Mockup. **Covers:** INV-Allocation.
- **Module:** core/inventory
- **Goal:** The board shows which requests hold the stock of a line, and a planner can release a hold.
- **Contract:** New fields in `core/contracts/src/inventory-allocation-board.ts`, in their own pull request first.
- **Generator:** None
- **Files:** `application/read-allocation-holds.ts`, `infra/allocation-board-queries.ts`, `api/allocation.controller.ts`, `ui/allocation-holds-slot.tsx`, `ui/allocation-board-table.tsx`
- **Copy this:** `application/release-reservations.ts` (the command exists) and `infra/allocation-board-queries.ts`
- **Depends on:** D5
- **Out of scope:** Messages, moving a hold from one request to another in one step.
- **Size:** M, up to 400 lines
- **Review:** **RBP reads it before it is merged**, after an independent stock review: it frees held stock.

Acceptance tests:

1. **TC1** For a short line the board lists the holders: request, needed by, quantity and who allocated.
2. **TC2** Releasing asks to confirm and frees exactly that hold; the board shows the new availability.
3. **TC3** Without the release permission the button is turned off with its reason.
4. **TC4** The policy column shows the name of the allocation policy that was used.
5. **TC5** "Ask the holder" stays turned off with its reason.
