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

| AC  | Given                                                     | When            | Then                                                                             | Test                                       |
| --- | --------------------------------------------------------- | --------------- | -------------------------------------------------------------------------------- | ------------------------------------------ |
| AC1 | Age bands in any number, each with its first and last day | They are parsed | The bands come with the answer, and their parts add up to the whole              | TC1 takes the bands from the answer        |
| AC2 | The question for stock that did not move                  | It is parsed    | The caller names the days, and the answer lists the choices that the pack offers | TC2 takes the days from the pack's choices |
| AC3 | A zone without a capacity                                 | It is parsed    | Its share is null and not 0                                                      | TC3 has no share without a capacity        |

## MG12: How full the zones are, and how exact the counts were

- **Tag:** Phase 1. **Covers:** INV-MIS; P16, P17.
- **Module:** `core/inventory`
- **Goal:** The server gives units against capacity per zone, and accuracy per month.
- **Contract:** MG10.
- **Generator:** `query` for the space
- **Files:** `application/read-space-and-accuracy.ts` (new), `infra/place-fill-queries.ts` (from ST28), `api/measures.controller.ts`
- **Copy this:** `application/read-count-measures.ts`
- **After:** MG10, ST28
- **Out of scope:** Raw SQL.
- **Size:** about 180 lines
- **Review:** Usual review.

| AC  | Given                              | When                 | Then                                                            | Test                                   |
| --- | ---------------------------------- | -------------------- | --------------------------------------------------------------- | -------------------------------------- |
| AC1 | Places with and without a capacity | The space is read    | The share uses the first, and the number of the others is given | TC1 counts only places with a capacity |
| AC2 | Six months, one without a count    | The accuracy is read | That month is null                                              | TC2 leaves an empty month empty        |
| AC3 | Many places                        | The figures are read | The number of statements is fixed                               | TC3 reads a fixed number of statements |

## MG21: The age bands and the idle days come from the pack

- **Tag:** Phase 1. **Covers:** INV-MIS.
- **Module:** `core/inventory`
- **Goal:** Inventory reads from a pack topic how stock is grouped by age, and after how many days it counts as idle.
- **Contract:** MG10.
- **Generator:** none
- **Files:** `domain/stock-health-pack.ts` (new), `domain/stock-states-pack.ts` (the topic joins `inventoryPackTopics`), `domain/index.ts`, `index.ts`, `README.md`
- **Copy this:** `domain/stock-count-pack.ts`
- **After:** MG10
- **Out of scope:** The figures (MG11).
- **Size:** about 130 lines
- **Review:** Usual review.

| AC  | Given                                          | When                | Then                              | Test                            |
| --- | ---------------------------------------------- | ------------------- | --------------------------------- | ------------------------------- |
| AC1 | Bands that follow each other from day 0        | The pack is checked | They are accepted                 | TC1 accepts bands without a gap |
| AC2 | Bands with a gap or an overlap                 | The pack is checked | They are refused, naming the band | TC2 refuses a gap or an overlap |
| AC3 | A choice of idle days below 1, or listed twice | The pack is checked | It is refused, naming the days    | TC3 refuses wrong days          |

## MG11: How old the stock is, and what did not move

- **Tag:** Phase 1. **Covers:** INV-MIS; P17.
- **Module:** `core/inventory`
- **Goal:** The server gives stock by age and the lines that wait longest.
- **Contract:** MG10.
- **Generator:** `query` for the ages
- **Files:** `application/read-stock-age.ts` (new), `infra/stock-age-queries.ts` (new), `application/ports.ts`, `api/measures.controller.ts`
- **Copy this:** `application/read-stock-measures.ts` and `infra/measure-queries.ts`
- **After:** MG10, MG21
- **Order against other work:** Lane U's #1566 and #1570 add ledger columns that it does not read.
- **Out of scope:** Raw SQL. Stock value, a suggested action, a past date.
- **Size:** about 320 lines
- **Review:** Usual review.

