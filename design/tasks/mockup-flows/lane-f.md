# Lane F: Management pages

Tasks are listed in the order they are built. "After" holds real needs only: a task whose needs are merged can start, whatever stands above it. The rules for every task and what waits are in [the mockup flows plan](../../mockup-flows-plan.md). A test is named after its row, for example `#123 TC1 keeps a trimmed note`.

## MG10: Contract: how healthy the stock is

- **Tag:** Phase 1. **Covers:** INV-MIS; P17.
- **Module:** `core/contracts`
- **Goal:** The contract has stock age, stock that did not move, space and count accuracy.
- **Contract:** This task is the contract.
- **Generator:** none
- **Files:** `src/inventory-stock-health.ts` (new), `src/index.ts`, `tests/`
- **Copy this:** `src/inventory-measures.ts`
- **After:** nothing in this plan
- **Out of scope:** Stock value.
- **Size:** about 130 lines
- **Review:** Usual review.

| AC  | Given                                    | When            | Then                            | Test                                 |
| --- | ---------------------------------------- | --------------- | ------------------------------- | ------------------------------------ |
| AC1 | Six age bands                            | They are parsed | Their parts add up to the whole | TC1 refuses bands that do not add up |
| AC2 | The question for stock that did not move | It is parsed    | The caller names the days       | TC2 takes the days from the caller   |
| AC3 | A zone without a capacity                | It is parsed    | Its share is null and not 0     | TC3 has no share without a capacity  |

## MG11: How old the stock is, and what did not move

- **Tag:** Phase 1. **Covers:** INV-MIS; P17.
- **Module:** `core/inventory`
- **Goal:** The server gives stock by age and the lines that wait longest.
- **Contract:** MG10.
- **Generator:** `query` for the ages
- **Files:** `application/read-stock-age.ts` (new), `infra/stock-age-queries.ts` (new), `api/measures.controller.ts`
- **Copy this:** `application/read-stock-measures.ts` and `infra/measure-queries.ts`
- **After:** MG10
- **Order against other work:** After #1456 and #1552; lane U's #1566 and #1570 add ledger columns it does not read.
- **Out of scope:** Raw SQL. Stock value, a suggested action, a past date.
- **Size:** about 320 lines
- **Review:** Usual review.

| AC  | Given                                      | When                    | Then                                                                  | Test                                   |
| --- | ------------------------------------------ | ----------------------- | --------------------------------------------------------------------- | -------------------------------------- |
| AC1 | Stock received on different days           | Its age is read         | Each package is in the band of its first receipt on the branch's date | TC1 counts age from the first receipt  |
| AC2 | Stock returned from production             | Its age is read         | It keeps the date of its first receipt                                | TC2 keeps the date after a return      |
| AC3 | Lines that did not move for the asked days | The ten oldest are read | Each has item, lot, quantity and last movement                        | TC3 lists what waits longest           |
| AC4 | A seeded branch of 5,000 lines             | The figures are read    | The number of statements is fixed                                     | TC4 reads a fixed number of statements |

## MG12: How full the zones are, and how exact the counts were

- **Tag:** Phase 1. **Covers:** INV-MIS; P16, P17.
- **Module:** `core/inventory`
- **Goal:** The server gives units against capacity per zone, and accuracy per month.
- **Contract:** MG10.
- **Generator:** `query` for the space
- **Files:** `application/read-space-and-accuracy.ts` (new), `infra/space-queries.ts` (new), `api/measures.controller.ts`
- **Copy this:** `application/read-count-measures.ts`, and `infra/suggestion-queries.ts` for the units in a place
- **After:** MG10
- **Out of scope:** Raw SQL.
- **Size:** about 230 lines
- **Review:** Usual review.

| AC  | Given                              | When                 | Then                                                            | Test                                   |
| --- | ---------------------------------- | -------------------- | --------------------------------------------------------------- | -------------------------------------- |
| AC1 | Places with and without a capacity | The space is read    | The share uses the first, and the number of the others is given | TC1 counts only places with a capacity |
| AC2 | Six months, one without a count    | The accuracy is read | That month is null                                              | TC2 leaves an empty month empty        |
| AC3 | Many places                        | The figures are read | The number of statements is fixed                               | TC3 reads a fixed number of statements |

## MG13: Stock health screen

