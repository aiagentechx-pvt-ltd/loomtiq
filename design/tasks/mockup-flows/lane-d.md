# Lane D: Stock pages

Tasks are listed in the order they are built. "After" holds real needs only: a task whose needs are merged can start, whatever stands above it. The rules for every task and what waits are in [the mockup flows plan](../../mockup-flows-plan.md). A test is named after its row, for example `#123 TC1 keeps a trimmed note`.

## ST1: Contract: reasons for holding stock, and a hold on a whole handling unit

- **Tag:** Phase 1. **Covers:** MOB-Lookup, INV-Stock; P15.
- **Module:** `core/contracts`
- **Goal:** The contract lists hold reasons, and has a command that holds or frees whole handling units.
- **Contract:** This task is the contract.
- **Generator:** none
- **Files:** `src/inventory-handling-unit-commands.ts`, `src/inventory-hold-reasons.ts` (new), `src/index.ts`, `tests/`
- **Copy this:** `transfer-handling-units` in the same file
- **After:** nothing in this plan
- **Out of scope:** Adjust and scrap reasons (W1).
- **Size:** about 140 lines
- **Review:** Usual review.

| AC  | Given                                          | When         | Then                                               | Test                          |
| --- | ---------------------------------------------- | ------------ | -------------------------------------------------- | ----------------------------- |
| AC1 | A hold of two units with a reason code         | It is parsed | Both units and the reason are kept                 | TC1 holds whole units         |
| AC2 | A unit listed twice                            | It is parsed | It is refused with the message for a repeated unit | TC2 refuses a repeated unit   |
| AC3 | A hold without a reason, or with `awaiting_qc` | It is parsed | It is refused, naming the reason                   | TC3 refuses a reserved reason |
| AC4 | A release                                      | It is parsed | It needs the units and takes no reason             | TC4 releases without a reason |

## ST2: The reasons for holding stock come from the pack

- **Tag:** Phase 1. **Covers:** P15.
- **Module:** `core/inventory`
- **Goal:** Inventory reads its hold reasons from a pack topic.
- **Contract:** ST1.
- **Generator:** `query` for the reasons
- **Files:** `domain/hold-reasons-pack.ts` (new), `domain/stock-states-pack.ts` (the topic joins `inventoryPackTopics`), `application/read-hold-reasons.ts` (new), `domain/index.ts`, `api/inventory.controller.ts`, `README.md`
- **Copy this:** `domain/stock-count-pack.ts`, and `core/labelling/pack/label-reprint-reasons-topic.ts` with its read for the shape of a reason
- **After:** ST1
- **Out of scope:** Refusing unknown reasons in the posting.
- **Size:** about 150 lines
- **Review:** Usual review.

| AC  | Given                                               | When                | Then                           | Test                                      |
| --- | --------------------------------------------------- | ------------------- | ------------------------------ | ----------------------------------------- |
| AC1 | A pack with hold reasons                            | They are read       | Each has its code and words    | TC1 reads the reasons                     |
| AC2 | A pack without the topic                            | They are read       | The list is empty              | TC2 reads an empty list without the topic |
| AC3 | A topic with a repeated code, or with `awaiting_qc` | The pack is checked | It is refused, naming the code | TC3 refuses a repeated or reserved code   |
| AC4 | A hold posted with a code the pack lacks            | It is sent          | It posts as today              | TC4 does not change the posting           |

## ST3: Pack data: hold reasons for apparel

- **Tag:** Phase 1. **Covers:** P15.
- **Module:** `packs/industry/apparel`
- **Goal:** The apparel pack names its hold reasons.
- **Contract:** None: the topic of ST2.
- **Generator:** none
- **Files:** `inventory/hold-reasons.json` (new), `i18n/en.json`, `CHANGELOG.md`, `pack.json` for the version
- **Copy this:** `labelling/label-reprint-reasons.json`
- **After:** ST2
- **Out of scope:** Any code. The reasons are examples until the client confirms them.
- **Size:** about 40 lines
- **Review:** Usual review.

| AC  | Given                                        | When                    | Then                       | Test                      |
| --- | -------------------------------------------- | ----------------------- | -------------------------- | ------------------------- |
| AC1 | The topic file with example reasons          | `pnpm packs:check` runs | It passes                  | TC1 passes the pack check |
| AC2 | A reason without its words in `i18n/en.json` | `pnpm packs:check` runs | It fails and names the key | TC2 names a missing word  |

## ST4: Pack data: hold reasons for paints

- **Tag:** Phase 1. **Covers:** P15.
- **Module:** `packs/industry/paints`
- **Goal:** The paints pack names its hold reasons.
- **Contract:** None: the topic of ST2.
- **Generator:** none
- **Files:** `inventory/hold-reasons.json` (new), `i18n/en.json`, `CHANGELOG.md`, `pack.json` for the version
- **Copy this:** `labelling/label-reprint-reasons.json`
- **After:** ST2
- **Out of scope:** Any code. The reasons are examples until the client confirms them.
- **Size:** about 40 lines
- **Review:** Usual review.