| AC  | Given                                                       | When                    | Then                                                                   | Test                                   |
| --- | ----------------------------------------------------------- | ----------------------- | ---------------------------------------------------------------------- | -------------------------------------- |
| AC1 | Stock received on different days, and the bands of the pack | Its age is read         | Each package is in the band of its first receipt on the branch's date  | TC1 counts age from the first receipt  |
| AC2 | Stock returned from production                              | Its age is read         | It keeps the date of its first receipt                                 | TC2 keeps the date after a return      |
| AC3 | Lines that did not move for the asked days                  | The ten oldest are read | Each has item, lot, quantity and last movement                         | TC3 lists what waits longest           |
| AC4 | A seeded branch of 5,000 lines                              | The figures are read    | The number of statements is fixed                                      | TC4 reads a fixed number of statements |
| AC5 | A pack without the topic                                    | The ages are read       | The answer says that no bands are set, and the lines still come by age | TC5 works without bands                |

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

| AC  | Given                                                                  | When              | Then                                                  | Test                                 |
| --- | ---------------------------------------------------------------------- | ----------------- | ----------------------------------------------------- | ------------------------------------ |
| AC1 | The figures of a branch                                                | The screen shows  | Tiles, ages, space, idle stock and accuracy have them | TC1 shows the figures                |
| AC2 | The days that the pack offers                                          | One is chosen     | The idle stock follows                                | TC2 offers the days of the pack      |
| AC3 | A zone without a capacity                                              | The screen shows  | It says so and not 0 percent                          | TC3 says when a zone has no capacity |
| AC4 | "Store", "Last customer order", "Suggested action" and "Monthly email" | The screen shows  | Each is turned off with its reason                    | TC4 says what waits                  |
| AC5 | The shown figures                                                      | They are exported | The CSV file has the same ones                        | TC5 exports what is shown            |

## MG22: Pack data: age bands and idle days for apparel

- **Tag:** Phase 1. **Covers:** INV-MIS.
- **Module:** `packs/industry/apparel`
- **Goal:** The pack sets the bands and the days.
- **Contract:** None: the topic of MG21.
- **Generator:** none
- **Files:** `inventory/stock-health.json` (new), `i18n/en.json`, `CHANGELOG.md`, `pack.json` for the version
- **Copy this:** `inventory/allocation-policy.json`
- **After:** MG21
- **Out of scope:** Any code. The numbers are examples until the client confirms them.
- **Size:** about 40 lines
- **Review:** Usual review.

| AC  | Given                                       | When                    | Then                       | Test                      |
| --- | ------------------------------------------- | ----------------------- | -------------------------- | ------------------------- |
| AC1 | The six bands and the 90 days of the mockup | `pnpm packs:check` runs | It passes                  | TC1 passes the pack check |
| AC2 | A band without its words                    | `pnpm packs:check` runs | It fails and names the key | TC2 names a missing word  |

## MG23: Pack data: age bands and idle days for paints

- **Tag:** Phase 1. **Covers:** INV-MIS.
- **Module:** `packs/industry/paints`
- **Goal:** The pack sets the bands and the days.
- **Contract:** None: the topic of MG21.
- **Generator:** none
- **Files:** `inventory/stock-health.json` (new), `i18n/en.json`, `CHANGELOG.md`, `pack.json` for the version
- **Copy this:** `inventory/allocation-policy.json`
- **After:** MG21
- **Out of scope:** Any code. The numbers are examples until the client confirms them.
- **Size:** about 40 lines
- **Review:** Usual review.

| AC  | Given                    | When                    | Then                       | Test                      |
| --- | ------------------------ | ----------------------- | -------------------------- | ------------------------- |
| AC1 | Example bands and days   | `pnpm packs:check` runs | It passes                  | TC1 passes the pack check |
| AC2 | A band without its words | `pnpm packs:check` runs | It fails and names the key | TC2 names a missing word  |

## MG24: The host loads the age bands and the idle days