- **Tag:** Phase 1. **Covers:** INV-MIS.
- **Module:** `core/inventory` (`ui/`)
- **Goal:** A plant head sees the age and state of the stock.
- **Contract:** MG10.
- **Generator:** `screen` for the page
- **Files:** `ui/stock-health-screen.tsx` (new), `ui/stock-age-card.tsx` (new), `ui/idle-stock-table.tsx` (new), `ui/measures-api.ts`, `ui/http-measures-api.ts`, `ui/memory-measures-api.ts`, stories, catalogue keys `inventory.mis.*`
- **Copy this:** `products/loomtiq/apps/web/src/modules/overview/executive-page.tsx`
- **After:** MG11, MG12
- **Out of scope:** Stock value.
- **Size:** about 390 lines
- **Review:** Usual review.

| AC  | Given                                                               | When              | Then                                                  | Test                                 |
| --- | ------------------------------------------------------------------- | ----------------- | ----------------------------------------------------- | ------------------------------------ |
| AC1 | The figures of a branch                                             | The screen shows  | Tiles, ages, space, idle stock and accuracy have them | TC1 shows the figures                |
| AC2 | 30, 60, 90 or 180 days                                              | One is chosen     | The idle stock follows                                | TC2 lets the person choose the days  |
| AC3 | A zone without a capacity                                           | The screen shows  | It says so and not 0 percent                          | TC3 says when a zone has no capacity |
| AC4 | "Store", "Last buyer order", "Suggested action" and "Monthly email" | The screen shows  | Each is turned off with its reason                    | TC4 says what waits                  |
| AC5 | The shown figures                                                   | They are exported | The CSV file has the same ones                        | TC5 exports what is shown            |

## MG14: Web page for stock health

- **Tag:** Phase 1. **Covers:** INV-MIS.
- **Module:** `products/loomtiq/apps/web`
- **Goal:** The page has an address and a menu entry.
- **Contract:** None.
- **Generator:** none
- **Files:** `src/modules/inventory/stock-health-page.tsx` (new), `src/modules/inventory-routes.ts`, page spec
- **Copy this:** `src/modules/overview/executive-page.tsx` for the filters in the address
- **After:** MG13
- **Size:** about 80 lines
- **Review:** Usual review.

| AC  | Given                             | When               | Then                        | Test                                |
| --- | --------------------------------- | ------------------ | --------------------------- | ----------------------------------- |
| AC1 | The number of days in the address | The page is opened | It is chosen                | TC1 keeps the filter in the address |
| AC2 | A person without the permission   | The page is opened | Access is denied            | TC2 needs the permission            |
| AC3 | The finished page                 | It is compared     | The picture is on the issue | TC3 matches INV-MIS                 |

## MG1: Contract: quality figures by supplier

- **Tag:** Next. **Covers:** INS-MIS.
- **Module:** `core/contracts`
- **Goal:** The contract has the figures of the supplier quality page.
- **Contract:** This task is the contract.
- **Generator:** none
- **Files:** `src/quality-supplier-measures.ts` (new), `src/index.ts`, `tests/`
- **Copy this:** `src/quality-measures.ts` and `comparedSchema` in `src/report-period.ts`
- **After:** nothing in this plan
- **Out of scope:** Money, sharing with a supplier.
- **Size:** about 130 lines
- **Review:** Usual review.

| AC  | Given                             | When         | Then                                                        | Test                               |
| --- | --------------------------------- | ------------ | ----------------------------------------------------------- | ---------------------------------- |
| AC1 | A supplier without a scored lot   | It is parsed | Its average is null and not 0                               | TC1 has no average without lots    |
| AC2 | More rejected than inspected lots | It is parsed | It is refused                                               | TC2 refuses a part above its whole |
| AC3 | The average score                 | It is parsed | It is called the headline measure and carries its own words | TC3 names no industry              |
| AC4 | An answer without a score         | It is parsed | The score is null                                           | TC4 works without a score          |

## MG2: Quality figures by supplier

- **Tag:** Next. **Covers:** INS-MIS.
- **Module:** `core/quality`
- **Goal:** The server gives how the lots of each supplier did.
- **Contract:** MG1.
- **Generator:** `query` for the figures
- **Files:** `application/read-supplier-quality.ts` (new), `infra/supplier-quality-queries.ts` (new), `api/measures.controller.ts`
- **Copy this:** `application/read-measures.ts` and `infra/measure-queries.ts`
- **After:** MG1
- **Order against other work:** `source` of a request changes in #1482: after it, and production output is left out.
- **Out of scope:** Concessions and shade: not recorded yet.
- **Size:** about 260 lines
- **Review:** Usual review.