| AC  | Given                                        | When                    | Then                       | Test                      |
| --- | -------------------------------------------- | ----------------------- | -------------------------- | ------------------------- |
| AC1 | The topic file with example reasons          | `pnpm packs:check` runs | It passes                  | TC1 passes the pack check |
| AC2 | A reason without its words in `i18n/en.json` | `pnpm packs:check` runs | It fails and names the key | TC2 names a missing word  |

## ST5: The host loads the hold reasons

- **Tag:** Phase 1. **Covers:** P15.
- **Module:** `products/loomtiq/apps/api`
- **Goal:** Inventory gets the hold reasons of the edition that runs.
- **Contract:** None: the topic of ST2.
- **Generator:** none
- **Files:** `src/modules/pack-source.ts`, `src/modules/ports.ts`, `src/modules/ports.spec.ts`
- **Copy this:** How `stockCountPackSchema` is loaded in the same files
- **After:** ST2, ST3
- **Out of scope:** The words and the topic itself (ST2, ST3).
- **Size:** about 60 lines
- **Review:** Usual review.

| AC  | Given                                   | When                              | Then                             | Test                                  |
| --- | --------------------------------------- | --------------------------------- | -------------------------------- | ------------------------------------- |
| AC1 | The apparel edition                     | The reasons are read over the API | Its reasons come back in English | TC1 serves the reasons of the edition |
| AC2 | An edition whose pack has no such topic | The API starts                    | It starts and the list is empty  | TC2 starts without the topic          |

## ST6: Hold or release a whole handling unit

- **Tag:** Phase 1. **Covers:** MOB-Lookup, INV-Stock; P15.
- **Module:** `core/inventory`
- **Goal:** One command changes the state of everything in a unit.
- **Contract:** ST1.
- **Generator:** `command` for the hold
- **Files:** `application/change-handling-unit-status.ts` (new), `application/post-status-change.ts` (reused, not changed in what it posts), `api/handling-unit.controller.ts`, `README.md`
- **Copy this:** `application/move-handling-units.ts`
- **After:** ST1
- **Order against other work:** Not at the same time as lane U's #1569, which changes `application/post-status-change.ts`.
- **Out of scope:** Holding part of a unit: unpack first, as for a move.
- **Size:** about 330 lines
- **Review:** An independent stock review, then **RBP reads it before it is merged**: it posts or frees stock.

| AC  | Given                                  | When                     | Then                                                     | Test                                    |
| --- | -------------------------------------- | ------------------------ | -------------------------------------------------------- | --------------------------------------- |
| AC1 | An available unit with two stock lines | It is held with a reason | Both lines are on hold with that reason, in one movement | TC1 holds everything in the unit        |
| AC2 | A unit inside another unit             | The outer one is held    | The inner one is held too                                | TC2 holds the nested units              |
| AC3 | A unit that a person put on hold       | It is released           | Everything in it is available again                      | TC3 releases a unit                     |
| AC4 | A unit that waits for quality          | It is released by hand   | It is refused, because quality decides                   | TC4 leaves quality's stock to quality   |
| AC5 | A unit in a count that is running      | It is held               | It is refused as for one stock line                      | TC5 refuses stock that is being counted |
| AC6 | A unit with reserved stock             | It is held               | It is refused as for one stock line                      | TC6 keeps a reservation safe            |
| AC7 | The same command twice                 | It is sent               | There is one movement                                    | TC7 posts once                          |

## ST7: Stock page: move a line

- **Tag:** Phase 1. **Covers:** INV-Stock.
- **Module:** `core/inventory` (`ui/`)
- **Goal:** A storekeeper moves the selected stock to another place.
- **Contract:** Exists: the transfer commands.
- **Generator:** none
- **Files:** `ui/stock-line-actions.tsx`, `ui/move-stock-dialog.tsx` (new), `ui/use-move-stock.ts` (new), stories, catalogue keys `inventory.detail.move*`
- **Copy this:** `ui/use-put-away.ts` and `ui/use-place-search.ts`
- **After:** nothing in this plan
- **Out of scope:** Moving many lines at once.
- **Size:** about 300 lines
- **Review:** An independent stock review, then **RBP reads it before it is merged**: it posts or frees stock.

| AC  | Given                                    | When                       | Then                                                         | Test                               |
| --- | ---------------------------------------- | -------------------------- | ------------------------------------------------------------ | ---------------------------------- |
| AC1 | Loose stock of 100                       | 40 is moved to another bin | Both places show 40 and 60, and the history has one movement | TC1 moves part of a line           |
| AC2 | Stock in a handling unit                 | It is moved                | The whole unit goes and the dialog says so                   | TC2 moves the whole unit           |
| AC3 | A place whose zone refuses the stock     | The move is sent           | The refusal shows and the form is kept                       | TC3 keeps the form after a refusal |
| AC4 | A move whose answer was lost             | It is sent again           | It is posted once                                            | TC4 posts a repeated move once     |
| AC5 | A person without the transfer permission | The line shows             | "Move" is turned off with its reason                         | TC5 needs the transfer permission  |

## ST8: Stock page: hold and release a line