- **Tag:** Phase 1. **Covers:** INV-MIS.
- **Module:** `products/loomtiq/apps/api`
- **Goal:** Inventory gets the numbers of the edition that runs.
- **Contract:** None: the topic of MG21.
- **Generator:** none
- **Files:** `src/modules/pack-source.ts`, `src/modules/ports.ts`, `src/modules/ports.spec.ts`
- **Copy this:** How `stockCountPackSchema` is loaded in the same files
- **After:** MG11, MG22
- **Out of scope:** The words and the topic itself (MG21, MG22).
- **Size:** about 70 lines
- **Review:** Usual review.

| AC  | Given                        | When                    | Then                               | Test                                |
| --- | ---------------------------- | ----------------------- | ---------------------------------- | ----------------------------------- |
| AC1 | The apparel edition          | The stock ages are read | They come in the bands of its pack | TC1 serves the bands of the edition |
| AC2 | An edition without the topic | The API starts          | It starts, and no bands are set    | TC2 starts without the topic        |

## MG14: Web page for stock health

- **Tag:** Phase 1. **Covers:** INV-MIS.
- **Module:** `products/loomtiq/apps/web`
- **Goal:** The page has an address and a menu entry.
- **Contract:** None.
- **Generator:** none
- **Files:** `src/modules/inventory/stock-health-page.tsx` (new), `src/modules/inventory-routes.ts`, page spec
- **Copy this:** `src/modules/overview/executive-page.tsx` for the filters in the address
- **After:** MG13, MG24
- **Out of scope:** The figures and the screen (MG11, MG12, MG13).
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

| AC  | Given                             | When         | Then                                                           | Test                               |
| --- | --------------------------------- | ------------ | -------------------------------------------------------------- | ---------------------------------- |
| AC1 | A period                          | It is parsed | It is a number of whole months, with the same number before it | TC1 counts in whole months         |
| AC2 | A supplier without a scored lot   | It is parsed | Its average is null and not 0                                  | TC2 has no average without lots    |
| AC3 | More rejected than inspected lots | It is parsed | It is refused                                                  | TC3 refuses a part above its whole |
| AC4 | The average score                 | It is parsed | It is called the headline measure and carries its own words    | TC4 names no industry              |
| AC5 | An answer without a score         | It is parsed | The score is null                                              | TC5 works without a score          |

## MG3: Quality figures by week and by defect

- **Tag:** Next. **Covers:** INS-MIS.
- **Module:** `core/quality`
- **Goal:** The server gives the trend and the defects that weigh most.
- **Contract:** MG1.
- **Generator:** `query` for the trend
- **Files:** `application/read-quality-trend.ts` (new), `infra/quality-trend-queries.ts` (new), `api/measures.controller.ts`
- **Copy this:** `application/read-measures.ts` and `infra/measure-queries.ts`
- **After:** MG1
- **Out of scope:** The figures per supplier (MG2): they come from the read model. These two are a trend of the branch and no part of the scorecard.
- **Size:** about 230 lines
- **Review:** Usual review.

| AC  | Given                           | When                 | Then                                    | Test                           |
| --- | ------------------------------- | -------------------- | --------------------------------------- | ------------------------------ |
| AC1 | Twelve weeks, one without a lot | The trend is read    | That week is null                       | TC1 leaves an empty week empty |
| AC2 | Seven kinds of defect           | The largest are read | Five are named and the rest are "other" | TC2 names the five largest     |
| AC3 | A voided defect                 | The figures are read | It counts nowhere                       | TC3 leaves out a voided defect |

## MG15: Contract: the events of a lot result and a decision

- **Tag:** Next. **Covers:** INS-MIS; ADR-0026 decision 9.
- **Module:** `core/contracts`
- **Goal:** Quality can tell others that a lot was judged or decided.
- **Contract:** This task is the contract.
- **Generator:** none
- **Files:** `src/quality-events.ts` (new), `src/index.ts`, `tests/`
- **Copy this:** `src/purchasing-events.ts`
- **After:** nothing in this plan
- **Out of scope:** Purchasing's event.
- **Size:** about 130 lines
- **Review:** Usual review.