| AC  | Given                                   | When                 | Then                                                                                 | Test                                   |
| --- | --------------------------------------- | -------------------- | ------------------------------------------------------------------------------------ | -------------------------------------- |
| AC1 | Two suppliers with lots in both periods | The figures are read | Each has lots, rejected lots, first-pass yield and average, beside the period before | TC1 compares two periods               |
| AC2 | A lot scored by another method          | The average is read  | That lot is left out of it                                                           | TC2 averages one measure only          |
| AC3 | Many lots                               | The figures are read | The number of statements is fixed                                                    | TC3 reads a fixed number of statements |

## MG3: Quality figures by week and by defect

- **Tag:** Next. **Covers:** INS-MIS.
- **Module:** `core/quality`
- **Goal:** The server gives the trend and the defects that weigh most.
- **Contract:** MG1.
- **Generator:** `query` for the trend
- **Files:** `application/read-quality-trend.ts` (new), `infra/quality-trend-queries.ts` (new), `api/measures.controller.ts`
- **Copy this:** MG2
- **After:** MG1
- **Order against other work:** After #1482.
- **Size:** about 230 lines
- **Review:** Usual review.

| AC  | Given                           | When                 | Then                                    | Test                           |
| --- | ------------------------------- | -------------------- | --------------------------------------- | ------------------------------ |
| AC1 | Twelve weeks, one without a lot | The trend is read    | That week is null                       | TC1 leaves an empty week empty |
| AC2 | Seven kinds of defect           | The largest are read | Five are named and the rest are "other" | TC2 names the five largest     |
| AC3 | A voided defect                 | The figures are read | It counts nowhere                       | TC3 leaves out a voided defect |

## MG4: Supplier score from weights in the pack

- **Tag:** Next. **Covers:** INS-MIS.
- **Module:** `core/quality`
- **Goal:** A supplier gets a score and a grade by the weights and bands of a pack topic.
- **Contract:** MG1.
- **Generator:** none
- **Files:** `domain/scorecard/supplier-score.ts` (new), `domain/pack/scorecard-pack.ts` (new), `domain/pack/index.ts`, `application/read-supplier-quality.ts` (from MG2)
- **Copy this:** `domain/scoring/characteristic-limits-method.ts` for a pure function
- **After:** MG2
- **Order against other work:** `domain/pack/` is also changed by lane I and P tasks on quality: keep both additions.
- **Out of scope:** Anything about samples (W19), weights per tenant (W12), showing it to suppliers.
- **Size:** about 280 lines
- **Review:** Usual review.

| AC  | Given                             | When                    | Then                                                             | Test                                   |
| --- | --------------------------------- | ----------------------- | ---------------------------------------------------------------- | -------------------------------------- |
| AC1 | Weights that do not add up to 100 | The pack is checked     | They are refused, naming the sum                                 | TC1 refuses weights that do not add up |
| AC2 | A part without data               | The score is worked out | The other weights are scaled, and with no part there is no score | TC2 scales missing parts               |
| AC3 | A score on the edge of two bands  | The grade is worked out | It takes the better one                                          | TC3 takes the better grade on an edge  |
| AC4 | Any order of the same input       | The score is worked out | It is the same exact decimal                                     | TC4 gives an exact score               |

## MG5: Pack data: supplier score weights for apparel

- **Tag:** Next. **Covers:** INS-MIS.
- **Module:** `packs/industry/apparel`
- **Goal:** The pack sets the weights, the bands and the margin of the trend.
- **Contract:** None: the topic of MG4.
- **Generator:** none
- **Files:** `quality/scorecard.json` (new), `i18n/en.json`, `CHANGELOG.md`, `pack.json` for the version
- **Copy this:** `quality/defects.json`
- **After:** MG4
- **Out of scope:** Any code. The numbers are examples until the client confirms them.
- **Size:** about 40 lines
- **Review:** Usual review.

| AC  | Given                      | When                    | Then                       | Test                      |
| --- | -------------------------- | ----------------------- | -------------------------- | ------------------------- |
| AC1 | Weights that add up to 100 | `pnpm packs:check` runs | It passes                  | TC1 passes the pack check |
| AC2 | A band without its words   | `pnpm packs:check` runs | It fails and names the key | TC2 names a missing word  |

## MG6: Pack data: supplier score weights for paints

