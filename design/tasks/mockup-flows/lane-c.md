# Lane C: Quality

Tasks are listed in the order they are built. "After" holds real needs only: a task whose needs are merged can start, whatever stands above it. The rules for every task and what waits are in [the mockup flows plan](../../mockup-flows-plan.md). A test is named after its row, for example `#123 TC1 keeps a trimmed note`.

## QA1: Scoring method that counts defects against accept and reject numbers

- **Tag:** Phase 1. **Covers:** INS-Standards "Ac / Re"; P11; ADR-0026 decision 5.
- **Module:** `core/quality`
- **Goal:** A lot passes or fails by how many defects of each class it has (`acceptance_count`).
- **Contract:** None: it fills the contract in `domain/scoring/method.ts`.
- **Generator:** none
- **Files:** `domain/scoring/acceptance-count-method.ts` (new), `domain/scoring/acceptance-count-params.ts` (new), `domain/scoring/registry.ts`, `domain/index.ts`, tests
- **Copy this:** `domain/scoring/characteristic-limits-method.ts` and its parameters file
- **After:** nothing in this plan
- **Order against other work:** After #1418 and #1419, which open screens by scoring method.
- **Out of scope:** Choosing numbers from the lot size, and pack standards that use the method: both need sampling (W19). The class codes come from the standard's parameters. Core and its fixtures name none.
- **Size:** about 260 lines
- **Review:** Usual review.

| AC  | Given                                                     | When                                 | Then                                                          | Test                                                           |
| --- | --------------------------------------------------------- | ------------------------------------ | ------------------------------------------------------------- | -------------------------------------------------------------- |
| AC1 | A class code of the parameters with accept 2 and reject 3 | The lot has 2, then 3, defects of it | It passes, then fails                                         | TC1 passes at the accept number and fails at the reject number |
| AC2 | Two class codes, one of which fails                       | The lot is scored                    | The verdict is fail, naming the code, its count and its limit | TC2 takes the worst class                                      |
| AC3 | The same defects in another order                         | The lot is scored                    | The result is the same                                        | TC3 does not depend on the order                               |
| AC4 | An accept number that is not below its reject number      | The parameters are read              | They are refused, naming the class code                       | TC4 refuses numbers that overlap                               |
| AC5 | A defect whose class code the parameters lack             | The lot is scored                    | It is refused, naming the code                                | TC5 refuses an unknown class                                   |

## QA2: Contract: assignment, the worklist figures and the last result of a unit

- **Tag:** Phase 1. **Covers:** INS-Worklist, MOB-Lookup.
- **Module:** `core/contracts`
- **Goal:** Quality's contract has who a request is given to, what is due, and how a unit scored last.
- **Contract:** This task is the contract.
- **Generator:** none
- **Files:** `src/quality-request.ts`, `src/quality-result.ts`, `src/quality-worklist-summary.ts` (new), `src/index.ts`, `tests/`
- **Copy this:** How `unitCount` was added to `worklistRowSchema`
- **After:** nothing in this plan
- **Order against other work:** `src/index.ts` is shared with #1481: keep both additions.
- **Out of scope:** Samples, more units, defect photos (W19).
- **Size:** about 170 lines
- **Review:** Usual review.

| AC  | Given                                                    | When         | Then                                                                  | Test                                     |
| --- | -------------------------------------------------------- | ------------ | --------------------------------------------------------------------- | ---------------------------------------- |
| AC1 | A worklist page from before this change                  | It is parsed | It parses and nobody is assigned                                      | TC1 reads an older worklist              |
| AC2 | An assignment without a `commandId` or a request version | It is parsed | It is refused, naming the field                                       | TC2 needs an id and a version            |
| AC3 | A summary without any decision yet                       | It is parsed | The median turnaround is null and not 0                               | TC3 has no turnaround without a decision |
| AC4 | A unit's last result                                     | It is parsed | It has the figure with its words, the grade, the verdict and the date | TC4 describes a last result              |

## QA3: Give an inspection request to a person