| AC  | Given                   | When                | Then                                                                                                                               | Test                       |
| --- | ----------------------- | ------------------- | ---------------------------------------------------------------------------------------------------------------------------------- | -------------------------- |
| AC1 | A lot result            | Its event is parsed | It has the event id, the request, supplier, item, item class or null, business date, verdict and the headline measure as a decimal | TC1 describes a lot result |
| AC2 | A decision              | Its event is parsed | It has each part with its action, quantity and unit                                                                                | TC2 describes a decision   |
| AC3 | An event without its id | It is parsed        | It is refused                                                                                                                      | TC3 needs an event id      |

## MG16: Quality has an outbox

- **Tag:** Next. **Covers:** INS-MIS.
- **Module:** `core/quality`
- **Goal:** Quality keeps its events in a table that is written with the change itself.
- **Contract:** MG15.
- **Generator:** `migration` for the table
- **Files:** `infra/outbox-schema.ts` (new), `infra/outbox-repository.ts` (new), `infra/index.ts`, a new migration, `infra/migration.json`
- **Copy this:** `core/inventory/infra/outbox-schema.ts` and `core/inventory/infra/outbox-repository.ts`
- **After:** MG15
- **Order against other work:** Quality migration turn: after QA3.
- **Out of scope:** Writing events (MG17).
- **Size:** about 220 lines
- **Review:** An independent review, then **RBP reads it before it is merged**: a new table with its own row-level security.

| AC  | Given        | When                                    | Then                                              | Test                            |
| --- | ------------ | --------------------------------------- | ------------------------------------------------- | ------------------------------- |
| AC1 | Two tenants  | Each writes an event                    | Neither sees the other's                          | TC1 passes the two-tenant suite |
| AC2 | Three events | They are read in order after a position | They come once and in the order they were written | TC2 reads the events in order   |

## MG17: A lot result and a decision write their event

- **Tag:** Next. **Covers:** INS-MIS.
- **Module:** `core/quality`
- **Goal:** Each judged or decided lot leaves one event, in the same transaction.
- **Contract:** MG15.
- **Generator:** none
- **Files:** `application/quality-events.ts` (new), `application/record-result.ts`, `application/record-receipt-result.ts`, `application/decide-disposition.ts`, `application/ports.ts` (the item lookup also gives the item class), `README.md`
- **Copy this:** `core/inventory/application/movement-events.ts`
- **After:** MG16
- **Order against other work:** `application/decide-disposition.ts` is also changed by QS22, QS23 and QS24: one at a time, keep both additions.
- **Out of scope:** Changing what a decision posts.
- **Size:** about 260 lines
- **Review:** An independent review, then **RBP reads it before it is merged**: it is on the path that decides held stock.

| AC  | Given                             | When                | Then                                | Test                                      |
| --- | --------------------------------- | ------------------- | ----------------------------------- | ----------------------------------------- |
| AC1 | A lot that gets its result        | The command commits | There is one event with that result | TC1 writes a result event                 |
| AC2 | A decision that inventory refuses | The command fails   | There is no event                   | TC2 writes nothing when the command fails |
| AC3 | The same command twice            | It is sent          | There is one event                  | TC3 writes one event per command          |
| AC4 | The existing decision suites      | They run            | They pass unchanged                 | TC4 changes no decision                   |

## MG18: The supplier figures as a read model

- **Tag:** Next. **Covers:** INS-MIS; ADR-0026 decision 9.
- **Module:** `core/quality`
- **Goal:** `supplier_period_stat` holds the figures of a supplier, item class and month, projected from the events.
- **Contract:** MG15.
- **Generator:** `migration` for the table
- **Files:** `infra/supplier-period-schema.ts` (new), `infra/supplier-period-repository.ts` (new), `application/project-supplier-period.ts` (new), a new migration, `infra/migration.json`, `README.md`
- **Copy this:** `design/quality-design.md` section 9 for the columns; `core/inventory/infra/outbox-schema.ts` for a table and its policies
- **After:** MG16
- **Order against other work:** Quality migration turn: after MG16.
- **Out of scope:** The column `lots_received`: purchasing does not write its event yet, and no figure of INS-MIS needs it.
- **Size:** about 370 lines
- **Review:** An independent review, then **RBP reads it before it is merged**: a new table with its own row-level security.