- **Tag:** Phase 1. **Covers:** INV-Stock; P15.
- **Module:** `core/inventory` (`ui/`)
- **Goal:** A storekeeper puts stock on hold with a reason, and frees it again.
- **Contract:** ST1. For loose stock the status command exists.
- **Generator:** none
- **Files:** `ui/stock-line-actions.tsx`, `ui/hold-stock-dialog.tsx` (new), `ui/use-hold-stock.ts` (new), `ui/http-handling-unit-api.ts` (the hold of a unit), `ui/inventory-read-api.ts`, `ui/http-inventory-read-api.ts` and `ui/memory-inventory-read-api.ts` (the reasons), stories, catalogue keys `inventory.detail.hold*`
- **Copy this:** `ui/use-put-away.ts` and `ui/place-rule-dialog.tsx`
- **After:** ST5, ST6
- **Out of scope:** Adjusting and scrapping (W1).
- **Size:** about 350 lines
- **Review:** An independent stock review, then **RBP reads it before it is merged**: it posts or frees stock.

| AC  | Given                            | When                                         | Then                                                                             | Test                                  |
| --- | -------------------------------- | -------------------------------------------- | -------------------------------------------------------------------------------- | ------------------------------------- |
| AC1 | Available loose stock            | Part of it is held with a reason of the pack | That part shows as on hold with the reason                                       | TC1 holds loose stock                 |
| AC2 | Stock in a handling unit         | It is held                                   | The whole unit is held and the dialog says so                                    | TC2 holds the whole unit              |
| AC3 | Stock that a person put on hold  | It is released                               | It is available again and the history says who did it                            | TC3 releases held stock               |
| AC4 | Stock that waits for quality     | The line shows                               | "Release" opens its inspection request instead                                   | TC4 leaves quality's stock to quality |
| AC5 | Stock in a count that is running | It is held                                   | The server's refusal shows (`storeMoveLedger` asks `assertStockNotFrozen` today) | TC5 shows the refusal during a count  |
| AC6 | A hold whose answer was lost     | It is sent again                             | It is posted once                                                                | TC6 posts a repeated hold once        |
| AC7 | "Adjust"                         | The line shows                               | It stays turned off with its reason                                              | TC7 keeps adjusting turned off        |

## ST25: Storekeeper home: the scan box

- **Tag:** Phase 1. **Covers:** INV-Overview.
- **Module:** `core/inventory` (`ui/`)
- **Goal:** A storekeeper scans anything on the home page and lands on it.
- **Contract:** Exists: the scan read.
- **Generator:** none
- **Files:** `ui/home-scan-box.tsx` (new), `ui/storekeeper-home.tsx`, stories, catalogue keys `inventory.home.scan*`
- **Copy this:** `core/gate/ui/arrival-scan.tsx` for its states
- **After:** nothing in this plan
- **Out of scope:** Typing a name to search. Opening the page (ST32).
- **Size:** about 170 lines
- **Review:** Usual review.

| AC  | Given                                         | When          | Then                                | Test                            |
| --- | --------------------------------------------- | ------------- | ----------------------------------- | ------------------------------- |
| AC1 | The code of a unit, a lot, an item or a place | It is scanned | The host is told what to open       | TC1 opens what was scanned      |
| AC2 | A code that matches two things                | It is scanned | Both are offered                    | TC2 lets the person choose      |
| AC3 | An unknown code                               | It is scanned | The box says so and keeps the focus | TC3 says when a code is unknown |

## ST26: Storekeeper home: next up, with "Start pick"

- **Tag:** Phase 1. **Covers:** INV-Overview.
- **Module:** `core/inventory` (`ui/`)
- **Goal:** The home lists the next work in order, each with its action.
- **Contract:** Exists: the reads of requests, put-away and counts.
- **Generator:** none
- **Files:** `ui/home-slot-cards.tsx`, `ui/next-up.ts` (new), `ui/use-home-work.ts`, stories, catalogue keys `inventory.home.nextUp.*`
- **Copy this:** `ui/home-work-tiles.tsx`
- **After:** nothing in this plan
- **Out of scope:** Tasks and assigning them (W5).
- **Size:** about 280 lines
- **Review:** Usual review.

| AC  | Given                                                                    | When                    | Then                                                               | Test                             |
| --- | ------------------------------------------------------------------------ | ----------------------- | ------------------------------------------------------------------ | -------------------------------- |
| AC1 | A request needed today, a unit waiting since yesterday and an open count | The list shows          | Requests come by needed-by date, then put-away by age, then counts | TC1 orders the work              |
| AC2 | A request that is allocated                                              | "Start pick" is pressed | Its issue page opens (`/inventory/issue/<request>`, built)         | TC2 starts a pick                |
| AC3 | The kind "Put-away"                                                      | It is chosen            | Only put-away shows                                                | TC3 filters by kind              |
| AC4 | One of the three reads that fails                                        | The list shows          | The other two show and the card says which is missing              | TC4 shows what it could read     |
| AC5 | The column "Assigned" and the action "Assign"                            | The list shows          | A dash with its reason                                             | TC5 says that nobody is assigned |

## ST27: Contract: places that are nearly full