- **Tag:** Mockup. **Covers:** INS-Worklist.
- **Module:** `core/quality`
- **Goal:** A request can be assigned, moved to someone else and cleared.
- **Contract:** QA2.
- **Generator:** `command` for the assignment, `migration` for the column
- **Files:** `infra/schema.ts` and a new migration (one nullable column), `infra/request-repository.ts`, `application/assign-request.ts` (new), `infra/worklist-queries.ts`, `domain/permissions.ts`, `api/quality.controller.ts`, `README.md`
- **Copy this:** `application/create-request.ts`
- **After:** QA2
- **Order against other work:** Quality migration turn: after #1482 and #1483.
- **Out of scope:** Messages, shifts.
- **Size:** about 330 lines
- **Review:** Usual review.

| AC  | Given                                                | When                   | Then                           | Test                         |
| --- | ---------------------------------------------------- | ---------------------- | ------------------------------ | ---------------------------- |
| AC1 | An open request and a person with the new permission | It is assigned         | The worklist names that person | TC1 assigns a request        |
| AC2 | A request that changed meanwhile                     | An old version is sent | It is refused as a conflict    | TC2 refuses an old version   |
| AC3 | A decided or cancelled request                       | It is assigned         | It is refused                  | TC3 refuses a closed request |
| AC4 | Requests assigned to me, started by me, and neither  | My work is read        | The first two are listed       | TC4 lists my work            |
| AC5 | The same command twice                               | It is sent             | There is one audit entry       | TC5 assigns once             |

## QA4: What is due, late and how long inspections take

- **Tag:** Mockup. **Covers:** INS-Worklist.
- **Module:** `core/quality`
- **Goal:** The server gives the four figures above the worklist.
- **Contract:** QA2.
- **Generator:** `query` for the summary
- **Files:** `application/read-worklist-summary.ts` (new), `infra/worklist-queries.ts`, `api/quality.controller.ts`
- **Copy this:** `application/read-measures.ts`
- **After:** QA2
- **Out of scope:** A target per standard.
- **Size:** about 220 lines
- **Review:** Usual review.

| AC  | Given                                                           | When                | Then                                           | Test                                   |
| --- | --------------------------------------------------------------- | ------------------- | ---------------------------------------------- | -------------------------------------- |
| AC1 | Requests due yesterday, today and tomorrow on the branch's date | The summary is read | Overdue is 1 and due today is 1                | TC1 counts by the branch's date        |
| AC2 | Three first decisions in the last 30 days                       | The summary is read | The median runs from request to first decision | TC2 gives the median turnaround        |
| AC3 | A branch without requests                                       | The summary is read | The counts are 0 and the median is null        | TC3 has no median without decisions    |
| AC4 | 5,000 requests                                                  | The summary is read | The number of statements is fixed              | TC4 reads a fixed number of statements |

## QA5: Worklist: the four tiles show figures

- **Tag:** Mockup. **Covers:** INS-Worklist.
- **Module:** `core/quality` (`ui/`)
- **Goal:** The tiles show what is due, late, waiting and how long it takes.
- **Contract:** QA2.
- **Generator:** none
- **Files:** `ui/worklist-tiles.tsx`, `ui/worklist-tile-figures.ts`, `ui/quality-read-api.ts`, `ui/http-quality-api.ts`, `ui/memory-quality-read-api.ts`, stories, catalogue keys `quality.tile.*`
- **Copy this:** The Awaiting decision tile
- **After:** QA4
- **Out of scope:** "My work" and "Team" are built already. "Request material" stays turned off (W21).
- **Size:** about 150 lines
- **Review:** Usual review.

| AC  | Given                      | When            | Then                                                      | Test                                    |
| --- | -------------------------- | --------------- | --------------------------------------------------------- | --------------------------------------- |
| AC1 | A summary with all figures | The board shows | Each tile has its figure and the oldest late one is named | TC1 shows the figures                   |
| AC2 | A median that is null      | The board shows | The tile has a dash and its reason                        | TC2 says why a figure is missing        |
| AC3 | A summary that fails       | The board shows | The cards still show and the tiles say so                 | TC3 keeps the board when the tiles fail |