| AC  | Given                                               | When                    | Then                                                                             | Test                                 |
| --- | --------------------------------------------------- | ----------------------- | -------------------------------------------------------------------------------- | ------------------------------------ |
| AC1 | A lot result and its decision                       | They are projected      | The row of its supplier, class and month has them, by the branch's business date | TC1 projects a lot                   |
| AC2 | An event that was projected already                 | It comes again          | No figure changes                                                                | TC2 counts an event once             |
| AC3 | A request for production output, without a supplier | Its result is projected | No row changes                                                                   | TC3 leaves out what no supplier sent |
| AC4 | Two tenants                                         | Both are projected      | Neither sees the other's rows                                                    | TC4 passes the two-tenant suite      |

## MG2: Quality figures by supplier, from the read model

- **Tag:** Next. **Covers:** INS-MIS.
- **Module:** `core/quality`
- **Goal:** The server gives how the lots of each supplier did, month by month.
- **Contract:** MG1.
- **Generator:** `query` for the figures
- **Files:** `application/read-supplier-quality.ts` (new), `infra/supplier-period-queries.ts` (new), `api/measures.controller.ts`
- **Copy this:** `application/read-measures.ts` and `infra/measure-queries.ts`
- **After:** MG1, MG18
- **Out of scope:** Concessions and shade: not recorded yet.
- **Size:** about 230 lines
- **Review:** Usual review.

| AC  | Given                                   | When                 | Then                                                                                 | Test                                 |
| --- | --------------------------------------- | -------------------- | ------------------------------------------------------------------------------------ | ------------------------------------ |
| AC1 | Two suppliers with lots in both periods | The figures are read | Each has lots, rejected lots, first-pass yield and average, beside the period before | TC1 compares two periods             |
| AC2 | A lot scored by another method          | The average is read  | That lot is left out of it                                                           | TC2 averages one measure only        |
| AC3 | The figures of a year                   | They are read        | Only `supplier_period_stat` is read, in one statement                                | TC3 reads the read model only        |
| AC4 | A branch or supplier without a row      | The figures are read | It is left out, not shown as zero                                                    | TC4 leaves out what it does not know |

## MG4: Supplier score from weights in the pack

- **Tag:** Next. **Covers:** INS-MIS.
- **Module:** `core/quality`
- **Goal:** A supplier gets a score and a grade by the weights and bands of a pack topic.
- **Contract:** MG1.
- **Generator:** none
- **Files:** `domain/scorecard/supplier-score.ts` (new), `domain/pack/scorecard-pack.ts` (new), `domain/pack/index.ts`, `application/read-supplier-quality.ts` (from MG2)
- **Copy this:** `domain/scoring/characteristic-limits-method.ts` for a pure function
- **After:** MG2
- **Out of scope:** Anything about samples (QS10 to QS18), weights per tenant (W12), showing it to suppliers. It reads what MG2 reads: no query of its own.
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
- **Out of scope:** The words and the topic itself (MG4, MG5).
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
- **Out of scope:** Sharing (W2), concessions (W1). A CSV is the only export.
- **Size:** about 390 lines
- **Review:** Usual review.

| AC  | Given                                                      | When              | Then                                                          | Test                              |
| --- | ---------------------------------------------------------- | ----------------- | ------------------------------------------------------------- | --------------------------------- |
| AC1 | Figures for three suppliers                                | The screen shows  | The table ranks them, with score and trend where there is one | TC1 ranks the suppliers           |
| AC2 | A supplier                                                 | It is selected    | Tiles, trend and defects follow it                            | TC2 filters by supplier           |
| AC3 | "Concessions", "Customer" and "Share with supplier"        | The screen shows  | Each is turned off with its reason                            | TC3 says what waits               |
| AC4 | A card that fails                                          | The screen shows  | The others still show                                         | TC4 keeps the other cards         |
| AC5 | The shown figures                                          | They are exported | The CSV file has the same ones                                | TC5 exports what is shown         |
| AC6 | Figures that start in a later month than the chosen period | The screen shows  | It names the month they start                                 | TC6 says from when it has figures |