- **Tag:** Phase 1. **Covers:** INV-Overview.
- **Module:** `core/contracts`
- **Goal:** The contract lists places whose units reach a share of their capacity.
- **Contract:** This task is the contract.
- **Generator:** none
- **Files:** `src/inventory-place-rules.ts`, `tests/`
- **Copy this:** `putAwaySuggestionSchema` in the same file
- **After:** nothing in this plan
- **Out of scope:** The share itself: it is pack data (ST29, ST30).
- **Size:** about 50 lines
- **Review:** Usual review.

| AC  | Given                      | When         | Then                                        | Test                              |
| --- | -------------------------- | ------------ | ------------------------------------------- | --------------------------------- |
| AC1 | A place with 9 of 10 units | It is parsed | It has its path, its units and its capacity | TC1 describes a nearly full place |
| AC2 | An answer without a limit  | It is parsed | It says that no limit is set                | TC2 says when no limit is set     |

## ST28: Which places are nearly full

- **Tag:** Phase 1. **Covers:** INV-Overview; P16.
- **Module:** `core/inventory`
- **Goal:** The server names places above the share that the pack sets.
- **Contract:** ST27.
- **Generator:** `query` for the places
- **Files:** `domain/place-zone.ts` (the pack schema gains an optional `nearlyFullPercent`), `application/read-nearly-full-places.ts` (new), `infra/place-fill-queries.ts` (new) (units against capacity, which MG12 uses too), `api/inventory.controller.ts`
- **Copy this:** `application/read-put-away-suggestions.ts`, which counts units against capacity
- **After:** ST27
- **Out of scope:** A limit in code.
- **Size:** about 170 lines
- **Review:** Usual review.

| AC  | Given                                          | When               | Then                                           | Test                                      |
| --- | ---------------------------------------------- | ------------------ | ---------------------------------------------- | ----------------------------------------- |
| AC1 | A pack with 80 and places at 79 and 80 percent | The read is called | Only the second comes back                     | TC1 uses the limit of the pack            |
| AC2 | A pack without the setting                     | The read is called | It says that no limit is set and lists nothing | TC2 is off without a limit                |
| AC3 | A place without a capacity                     | The read is called | It is not listed                               | TC3 leaves out a place without a capacity |

## ST29: Pack data: when a place counts as nearly full in apparel

- **Tag:** Phase 1. **Covers:** INV-Overview.
- **Module:** `packs/industry/apparel`
- **Goal:** The pack sets the share for the warning.
- **Contract:** None: the topic of ST28.
- **Generator:** none
- **Files:** `inventory/place-zones.json`, `CHANGELOG.md`, `pack.json` for the version
- **Copy this:** `inventory/allocation-policy.json` for a setting beside a list
- **After:** ST28
- **Out of scope:** Any code.
- **Size:** about 15 lines
- **Review:** Usual review.

| AC  | Given                                        | When                    | Then                  | Test                                 |
| --- | -------------------------------------------- | ----------------------- | --------------------- | ------------------------------------ |
| AC1 | The setting at 85, the example of the mockup | `pnpm packs:check` runs | It passes             | TC1 passes the pack check            |
| AC2 | The setting at 0 or 101                      | `pnpm packs:check` runs | It fails and names it | TC2 refuses a share outside 1 to 100 |

## ST30: Pack data: when a place counts as nearly full in paints

- **Tag:** Phase 1. **Covers:** INV-Overview.
- **Module:** `packs/industry/paints`
- **Goal:** The pack sets the share for the warning.
- **Contract:** None: the topic of ST28.
- **Generator:** none
- **Files:** `inventory/place-zones.json`, `CHANGELOG.md`, `pack.json` for the version
- **Copy this:** `inventory/allocation-policy.json` for a setting beside a list
- **After:** ST28
- **Out of scope:** Any code.
- **Size:** about 15 lines
- **Review:** Usual review.

| AC  | Given                                        | When                    | Then                  | Test                                 |
| --- | -------------------------------------------- | ----------------------- | --------------------- | ------------------------------------ |
| AC1 | The setting at 85, the example of the mockup | `pnpm packs:check` runs | It passes             | TC1 passes the pack check            |
| AC2 | The setting at 0 or 101                      | `pnpm packs:check` runs | It fails and names it | TC2 refuses a share outside 1 to 100 |

## ST31: Storekeeper home: warn about nearly full places

- **Tag:** Phase 1. **Covers:** INV-Overview.
- **Module:** `core/inventory` (`ui/`)
- **Goal:** "Watch out" names places that fill up.
- **Contract:** ST27.
- **Generator:** none
- **Files:** `ui/watch-out-card.tsx`, `ui/use-home-work.ts`, the read API and its memory version, stories, catalogue keys `inventory.home.watch*`
- **Copy this:** The quality hold alert in the same card
- **After:** ST28
- **Out of scope:** An action on the warning.
- **Size:** about 130 lines
- **Review:** Usual review.

| AC  | Given                      | When           | Then                                         | Test                            |
| --- | -------------------------- | -------------- | -------------------------------------------- | ------------------------------- |
| AC1 | Two places above the limit | The card shows | Both are named with their units and capacity | TC1 names the full places       |
| AC2 | No limit in the pack       | The card shows | There is no such line                        | TC2 stays quiet without a limit |
| AC3 | The read fails             | The card shows | The other alerts still show                  | TC3 keeps the other alerts      |