## QA6: Worklist: assign from a card

- **Tag:** Mockup. **Covers:** INS-Worklist.
- **Module:** `core/quality` (`ui/`)
- **Goal:** A card shows who has the request, and a lead can change it.
- **Contract:** QA2.
- **Generator:** none
- **Files:** `ui/worklist-card.tsx`, `ui/worklist-card-actions.ts`, `ui/assign-request-dialog.tsx` (new), `ui/worklist-query.ts`, the memory API, stories, catalogue keys `quality.assign.*`
- **Copy this:** `ui/record-receipt-result-dialog.tsx`
- **After:** QA3
- **Out of scope:** The tabs "Yarn" and "Trims AQL": tabs come from the standards of the pack, which has only the 4-point standard (see section 4 of the plan).
- **Size:** about 260 lines
- **Review:** Usual review.

| AC  | Given                           | When              | Then                                             | Test                                |
| --- | ------------------------------- | ----------------- | ------------------------------------------------ | ----------------------------------- |
| AC1 | An unassigned request           | A lead assigns it | The card names the person                        | TC1 shows who has it                |
| AC2 | A person without the permission | The card shows    | There is no assign action                        | TC2 needs the permission            |
| AC3 | "My work" is chosen             | The board shows   | It lists what is assigned to me or started by me | TC3 uses the assignment for my work |
| AC4 | An assignment that conflicts    | It is sent        | The card is read again and says so               | TC4 recovers from a conflict        |

## QA7: Kit: marks along a length

- **Tag:** Mockup. **Covers:** INS-FourPoint.
- **Module:** `platform/ui`
- **Goal:** The kit can draw marks at their places along a measured length.
- **Contract:** None.
- **Generator:** none
- **Files:** `src/components/length-strip.tsx` (new), its spec and story, `src/form/entry.ts`, `DESIGN.md`
- **Copy this:** `src/components/stacked-meter.tsx`
- **After:** nothing in this plan
- **Out of scope:** Any word of an industry.
- **Size:** about 220 lines
- **Review:** Usual review.

| AC  | Given                                 | When               | Then                                            | Test                                  |
| --- | ------------------------------------- | ------------------ | ----------------------------------------------- | ------------------------------------- |
| AC1 | Marks at 0, half and the whole length | The strip is drawn | They stand at the start, the middle and the end | TC1 places each mark                  |
| AC2 | Two marks at the same place           | The strip is drawn | Both can be read                                | TC2 keeps marks at one place readable |
| AC3 | A screen reader                       | The strip is read  | It hears a list of place and word               | TC3 has a text form                   |
| AC4 | A mark beyond the length              | The strip is drawn | It throws, naming the place                     | TC4 refuses a mark beyond the end     |

## QA8: 4-point page: the defects along the roll

- **Tag:** Mockup. **Covers:** INS-FourPoint, TAB-FourPoint.
- **Module:** `products/loomtiq/modules/fabric-inspection`
- **Goal:** An inspector sees where on the roll its defects are.
- **Contract:** None.
- **Generator:** none
- **Files:** `ui/defects-along-roll.tsx` (new), `ui/capture-screen.tsx`, `ui/tablet-layout.tsx`, stories, catalogue keys under the module's prefix
- **Copy this:** `ui/defects-table.tsx` for the figures it reads
- **After:** QA7
- **Order against other work:** After #1419, which changes how the web opens the capture pages.
- **Out of scope:** Photos on a defect and the chosen sample (W19).
- **Size:** about 200 lines
- **Review:** Usual review.

| AC  | Given                                       | When           | Then                                             | Test                                        |
| --- | ------------------------------------------- | -------------- | ------------------------------------------------ | ------------------------------------------- |
| AC1 | Defects at 12 m and 60 m on a roll of 80 m  | The page shows | Both are marked at their metre with their points | TC1 marks each defect                       |
| AC2 | A roll without a measured length            | The page shows | The drawing says that the length is missing      | TC2 says when the length is missing         |
| AC3 | A voided defect                             | The page shows | It is not marked                                 | TC3 leaves out a voided defect              |
| AC4 | The finished page on a desktop and a tablet | It is compared | Both pictures are on the issue                   | TC4 matches INS-FourPoint and TAB-FourPoint |