## MG19: Rebuild the supplier figures from the events

- **Tag:** Next. **Covers:** INS-MIS.
- **Module:** `core/quality`
- **Goal:** The read model can be thrown away and made again, with the projection of MG18.
- **Contract:** None.
- **Generator:** none
- **Files:** `application/rebuild-supplier-period.ts` (new), `index.ts`, `README.md`
- **Copy this:** `core/inventory/application/prune-outbox-events.ts` for a system job per tenant
- **After:** MG18
- **Out of scope:** Lots that were decided before MG17: they left no event. The page says from which month its figures start.
- **Size:** about 180 lines
- **Review:** Usual review.

| AC  | Given                         | When            | Then                             | Test                                              |
| --- | ----------------------------- | --------------- | -------------------------------- | ------------------------------------------------- |
| AC1 | A projection with 200 events  | It is rebuilt   | Every row equals the one before  | TC1 gives the same figures as the live projection |
| AC2 | A rebuild that stops half way | It is run again | The figures are right            | TC2 can be run again                              |
| AC3 | One tenant                    | It is rebuilt   | The rows of others do not change | TC3 rebuilds one tenant                           |

## MG20: The host runs the projection

- **Tag:** Next. **Covers:** INS-MIS.
- **Module:** `products/loomtiq/apps/api`
- **Goal:** New events reach the figures within a minute.
- **Contract:** None.
- **Generator:** none
- **Files:** `src/system/supplier-period-providers.ts` (new), `src/app.module.ts`, `src/modules/ports.ts` (the item class in the item lookup), specs
- **Copy this:** `src/system/outbox-prune-providers.ts` and `src/system/pass-worker.ts`
- **After:** MG17, MG18
- **Out of scope:** A new server or schedule: it runs inside the API, like the job it copies.
- **Size:** about 170 lines
- **Review:** Usual review.

| AC  | Given                       | When               | Then                                               | Test                        |
| --- | --------------------------- | ------------------ | -------------------------------------------------- | --------------------------- |
| AC1 | A decided lot               | The next pass runs | The supplier's figures have it                     | TC1 projects new events     |
| AC2 | One tenant whose pass fails | The pass runs      | The others are projected and the failure is logged | TC2 keeps the other tenants |
| AC3 | An edition without quality  | The API starts     | There is no such job                               | TC3 runs only with quality  |

## MG9: Web page for supplier quality

- **Tag:** Next. **Covers:** INS-MIS.
- **Module:** `products/loomtiq/apps/web`
- **Goal:** The page has an address and a menu entry.
- **Contract:** None.
- **Generator:** none
- **Files:** `src/modules/quality/supplier-quality-page.tsx` (new), `src/modules/quality-routes.ts`, page spec
- **Copy this:** `src/modules/overview/executive-page.tsx` for the filters in the address
- **After:** MG8, MG20
- **Order against other work:** `quality-routes.ts` is also changed by #1474.
- **Out of scope:** The figures and the screen (MG2, MG3, MG8).
- **Size:** about 80 lines
- **Review:** Usual review.

| AC  | Given                                  | When               | Then                        | Test                                 |
| --- | -------------------------------------- | ------------------ | --------------------------- | ------------------------------------ |
| AC1 | A period and a supplier in the address | The page is opened | Both are chosen             | TC1 keeps the filters in the address |
| AC2 | A person without the permission        | The page is opened | Access is denied            | TC2 needs the permission             |
| AC3 | The finished page                      | It is compared     | The picture is on the issue | TC3 matches INS-MIS                  |
