# Lane F: Management pages

Folders: new files for measures and pages in `core/purchasing`, `core/quality` and `core/inventory`. Tasks are listed in the order they are built. The plan, the rules for every task and what waits for the owner are in [the mockup flows plan](../../mockup-flows-plan.md).

## F1: Contracts for the inbound, quality and stock dashboards

- **Tag:** Phase 1. **Covers:** GRN-MIS, INS-MIS, INV-MIS; process pack KPIs.
- **Module:** core/contracts
- **Goal:** The contract carries the figures of the three management pages.
- **Contract:** This task is the contract.
- **Generator:** None
- **Files:** new `core/contracts/src/purchasing-delivery-measures.ts`, `quality-supplier-measures.ts`, `inventory-stock-health.ts`, `index.ts`, tests
- **Copy this:** `core/contracts/src/purchasing-measures.ts` and `report-period.ts`
- **Depends on:** nothing in this plan
- **Out of scope:** Export formats, money.
- **Size:** S, about 250 lines
- **Review:** Usual review.

Acceptance tests:

1. **TC1** Every figure has a period beside the one before it, through `comparedSchema`.
2. **TC2** A figure with nothing behind it is null, never zero.
3. **TC3** A part larger than its whole is refused.
4. **TC4** Quantities are decimal strings with their unit.
5. **TC5** No name of an industry is in the contract: the average score is "headline measure" with its label.

## F2: Inbound figures: time per stage, packages per day, discrepancies by reason

- **Tag:** Phase 1. **Covers:** GRN-MIS.
- **Module:** core/purchasing
- **Goal:** The server gives how long each stage of receiving takes, how many packages arrive and why they differ.
- **Contract:** From F1.
- **Generator:** None
- **Files:** new `application/read-delivery-measures.ts`, `infra/delivery-measure-queries.ts`, `api/measures.controller.ts`
- **Copy this:** `application/read-receiving-measures.ts` and `infra/measure-queries.ts`
- **Depends on:** F1
- **Out of scope:** Inspection and put-away time (the page takes them from the existing dock-to-stock figures), claims.
- **Size:** M, up to 400 lines
- **Review:** Usual review.

Acceptance tests:

1. **TC1** Median gate-in to unloading, unloading, and unloading to confirm, for the period and the one before.
2. **TC2** Packages received per day of the last 14 days, a day without any as zero.
3. **TC3** Discrepancies by reason, largest first, in packages where they are known.
4. **TC4** Receipts without a gate visit are left out of the first stage only.
5. **TC5** A fixed number of statements, however many receipts.

## F8: Stock health figures: age, no movement, space and count accuracy

- **Tag:** Phase 1. **Covers:** INV-MIS.
- **Module:** core/inventory
- **Goal:** The server gives how old the stock is, what has not moved, how full the zones are and how exact the counts were.
- **Contract:** From F1.
- **Generator:** None
- **Files:** new `application/read-stock-health.ts`, `infra/stock-health-queries.ts`, `api/measures.controller.ts`
- **Copy this:** `application/read-stock-measures.ts` and `infra/measure-queries.ts`
- **Depends on:** F2
- **Out of scope:** Stock value, a suggested action, a past date. If it needs raw SQL, stop and comment.
- **Size:** M, up to 400 lines
- **Review:** Usual review.

Acceptance tests:

1. **TC1** Stock by age in six bands, counted from the first receipt of its lot and unit; stock returned from production keeps its date.
2. **TC2** Lines without a movement for 90 days, and the ten that wait longest with item, lot, quantity and last movement.
3. **TC3** Units against capacity per zone, for places with a capacity; how many places have none is given too.
4. **TC4** Count accuracy per month for six months, an empty month as null.
5. **TC5** Quantities of different units are never added: shares are in packages.
6. **TC6** A fixed number of statements, checked on a seeded branch of 5,000 lines.

## F3: Supplier delivery figures: on time, exact and with discrepancies

- **Tag:** Next. **Covers:** GRN-MIS.
- **Module:** core/purchasing
- **Goal:** For each supplier the server gives how its deliveries arrived.
- **Contract:** From F1.
- **Generator:** None
- **Files:** new `application/read-supplier-delivery.ts`, `infra/supplier-delivery-queries.ts`, `api/measures.controller.ts`
- **Copy this:** F2
- **Depends on:** F8
- **Out of scope:** A grade, sharing with the supplier.
- **Size:** S, about 300 lines
- **Review:** Usual review.

Acceptance tests:

1. **TC1** On time means that the vehicle was gated in on or before the expected arrival date.
2. **TC2** On time in full also needs the received quantity within tolerance of the declared one.
3. **TC3** Each supplier shows its deliveries, on time, quantity accuracy, discrepancy share and average delay.
4. **TC4** A supplier with no arrival in the period is not listed.
5. **TC5** A supplier user cannot open the read.

## F4: Page: inbound and supplier delivery

- **Tag:** Phase 1. **Covers:** GRN-MIS.
- **Module:** core/purchasing (ui)
- **Goal:** A warehouse manager sees the inbound figures on one page.
- **Contract:** From F1.
- **Generator:** None
- **Files:** new `ui/inbound-mis-screen.tsx` with its cards, `ui/http-measures-api.ts`, `apps/web/src/modules/purchasing/`, its route, stories, catalogue keys `purchasing.mis.*`
- **Copy this:** `apps/web/src/modules/overview/executive-page.tsx`
- **Depends on:** F3
- **Out of scope:** Scheduled e-mails.
- **Size:** M, up to 400 lines
- **Review:** Usual review.