- **Tag:** Next. **Covers:** INS-MIS.
- **Module:** `packs/industry/paints`
- **Goal:** The pack sets the weights, the bands and the margin of the trend.
- **Contract:** None: the topic of MG4.
- **Generator:** none
- **Files:** `quality/scorecard.json` (new), `i18n/en.json`, `CHANGELOG.md`, `pack.json` for the version
- **Copy this:** `quality/defects.json`
- **After:** MG4
- **Order against other work:** After #1560, in the same `CHANGELOG.md`.
- **Out of scope:** Any code. The numbers are examples until the client confirms them.
- **Size:** about 40 lines
- **Review:** Usual review.

| AC  | Given                      | When                    | Then                       | Test                      |
| --- | -------------------------- | ----------------------- | -------------------------- | ------------------------- |
| AC1 | Weights that add up to 100 | `pnpm packs:check` runs | It passes                  | TC1 passes the pack check |
| AC2 | A band without its words   | `pnpm packs:check` runs | It fails and names the key | TC2 names a missing word  |

## MG7: The host loads the supplier score weights

- **Tag:** Next. **Covers:** INS-MIS.
- **Module:** `products/loomtiq/apps/api`
- **Goal:** Quality gets the weights of the edition that runs.
- **Contract:** None: the topic of MG4.
- **Generator:** none
- **Files:** `src/modules/pack-source.ts`, `src/modules/ports.ts`, `src/modules/apparel-quality.spec.ts`
- **Copy this:** How `qualityPackTopics` is loaded in the same files
- **After:** MG4, MG5
- **Order against other work:** `pack-source.ts` is also changed by #1457.
- **Size:** about 60 lines
- **Review:** Usual review.

| AC  | Given                        | When                                    | Then                                | Test                      |
| --- | ---------------------------- | --------------------------------------- | ----------------------------------- | ------------------------- |
| AC1 | The apparel edition          | The supplier figures are read           | Each supplier with data has a score | TC1 serves a score        |
| AC2 | An edition without the topic | The API starts and the figures are read | The score is null                   | TC2 works without weights |

## MG8: Supplier quality screen

- **Tag:** Next. **Covers:** INS-MIS.
- **Module:** `core/quality` (`ui/`)
- **Goal:** A quality head sees which suppliers deliver good lots.
- **Contract:** MG1.
- **Generator:** `screen` for the page
- **Files:** `ui/supplier-quality-screen.tsx` (new), `ui/supplier-quality-table.tsx` (new), `ui/quality-trend-card.tsx` (new), `ui/http-measures-api.ts` (new) and its memory version, stories, catalogue keys `quality.mis.*`
- **Copy this:** `products/loomtiq/apps/web/src/modules/overview/executive-page.tsx`
- **After:** MG2, MG3
- **Size:** about 390 lines
- **Review:** Usual review.

| AC  | Given                                            | When              | Then                                                          | Test                      |
| --- | ------------------------------------------------ | ----------------- | ------------------------------------------------------------- | ------------------------- |
| AC1 | Figures for three suppliers                      | The screen shows  | The table ranks them, with score and trend where there is one | TC1 ranks the suppliers   |
| AC2 | A supplier                                       | It is selected    | Tiles, trend and defects follow it                            | TC2 filters by supplier   |
| AC3 | "Concessions", "Buyer" and "Share with supplier" | The screen shows  | Each is turned off with its reason                            | TC3 says what waits       |
| AC4 | A card that fails                                | The screen shows  | The others still show                                         | TC4 keeps the other cards |
| AC5 | The shown figures                                | They are exported | The CSV file has the same ones                                | TC5 exports what is shown |

## MG9: Web page for supplier quality

- **Tag:** Next. **Covers:** INS-MIS.
- **Module:** `products/loomtiq/apps/web`
- **Goal:** The page has an address and a menu entry.
- **Contract:** None.
- **Generator:** none
- **Files:** `src/modules/quality/supplier-quality-page.tsx` (new), `src/modules/quality-routes.ts`, page spec
- **Copy this:** `src/modules/overview/executive-page.tsx` for the filters in the address
- **After:** MG8
- **Order against other work:** `quality-routes.ts` is also changed by #1474.
- **Size:** about 80 lines
- **Review:** Usual review.

| AC  | Given                                  | When               | Then                        | Test                                 |
| --- | -------------------------------------- | ------------------ | --------------------------- | ------------------------------------ |
| AC1 | A period and a supplier in the address | The page is opened | Both are chosen             | TC1 keeps the filters in the address |
| AC2 | A person without the permission        | The page is opened | Access is denied            | TC2 needs the permission             |
| AC3 | The finished page                      | It is compared     | The picture is on the issue | TC3 matches INS-MIS                  |