## ST32: Web page: the storekeeper home opens what was scanned or chosen

- **Tag:** Phase 1. **Covers:** INV-Overview.
- **Module:** `products/loomtiq/apps/web`
- **Goal:** The scan box and "Start pick" lead to the right page.
- **Contract:** None.
- **Generator:** none
- **Files:** `src/modules/inventory/home-page.tsx`, page spec
- **Copy this:** `src/modules/inventory/stock-page.tsx` for a handler
- **After:** ST25, ST26
- **Out of scope:** The warning about full places (ST31): it needs nothing from the page.
- **Size:** about 100 lines
- **Review:** Usual review.

| AC  | Given                              | When            | Then                                       | Test                           |
| --- | ---------------------------------- | --------------- | ------------------------------------------ | ------------------------------ |
| AC1 | A scanned unit and a scanned place | They are opened | The stock page shows each                  | TC1 opens the stock page       |
| AC2 | A person who may not issue         | The list shows  | "Start pick" is turned off with its reason | TC2 needs the issue permission |
| AC3 | The finished page                  | It is compared  | The picture is on the issue                | TC3 matches INV-Overview       |

## ST9: Contract: filter the list of movements

- **Tag:** Mockup. **Covers:** INV-Movements.
- **Module:** `core/contracts`
- **Goal:** The movement list can be asked for by type and by date.
- **Contract:** This task is the contract.
- **Generator:** none
- **Files:** `src/inventory-movement.ts`, `tests/`
- **Copy this:** The filters of `stockListQuerySchema`
- **After:** nothing in this plan
- **Order against other work:** After #1563, which changes the same file.
- **Out of scope:** Filtering by person or by place.
- **Size:** about 50 lines
- **Review:** Usual review.

| AC  | Given                                    | When                | Then                | Test                                 |
| --- | ---------------------------------------- | ------------------- | ------------------- | ------------------------------------ |
| AC1 | A type, a first and a last business date | The query is parsed | All three are kept  | TC1 accepts the filters              |
| AC2 | A first date after the last              | The query is parsed | It is refused       | TC2 refuses dates in the wrong order |
| AC3 | A query from before this change          | It is parsed        | It parses as before | TC3 reads an older query             |

## ST10: The list of movements can be filtered

- **Tag:** Mockup. **Covers:** INV-Movements.
- **Module:** `core/inventory`
- **Goal:** The server lists movements of one type or period.
- **Contract:** ST9.
- **Generator:** none
- **Files:** `infra/movement-queries.ts`, `application/read-movements.ts`
- **Copy this:** The filters in `infra/stock-queries.ts`
- **After:** ST9
- **Order against other work:** After #1573, which changes `infra/movement-queries.ts`.
- **Out of scope:** Raw SQL.
- **Size:** about 120 lines
- **Review:** Usual review.

| AC  | Given                             | When                    | Then                                              | Test                            |
| --- | --------------------------------- | ----------------------- | ------------------------------------------------- | ------------------------------- |
| AC1 | Transfers and issues              | Transfers are asked for | Only they are listed, in the same order as before | TC1 filters by type             |
| AC2 | Movements on three business dates | One date is asked for   | Only its movements are listed                     | TC2 filters by business date    |
| AC3 | A filter and two pages            | The second page is read | The filter still holds                            | TC3 keeps the filter over pages |

## ST11: Movements page: start a transfer or a return, and filter