Acceptance tests:

1. **TC1** The six tiles, the packages-per-day chart, time per stage, discrepancies by reason and the supplier table show the figures.
2. **TC2** Period and supplier can be filtered, and the address keeps them.
3. **TC3** "Open supplier claims", "Category" and "Email weekly" are turned off with their reasons.
4. **TC4** Export gives a CSV of what is shown.
5. **TC5** One card that fails leaves the others.
6. **TC6** The page is compared with `design/screens/GRN-MIS.dc.html` in a side-by-side picture.

## F9: Page: stock health

- **Tag:** Phase 1. **Covers:** INV-MIS.
- **Module:** core/inventory (ui)
- **Goal:** A plant head sees the age and state of the stock on one page.
- **Contract:** From F1.
- **Generator:** None
- **Files:** new `ui/stock-health-screen.tsx` with its cards, `apps/web/src/modules/inventory/`, its route, stories, catalogue keys `inventory.mis.*`
- **Copy this:** F4
- **Depends on:** F8, F4
- **Out of scope:** Stock value.
- **Size:** M, up to 400 lines
- **Review:** Usual review.

Acceptance tests:

1. **TC1** Tiles, stock by age, space by zone, the slow-moving table and accuracy by month show the figures.
2. **TC2** A zone without any capacity says so instead of 0 percent.
3. **TC3** "Store", "Last buyer order", "Suggested action" and "Monthly email" are turned off or left out with their reasons.
4. **TC4** Export gives a CSV.
5. **TC5** The page is compared with `design/screens/INV-MIS.dc.html` in a side-by-side picture.

## F5: Quality figures by supplier, by defect and by week

- **Tag:** Next. **Covers:** INS-MIS.
- **Module:** core/quality
- **Goal:** The server gives how many lots were inspected, how they scored, and which defects weigh most.
- **Contract:** From F1.
- **Generator:** None
- **Files:** new `application/read-supplier-quality.ts`, `infra/supplier-quality-queries.ts`, `api/measures.controller.ts`
- **Copy this:** `application/read-measures.ts` and `infra/measure-queries.ts`
- **Depends on:** F9
- **Out of scope:** Concessions and shade consistency (not recorded yet).
- **Size:** M, up to 400 lines
- **Review:** Usual review.

Acceptance tests:

1. **TC1** Lots inspected and rejected, first-pass yield, average headline measure and median turnaround, for the period and the one before.
2. **TC2** The same per supplier, with the average null for lots scored by another method.
3. **TC3** The average per week for 12 weeks, an empty week as null.
4. **TC4** The five defects with the most points or the highest count, and the rest as "other".
5. **TC5** Voided defects count nowhere.

## F6: Supplier quality score from weights in the pack

- **Tag:** Next. **Covers:** INS-MIS.
- **Module:** core/quality (domain), with its pack data
- **Goal:** A supplier gets a score from 0 to 100 and a grade, by weights that the pack sets.
- **Contract:** None. The pack topic `scorecard` is owned here; the read of F5 carries the score.
- **Generator:** None
- **Files:** new `domain/scorecard/supplier-score.ts`, `domain/pack/scorecard-pack.ts`, `application/read-supplier-quality.ts`; `packs/industry/*/quality/scorecard.json`
- **Copy this:** `domain/scoring/characteristic-limits-method.ts`
- **Depends on:** F5, C1
- **Out of scope:** Weights per tenant, showing it to suppliers. The schema is core; the data file goes in both `packs/industry/apparel` and `packs/industry/paints` with its words in `i18n/en.json` and a CHANGELOG line. No industry word in `core/`.
- **Size:** S, about 300 lines
- **Review:** Usual review.

Acceptance tests:

1. **TC1** Weights that do not add up to 100 are refused by the pack check.
2. **TC2** A part without data is left out and the other weights are scaled; with no part there is no score.
3. **TC3** The same input gives the same score, with exact decimals (property test).
4. **TC4** The grade follows the bands of the pack, and a score on the edge takes the better grade.
5. **TC5** The trend compares with the period before: better, steady or worse, by a margin in the pack.

## F7: Page: supplier quality

- **Tag:** Next. **Covers:** INS-MIS.
- **Module:** core/quality (ui)
- **Goal:** A quality head sees which suppliers deliver good lots.
- **Contract:** From F1.
- **Generator:** None
- **Files:** new `ui/supplier-quality-screen.tsx` with its cards, `apps/web/src/modules/quality/`, its route, stories, catalogue keys `quality.mis.*`
- **Copy this:** F4
- **Depends on:** F6, F4
- **Out of scope:** Sharing.
- **Size:** M, up to 400 lines
- **Review:** Usual review.

Acceptance tests:

1. **TC1** Tiles, the ranked supplier table with score and trend, the weekly chart and the top defects show the figures.
2. **TC2** The headline measure has the pack's words.
3. **TC3** "Concessions given", "Buyer" and "Share with supplier" are turned off with their reasons.
4. **TC4** Selecting a supplier filters the page.
5. **TC5** Export gives a CSV.
6. **TC6** The page is compared with `design/screens/INS-MIS.dc.html` in a side-by-side picture.