## QA9: Standards screen: what is tested and what passes

- **Tag:** Mockup. **Covers:** INS-Standards.
- **Module:** `core/quality` (`ui/`)
- **Goal:** A quality lead reads every standard with its tests and limits.
- **Contract:** Exists: `inspectionSetupSchema` and `standardLimitsSchema`.
- **Generator:** `screen` for the standards
- **Files:** `ui/standards-screen.tsx` (new), `ui/quality-read-api.ts`, the memory API, stories, catalogue keys `quality.standards.*`
- **Copy this:** `products/loomtiq/modules/fabric-inspection/ui/point-limits-screen.tsx` for the layout
- **After:** nothing in this plan
- **Order against other work:** After #1419, which adds the limits page per scoring method.
- **Out of scope:** Sampling (W19). Editing (W12).
- **Size:** about 300 lines
- **Review:** Usual review.

| AC  | Given                                                | When                     | Then                                                                       | Test                           |
| --- | ---------------------------------------------------- | ------------------------ | -------------------------------------------------------------------------- | ------------------------------ |
| AC1 | Two standards                                        | The screen shows         | Each has its version, its tests with units and its scoring method in words | TC1 lists the standards        |
| AC2 | Limits that the tenant set                           | The standard is selected | Those limits show, with a link to change them                              | TC2 shows the limits in force  |
| AC3 | Sampling, "New standard", "Save draft" and "Publish" | The screen shows         | Each is turned off with its reason                                         | TC3 says what is not there yet |

## QA10: Web page for the standards

- **Tag:** Mockup. **Covers:** INS-Standards.
- **Module:** `products/loomtiq/apps/web`
- **Goal:** The standards have a page, an address and a menu entry.
- **Contract:** None.
- **Generator:** none
- **Files:** `src/modules/quality/standards-page.tsx` (new), `src/modules/quality-routes.ts`, page spec
- **Copy this:** `src/modules/quality/point-limits-page.tsx`
- **After:** QA9
- **Order against other work:** `quality-routes.ts` is also changed by #1474.
- **Size:** about 80 lines
- **Review:** Usual review.

| AC  | Given                            | When               | Then                        | Test                          |
| --- | -------------------------------- | ------------------ | --------------------------- | ----------------------------- |
| AC1 | A person who may see inspections | The page is opened | The standards show          | TC1 opens with the permission |
| AC2 | A person who may not             | The page is opened | Access is denied            | TC2 needs the permission      |
| AC3 | The finished page                | It is compared     | The picture is on the issue | TC3 matches INS-Standards     |

## QA11: The last inspection result of a handling unit

- **Tag:** Mockup. **Covers:** MOB-Lookup, INV-Stock.
- **Module:** `core/quality`
- **Goal:** Another screen can show how a unit scored, by its code.
- **Contract:** QA2.
- **Generator:** `query` for the results
- **Files:** `application/read-unit-last-results.ts` (new), `infra/unit-result-queries.ts` (new), `api/quality.controller.ts`
- **Copy this:** `application/read-receipt-releases.ts`
- **After:** QA2
- **Out of scope:** No host port is needed: `inspection_request_stock_key` keeps the code of the handling unit.
- **Size:** about 180 lines
- **Review:** Usual review.

| AC  | Given                                             | When                    | Then                               | Test                               |
| --- | ------------------------------------------------- | ----------------------- | ---------------------------------- | ---------------------------------- |
| AC1 | A unit inspected twice                            | Its last result is read | The newest finished one comes back | TC1 gives the newest result        |
| AC2 | 50 unit codes                                     | They are read           | The number of statements is fixed  | TC2 reads many units at once       |
| AC3 | A unit without a result, or one of another branch | It is read              | It is left out                     | TC3 leaves out what it cannot give |
| AC4 | A person who may not see inspections              | The read is called      | It is refused                      | TC4 needs the permission           |