- **Tag:** Mockup. **Covers:** INV-Movements.
- **Module:** `core/inventory` (`ui/`)
- **Goal:** The page starts the movements that need no approval.
- **Contract:** ST9. The transfer and return commands exist.
- **Generator:** none
- **Files:** `ui/movement-list.tsx`, `ui/new-movement-menu.tsx` (new), `ui/return-from-production-dialog.tsx` (new), `ui/find-stock-field.tsx` (new), stories, catalogue keys `inventory.movementList.*`
- **Copy this:** `ui/use-put-away.ts` and `ui/place-rule-dialog.tsx`
- **After:** ST7, ST10
- **Order against other work:** After #1506, so that a return for an order goes one way only.
- **Out of scope:** Adjust and scrap (W1). A return against a production order: lane P builds it (#1506).
- **Size:** about 380 lines
- **Review:** An independent stock review, then **RBP reads it before it is merged**: it posts or frees stock.

| AC  | Given                                                                       | When                     | Then                                                          | Test                              |
| --- | --------------------------------------------------------------------------- | ------------------------ | ------------------------------------------------------------- | --------------------------------- |
| AC1 | A scanned or searched stock line                                            | "Bin transfer" is chosen | The dialog of ST7 opens with it                               | TC1 starts a transfer             |
| AC2 | Stock at a production place                                                 | "Return" is posted       | It is back in the chosen bin, in one movement                 | TC2 returns stock from production |
| AC3 | "Disposal", "Adjustment", "Customer-order transfer" and "Needs my approval" | The page shows           | Each is turned off with its reason                            | TC3 says what waits               |
| AC4 | A type and a date                                                           | They are chosen          | The list follows and the host gets the filter for the address | TC4 filters the list              |
| AC5 | "Cycle count"                                                               | It is chosen             | The counts page opens                                         | TC5 opens the counts              |

## ST12: Web page: the movement filters in the address

- **Tag:** Mockup. **Covers:** INV-Movements.
- **Module:** `products/loomtiq/apps/web`
- **Goal:** The filters of the movements page survive a reload.
- **Contract:** None.
- **Generator:** none
- **Files:** `src/modules/inventory/movements-page.tsx`, `src/modules/inventory/movement-list.spec.tsx`
- **Copy this:** `src/modules/inventory/stock-page.tsx`
- **After:** ST11
- **Out of scope:** Any other filter than type and date.
- **Size:** about 60 lines
- **Review:** Usual review.

| AC  | Given                            | When               | Then                        | Test                                   |
| --- | -------------------------------- | ------------------ | --------------------------- | -------------------------------------- |
| AC1 | A type and a date in the address | The page is opened | Both are chosen             | TC1 reads the filters from the address |
| AC2 | The finished page                | It is compared     | The picture is on the issue | TC2 matches INV-Movements              |

## ST13: Contract: stock in groups, and stock of one lot

- **Tag:** Mockup. **Covers:** INV-Stock, MOB-Lookup.
- **Module:** `core/contracts`
- **Goal:** The contract has stock grouped by item and lot or by place, and a filter by lot.
- **Contract:** This task is the contract.
- **Generator:** none
- **Files:** `src/inventory-stock-groups.ts` (new), `src/inventory-read.ts`, `src/index.ts`, `tests/`
- **Copy this:** `src/inventory-read.ts`, the totals read
- **After:** nothing in this plan
- **Out of scope:** Grouping by customer order (W18).
- **Size:** about 110 lines
- **Review:** Usual review.

| AC  | Given                                                      | When         | Then                         | Test                             |
| --- | ---------------------------------------------------------- | ------------ | ---------------------------- | -------------------------------- |
| AC1 | A group with two units of measure                          | It is parsed | It has one quantity for each | TC1 keeps units of measure apart |
| AC2 | A stock list query with a lot                              | It is parsed | The lot is kept              | TC2 filters by lot               |
| AC3 | A grouping that the contract lacks, such as customer order | It is parsed | It is refused                | TC3 refuses an unknown grouping  |

## ST14: The stock list can be asked for one lot

- **Tag:** Mockup. **Covers:** MOB-Lookup.
- **Module:** `core/inventory`
- **Goal:** The server lists the stock of one lot.
- **Contract:** ST13.
- **Generator:** none
- **Files:** `application/read-stock.ts`, `infra/stock-queries.ts`
- **Copy this:** The item filter in the same query
- **After:** ST13
- **Out of scope:** The groups (ST15).
- **Size:** about 70 lines
- **Review:** Usual review.

| AC  | Given                   | When              | Then                 | Test                         |
| --- | ----------------------- | ----------------- | -------------------- | ---------------------------- |
| AC1 | A lot in two places     | Its stock is read | Both lines come back | TC1 lists the stock of a lot |
| AC2 | A lot of another tenant | Its stock is read | The list is empty    | TC2 keeps to the tenant      |

## ST15: Stock in groups with exact totals

- **Tag:** Mockup. **Covers:** INV-Stock.
- **Module:** `core/inventory`
- **Goal:** The server groups stock, so that a page never adds up only what it has loaded.
- **Contract:** ST13.
- **Generator:** `query` for the groups
- **Files:** `application/read-stock-groups.ts` (new), `infra/stock-group-queries.ts` (new), `api/inventory.controller.ts`
- **Copy this:** `application/read-stock-totals.ts` and `infra/stock-totals-queries.ts`
- **After:** ST13
- **Out of scope:** Raw SQL.
- **Size:** about 300 lines
- **Review:** Usual review.

| AC  | Given                         | When                                            | Then                                   | Test                             |
| --- | ----------------------------- | ----------------------------------------------- | -------------------------------------- | -------------------------------- |
| AC1 | A seeded branch               | Stock is grouped by item and lot, then by place | Each total equals the sum of its lines | TC1 adds up exactly              |
| AC2 | Stock in metres and in pieces | It is grouped                                   | The two are never added                | TC2 keeps units of measure apart |
| AC3 | A state filter and 60 groups  | Two pages are read                              | The filter holds and no group repeats  | TC3 pages the groups             |
| AC4 | A page of groups              | It is read                                      | The grouping uses one statement        | TC4 groups in one statement      |

## ST16: Stock page: grouping

- **Tag:** Mockup. **Covers:** INV-Stock.
- **Module:** `core/inventory` (`ui/`)
- **Goal:** A storekeeper sees stock by item and lot, or by place.
- **Contract:** ST13.
- **Generator:** none
- **Files:** `ui/stock-explorer.tsx`, `ui/stock-header-actions.tsx`, `ui/stock-group-table.tsx` (new), the read API and its memory version, stories, catalogue keys `inventory.stock.group*`
- **Copy this:** `ui/stock-table.tsx`
- **After:** ST15
- **Out of scope:** Grouping by customer order (W18). Saved views (ST20).
- **Size:** about 250 lines
- **Review:** Usual review.

| AC  | Given                       | When              | Then                             | Test                                  |
| --- | --------------------------- | ----------------- | -------------------------------- | ------------------------------------- |
| AC1 | The grouping "item and lot" | A group is opened | Its lines show                   | TC1 opens a group into its lines      |
| AC2 | No grouping                 | The page shows    | It is as today                   | TC2 stays the same without a grouping |
| AC3 | "Customer order"            | The choice shows  | It is turned off with its reason | TC3 says why an order cannot group    |

## ST17: Stock page: export

- **Tag:** Mockup. **Covers:** INV-Stock.
- **Module:** `core/inventory` (`ui/`)
- **Goal:** A storekeeper exports every line that matches the filters.
- **Contract:** Exists: the stock list read.
- **Generator:** none
- **Files:** `ui/stock-header-actions.tsx`, `ui/stock-export.ts` (new) (with the limit), stories, catalogue keys `inventory.stock.export*`
- **Copy this:** `products/loomtiq/apps/web/src/modules/overview/executive-export.ts` and `platform/csv`
- **After:** nothing in this plan
- **Out of scope:** Excel files (section 2 of the plan).
- **Size:** about 170 lines
- **Review:** Usual review.

| AC  | Given                                                                                        | When              | Then                                                            | Test                            |
| --- | -------------------------------------------------------------------------------------------- | ----------------- | --------------------------------------------------------------- | ------------------------------- |
| AC1 | 300 matching lines over several pages                                                        | They are exported | The file has all 300                                            | TC1 exports every matching line |
| AC2 | 10,001 matching lines, one more than the limit of 10,000 (20 reads of 500, the largest page) | The export starts | It stops with a message that names the limit, and gives no file | TC2 stops above 10,000 lines    |
| AC3 | A name that starts with `=`                                                                  | It is exported    | A spreadsheet shows it as text                                  | TC3 never writes a formula      |

## ST18: Contract: a person's saved stock views

- **Tag:** Mockup. **Covers:** INV-Stock.
- **Module:** `core/contracts`
- **Goal:** A person's preferences can hold named views of a list.
- **Contract:** This task is the contract.
- **Generator:** none
- **Files:** `src/preferences.ts`, `tests/`
- **Copy this:** `quickAccess` and its limit in the same file
- **After:** nothing in this plan
- **Out of scope:** Sharing a view with others.
- **Size:** about 80 lines
- **Review:** Usual review.

| AC  | Given                                           | When                       | Then                              | Test                                   |
| --- | ----------------------------------------------- | -------------------------- | --------------------------------- | -------------------------------------- |
| AC1 | Two views with a name, filters and a grouping   | The preferences are parsed | Both are kept                     | TC1 keeps named views                  |
| AC2 | More views than the limit, or two with one name | They are parsed            | They are refused, naming the view | TC2 refuses too many or repeated views |
| AC3 | Preferences from before this change             | They are parsed            | The views are null                | TC3 reads older preferences            |

## ST19: A person's saved views are stored

- **Tag:** Mockup. **Covers:** INV-Stock.
- **Module:** `core/access`
- **Goal:** The preferences read and write carry the views.
- **Contract:** ST18.
- **Generator:** none
- **Files:** `application/preferences.ts`, its tests
- **Copy this:** `quickAccess` in the same file. No table and no migration: the row keeps its preferences as JSON
- **After:** ST18
- **Out of scope:** The page and its menu of views (ST20, ST21).
- **Size:** about 70 lines
- **Review:** Usual review.

| AC  | Given                               | When                     | Then                                                          | Test                     |
| --- | ----------------------------------- | ------------------------ | ------------------------------------------------------------- | ------------------------ |
| AC1 | A person without views              | A view is saved          | The next read has it, and the other preferences are unchanged | TC1 stores a view        |
| AC2 | Two people                          | One saves a view         | The other does not see it                                     | TC2 keeps views personal |
| AC3 | A stored view that no longer parses | The preferences are read | The views are null and the rest still reads                   | TC3 survives an old view |

## ST20: Stock page: saved views

- **Tag:** Mockup. **Covers:** INV-Stock.
- **Module:** `core/inventory` (`ui/`)
- **Goal:** A storekeeper keeps a set of filters and a grouping under a name.
- **Contract:** ST18.
- **Generator:** none
- **Files:** `ui/stock-explorer.tsx`, `ui/stock-header-actions.tsx`, `ui/saved-stock-views.tsx` (new), stories, catalogue keys `inventory.stock.view*`
- **Copy this:** The host-given props `printAction` and `onOpenAllocation` of `ui/stock-explorer.tsx`
- **After:** ST16, ST18
- **Out of scope:** Reading preferences itself: inventory imports no other module.
- **Size:** about 200 lines
- **Review:** Usual review.

| AC  | Given                      | When                                      | Then                            | Test                                    |
| --- | -------------------------- | ----------------------------------------- | ------------------------------- | --------------------------------------- |
| AC1 | Filters and a grouping     | They are saved as a view and chosen later | Both are back                   | TC1 restores a view                     |
| AC2 | A view that fails to save  | The page shows                            | It says so and the filters stay | TC2 keeps the filters when saving fails |
| AC3 | A host that gives no views | The page shows                            | The views menu is not drawn     | TC3 works without views                 |

## ST21: Web page: saved stock views

- **Tag:** Mockup. **Covers:** INV-Stock.
- **Module:** `products/loomtiq/apps/web`
- **Goal:** The stock page gets the person's views from the preferences.
- **Contract:** None.
- **Generator:** none
- **Files:** `src/modules/inventory/stock-page.tsx`, `src/session/preferences.ts`, specs
- **Copy this:** How the host reads `quickAccess`
- **After:** ST19, ST20
- **Out of scope:** Sharing a view with others.
- **Size:** about 80 lines
- **Review:** Usual review.

| AC  | Given             | When                      | Then                        | Test                           |
| --- | ----------------- | ------------------------- | --------------------------- | ------------------------------ |
| AC1 | A saved view      | The person signs in again | It is in the menu           | TC1 keeps a view over sign-ins |
| AC2 | The finished page | It is compared            | The picture is on the issue | TC2 matches INV-Stock          |

## ST22: Contract: who holds stock

- **Tag:** Mockup. **Covers:** INV-Allocation.
- **Module:** `core/contracts`
- **Goal:** The allocation board can be asked for the holds behind it, and each of its rows names the allocation policy that was used.
- **Contract:** This task is the contract.
- **Generator:** none
- **Files:** `src/inventory-allocation-board.ts`, `src/index.ts`, `tests/`
- **Copy this:** `allocationBoardRowSchema`
- **After:** nothing in this plan
- **Out of scope:** Releasing a hold: the command exists.
- **Size:** about 70 lines
- **Review:** Usual review.

| AC  | Given                               | When         | Then                                                                          | Test                   |
| --- | ----------------------------------- | ------------ | ----------------------------------------------------------------------------- | ---------------------- |
| AC1 | A hold                              | It is parsed | It has its id, request, item, lot, quantity, day and the person who allocated | TC1 describes a hold   |
| AC2 | A board row from before this change | It is parsed | Its policy name is null                                                       | TC2 reads an older row |

## ST23: The holds behind the allocation board

- **Tag:** Mockup. **Covers:** INV-Allocation.
- **Module:** `core/inventory`
- **Goal:** A planner sees which requests hold stock, oldest first, and which policy allocated it.
- **Contract:** ST22.
- **Generator:** `query` for the holds
- **Files:** `application/read-allocation-holds.ts` (new), `infra/allocation-board-queries.ts`, `api/allocation.controller.ts`
- **Copy this:** `application/read-allocation-board.ts`
- **After:** ST22
- **Out of scope:** A fixed limit of days: the page shows the age and the planner judges.
- **Size:** about 200 lines
- **Review:** Usual review.

| AC  | Given                              | When                    | Then                                                              | Test                                   |
| --- | ---------------------------------- | ----------------------- | ----------------------------------------------------------------- | -------------------------------------- |
| AC1 | Holds of three ages                | They are read           | The oldest is first, each with its days held on the branch's date | TC1 lists the oldest hold first        |
| AC2 | A hold that was issued or released | The holds are read      | It is left out                                                    | TC2 lists open holds only              |
| AC3 | An item                            | Its holds are asked for | Only they come back                                               | TC3 filters by item                    |
| AC4 | A row of the board                 | It is read              | It has the name of the policy that the pack gives                 | TC4 names the policy                   |
| AC5 | 50 holds                           | They are read           | The number of statements is fixed                                 | TC5 reads a fixed number of statements |

## ST24: Allocation board: see and release a hold

- **Tag:** Mockup. **Covers:** INV-Allocation.
- **Module:** `core/inventory` (`ui/`)
- **Goal:** A planner frees stock that another request holds.
- **Contract:** ST22. The release command exists.
- **Generator:** none
- **Files:** `ui/allocation-holds-slot.tsx`, `ui/allocation-board-table.tsx`, `ui/use-release-hold.ts` (new), the material request API and its memory version, stories, catalogue keys `inventory.allocation.holds.*`
- **Copy this:** `ui/use-allocate.ts`
- **After:** ST23
- **Out of scope:** Messages (W13).
- **Size:** about 260 lines
- **Review:** An independent stock review, then **RBP reads it before it is merged**: it posts or frees stock.

| AC  | Given                                   | When                         | Then                                                  | Test                             |
| --- | --------------------------------------- | ---------------------------- | ----------------------------------------------------- | -------------------------------- |
| AC1 | A hold in the list                      | It is released and confirmed | It is gone and the board shows the stock as available | TC1 releases a hold              |
| AC2 | A person without the release permission | The list shows               | "Release" is turned off with its reason               | TC2 needs the permission         |
| AC3 | A release whose answer was lost         | It is sent again             | The hold is freed once                                | TC3 releases once                |
| AC4 | "Ask the holder"                        | The list shows               | It is turned off with its reason                      | TC4 says why nobody can be asked |
| AC5 | The finished page                       | It is compared               | The picture is on the issue                           | TC5 matches INV-Allocation       |
