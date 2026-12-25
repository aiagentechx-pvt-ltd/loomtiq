# Lane C: Quality

Folders: `core/quality`, `modules/fabric-inspection`. Tasks are listed in the order they are built. The plan, the rules for every task and what waits for the owner are in [the mockup flows plan](../../mockup-flows-plan.md).

## C1: Sampling plans: how many units, and which ones

- **Tag:** Phase 1. **Covers:** INS-Standards sampling; P07, P11.
- **Module:** core/quality (domain), with its pack data
- **Goal:** Quality can work out, from a plan and a lot, how many units to inspect and which ones, and gives the same answer every time.
- **Contract:** None. The pack topic `sampling-plans` is owned here.
- **Generator:** None
- **Files:** new `domain/sampling/` (plan lookup, unit selection), `domain/pack/sampling-plans-pack.ts`, `domain/pack/index.ts`, tests; `packs/industry/*/quality/sampling-plans.json`
- **Copy this:** `domain/scoring/characteristic-limits-method.ts` for a pure function, `domain/pack/standards-pack.ts` for a topic
- **Depends on:** nothing in this plan
- **Out of scope:** Using the plan (C4), skip-lot, raising the sample after a failure. The schema is core; the data file goes in both `packs/industry/apparel` and `packs/industry/paints` with its words in `i18n/en.json` and a CHANGELOG line. No industry word in `core/`. The numbers in the packs are examples until the client confirms them.
- **Size:** M, up to 400 lines
- **Review:** Usual review.

Acceptance tests:

1. **TC1** The methods `all`, `fixed`, `percentage` (rounded up, with a minimum and an optional maximum) and `acceptance_table` (bands of lot size) each give the sample size.
2. **TC2** A sample is never larger than the lot and never below one.
3. **TC3** The same request id and units always give the same choice, whatever order the units come in (property test).
4. **TC4** A table with a gap or an overlap in its bands is refused with the band named.
5. **TC5** A 40-unit lot at 10 percent with a minimum of 4 gives 4 units.
6. **TC6** `pnpm packs:check` passes, and a plan that a standard names must exist.

## C2: Scoring method that counts defects against accept and reject numbers

- **Tag:** Phase 1. **Covers:** INS-Standards "Ac / Re"; P11 AQL.
- **Module:** core/quality (domain)
- **Goal:** A lot passes or fails by its number of critical, major and minor defects (the `acceptance_count` method of the quality design).
- **Contract:** None. It fills the existing scoring contract in `domain/scoring/method.ts`.
- **Generator:** None
- **Files:** new `domain/scoring/acceptance-count-method.ts` and its parameters file, `registry.ts`, `index.ts`, tests
- **Copy this:** `domain/scoring/characteristic-limits-method.ts`
- **Depends on:** C1
- **Out of scope:** Choosing the numbers from a table by lot size (C4 passes them), pack standards that use the method.
- **Size:** S, about 250 lines
- **Review:** Usual review.

Acceptance tests:

1. **TC1** For each severity class, a count at or below the accept number passes and one at or above the reject number fails.
2. **TC2** The lot verdict is the worst class, and names the class, its count and its limit.
3. **TC3** Defects in any order give the same result.
4. **TC4** Parameters with an accept number that is not below the reject number are refused.
5. **TC5** All 4-point and characteristic-limits tests stay green, unchanged.
6. **TC6** Fixtures use neutral words.

## C3: Contracts for samples, assignment, further inspection and defect photos

- **Tag:** Phase 1. **Covers:** INS-Worklist, INS-Decision, INS-FourPoint, MOB-Lookup.
- **Module:** core/contracts
- **Goal:** The contract carries the chosen sample, who is assigned, a request for more units, photos on a defect, and the last result of a handling unit.
- **Contract:** This task is the contract. New fields are optional, so existing clients keep working.
- **Generator:** None
- **Files:** `core/contracts/src/quality-request.ts`, `quality-inspection.ts`, `quality-capture.ts`, `quality-result.ts`, new `quality-worklist.ts`, tests
- **Copy this:** How `unitCount` was added to `worklistRowSchema`
- **Depends on:** C2
- **Out of scope:** Server and screens.
- **Size:** S, about 250 lines
- **Review:** Usual review.

Acceptance tests:

1. **TC1** An inspection read made before this change still parses.
2. **TC2** Assigning needs a `commandId`, a request, its version and a person, or null to take the assignment away.
3. **TC3** Asking for more units needs a reason and a number from 1 to the units left.
4. **TC4** A defect takes at most five photo ids, with no repeats.
5. **TC5** The worklist summary gives due today, overdue, awaiting decision and the median turnaround as whole minutes or null.
6. **TC6** The last result of a unit gives the figure, the grade, the verdict and the date.

## C4: The system picks the sample units, when a branch switches it on

- **Tag:** Phase 1. **Covers:** INS-FourPoint, MOB-Receive "sampling"; P07, P09, P11.
- **Module:** core/quality, with a settings group in products/loomtiq/apps/api
- **Goal:** With sampling switched on for a branch, the units to inspect are chosen from the plan when the request is made.
- **Contract:** From C3.
- **Generator:** `migration` for the table
- **Files:** `infra/schema.ts` table `inspection_sample_unit` with its migrations, `application/create-request.ts`, `start-inspection.ts`, `finish-inspection.ts`, `ports.ts`; `apps/api/src/settings/groups.ts`
- **Copy this:** `inspection_request_stock_key` for the table, `apps/api/src/settings/standard-limits.ts` for the setting
- **Depends on:** C1, C3, A4
- **Out of scope:** A different plan by supplier or buyer, raising the plan after a failure. If #888 changes how a request holds its units, follow it. It adds no rule of its own for a lot attribute or a capture screen for characteristic limits: RBP writes those issues.
- **Size:** M, up to 400 lines
- **Review:** Adds a table with its own row-level security. A separate reviewer reads it, and RBP reads it before it is merged.

Acceptance tests:

1. **TC1** The setting is off by default, and then every existing inspection test passes unchanged.
2. **TC2** Switched on, a new request for 40 units with the 10 percent plan carries 4 chosen units.
3. **TC3** A unit with a weight or package finding from receiving is always in the sample, on top of the plan.
4. **TC4** The inspection cannot finish while a chosen unit is not inspected; the refusal names the units.
5. **TC5** An inspector may add a unit. Taking a chosen one out needs a reason, which is kept.
6. **TC6** The request is made in the same transaction as the receipt, and a repeat gives the same units.
7. **TC7** The two-tenant suite passes.

## C5: Screens show the chosen sample

- **Tag:** Phase 1. **Covers:** INS-Worklist, INS-FourPoint, INS-Decision, TAB-FourPoint.
- **Module:** core/quality (ui) and products/loomtiq/modules/fabric-inspection (ui)
- **Goal:** An inspector sees which units to inspect, and the decision page shows the sample against the plan.
- **Contract:** From C3.
- **Generator:** None
- **Files:** `core/quality/ui/start-inspection-dialog.tsx`, `decision-tiles.tsx`, `core/quality/ui/worklist-card-lines.ts`; `fabric-inspection/ui/unit-picker.tsx`; stories, catalogue keys `quality.sample.*`
- **Copy this:** The minimum-units text in the start dialog
- **Depends on:** C4
- **Out of scope:** The receiving page (its picks exist only after the receipt is confirmed).
- **Size:** S, about 300 lines
- **Review:** Usual review.

Acceptance tests:

1. **TC1** The unit picker marks the chosen units and lists them first.
2. **TC2** The worklist card says "4 of 40 units".
3. **TC3** The decision page shows how many of the sample are inspected and how many failed.
4. **TC4** With sampling off, all three look as today.
5. **TC5** Taking a chosen unit out asks for a reason.

## C8: "Hold and inspect more" sends a lot back for further units

- **Tag:** Phase 1. **Covers:** INS-Decision "Hold and inspect more"; P11a by hand.
- **Module:** core/quality
- **Goal:** Instead of deciding, a person can ask for more units of the same lot to be inspected. The stock stays on hold.
- **Contract:** From C3.
- **Generator:** None
- **Files:** `application/request-more-units.ts`, `infra/inspection-repository.ts`, `application/finish-inspection.ts`, `ui/disposition-options.ts`, `ui/decision-form.tsx`, a migration if the inspection needs a round number
- **Copy this:** `application/decide-disposition.ts` for the checks and `finish-inspection.ts` for the lock order
- **Depends on:** C4
- **Out of scope:** An automatic rise of the sample after a failure, retest requests, concession.
- **Size:** M, up to 400 lines
- **Review:** A separate reviewer reads it, because it reopens a finished result. If the design needs a second inspection row instead, stop and comment.

Acceptance tests:

1. **TC1** Asking for 4 more units moves the request from awaiting decision back to in progress; no stock moves.
2. **TC2** The first result stays readable, and the new lot result covers all inspected units.
3. **TC3** With sampling on, the added units are chosen by the system; with it off, the inspector picks.
4. **TC4** A request already decided, or with no unit left, is refused.
5. **TC5** A repeat of the command changes nothing.

## C6: Assign an inspection, and count what is due

- **Tag:** Mockup. **Covers:** INS-Worklist.
- **Module:** core/quality
- **Goal:** A request can be given to an inspector, and the worklist can say what is due, late and how long inspections take.
- **Contract:** From C3.
- **Generator:** None
- **Files:** `infra/schema.ts` (assigned person, nullable) and a migration, `application/assign-request.ts`, `application/read-worklist-summary.ts`, `infra/worklist-queries.ts`, `domain/permissions.ts`
- **Copy this:** `application/read-measures.ts` for the figures, `application/create-request.ts` for the command
- **Depends on:** C8
- **Out of scope:** Messages to the inspector, shifts, a target per standard.
- **Size:** M, up to 400 lines
- **Review:** Usual review.

Acceptance tests:

1. **TC1** A person with the new permission assigns, changes and clears an assignment; a stale version is refused.
2. **TC2** A decided or cancelled request cannot be assigned.
3. **TC3** "My work" is what is assigned to me, or started by me.
4. **TC4** Due today and overdue follow the business date of the branch.
5. **TC5** Median turnaround runs from the request to its first decision, over the last 30 days, and is null without any.
6. **TC6** The summary is a fixed number of statements.

## C7: Worklist page: my work, team and the four tiles

- **Tag:** Mockup. **Covers:** INS-Worklist.
- **Module:** core/quality (ui)
- **Goal:** The worklist shows My work and Team, and its tiles show real figures.
- **Contract:** From C3.
- **Generator:** None
- **Files:** `ui/worklist-header-actions.tsx`, `worklist-tiles.tsx`, `worklist-tile-figures.ts`, `worklist-card-actions.ts`, stories, catalogue keys `quality.tile.*` and `quality.assign.*`
- **Copy this:** `ui/worklist-tile-figures.ts`
- **Depends on:** C6
- **Out of scope:** Test-type tabs beyond the standards that exist, forklift state.
- **Size:** S, about 300 lines
- **Review:** Usual review.

Acceptance tests:

1. **TC1** "My work" and "Team" filter the board, and the address keeps the choice.
2. **TC2** Due today, overdue (with the oldest), awaiting decision and median turnaround show the server's figures.
3. **TC3** A tile without data shows a dash with its reason.
4. **TC4** A card shows who has it, and can be assigned by someone with the permission.
5. **TC5** The page is compared with `design/screens/INS-Worklist.dc.html` in a side-by-side picture.

## C9: A defect can carry photos

- **Tag:** Mockup. **Covers:** INS-FourPoint, TAB-FourPoint; P11 evidence.
- **Module:** core/quality
- **Goal:** An inspector attaches photos to a defect, and they are kept with it.
- **Contract:** From C3.
- **Generator:** `migration` for the table
- **Files:** `infra/schema.ts` table `defect_photo` with its migrations, `application/record-defect.ts`, `application/read-inspection-run.ts`, `api/quality.controller.ts`
- **Copy this:** Receipt photos: `core/purchasing/application/goods-receipt-photos.ts` and `read-goods-receipt-photo.ts`
- **Depends on:** C7
- **Out of scope:** Offline photos, editing pictures.
- **Size:** S, about 300 lines
- **Review:** Adds a table with its own row-level security. A separate reviewer reads it, and RBP reads it before it is merged.

Acceptance tests:

1. **TC1** Up to five photos are attached in the transaction that records the defect.
2. **TC2** A photo of another tenant or another record is refused.
3. **TC3** A voided defect keeps its photos.
4. **TC4** Only someone who may read the inspection can open the photo.
5. **TC5** The two-tenant suite passes.

## C10: 4-point pages: defect photos and the defects along the roll

- **Tag:** Mockup. **Covers:** INS-FourPoint, TAB-FourPoint.
- **Module:** products/loomtiq/modules/fabric-inspection
- **Goal:** The capture pages take a photo with a defect and draw the defects along the roll.
- **Contract:** From C3.
- **Generator:** None
- **Files:** `ui/add-defect-card.tsx`, `defects-table.tsx`, `tablet-defect-pad.tsx`, new `ui/defects-along-roll.tsx`; stories. If the drawing needs a part `@loomtiq/ui` lacks, that part is its own pull request in `platform/ui` first
- **Copy this:** The photo picker of `core/purchasing/ui/photo-picker.tsx`; for the drawing, the kit's `StackedMeter` or `TileMap`
- **Depends on:** C9
- **Out of scope:** Override of a result, pause, other tests.
- **Size:** M, up to 400 lines
- **Review:** Usual review.

Acceptance tests:

1. **TC1** A photo can be taken or chosen before the defect is added, and its count shows in the table.
2. **TC2** The drawing places each defect at its metre, with its points, over the measured length.
3. **TC3** Without a measured length the drawing says so.
4. **TC4** The drawing has a text form for a screen reader.
5. **TC5** The tablet layout stays inside one screen, and both are compared with their mockups in side-by-side pictures.

## C11: Standards page: what is tested, how many units, and what passes

- **Tag:** Mockup. **Covers:** INS-Standards.
- **Module:** core/quality (ui)
- **Goal:** A quality lead sees every standard with its tests, its sampling plan and its pass rule, and can preview a lot size.
- **Contract:** Small: `inspectionSetupSchema` gains the sampling plan of each standard, in its own pull request first.
- **Generator:** None
- **Files:** new `ui/standards-screen.tsx`, `application/read-inspection-setup.ts`, `apps/web/src/modules/quality/`, its route; catalogue keys `quality.standards.*`
- **Copy this:** The point-limits page of `fabric-inspection/ui/point-limits-screen.tsx`
- **Depends on:** C10, C5
- **Out of scope:** Editing standards (its own issue, waiting for a change to ADR-0026).
- **Size:** M, up to 400 lines
- **Review:** Usual review.

Acceptance tests:

1. **TC1** Each standard shows its version, characteristics with units, scoring method in words, sampling plan and limits.
2. **TC2** Where the tenant set its own limits, those show, with a link to the limits page.
3. **TC3** Entering a lot size of 40 shows how many units would be inspected.
4. **TC4** "New standard", "Save draft" and "Publish" are turned off with their reason.
5. **TC5** The page is compared with `design/screens/INS-Standards.dc.html` in a side-by-side picture.

## C12: The last inspection result of a handling unit

- **Tag:** Mockup. **Covers:** MOB-Lookup, INV-Stock.
- **Module:** core/quality
- **Goal:** Another page can show the figure and grade of a unit, for example 6.2 and A.
- **Contract:** From C3.
- **Generator:** None
- **Files:** `application/read-unit-last-results.ts`, `infra/inspection-queries.ts`, `api/quality.controller.ts`; the port that turns handling units into stock keys, wired in `apps/api`
- **Copy this:** `application/read-measures.ts`
- **Depends on:** C11
- **Out of scope:** Showing it (E2 and D2).
- **Size:** S, about 200 lines
- **Review:** Usual review.

Acceptance tests:

1. **TC1** For up to 50 handling units the read gives the newest finished result of each, in a fixed number of statements.
2. **TC2** A unit without a result is left out.
3. **TC3** A result of another branch or tenant is left out.
4. **TC4** It needs the permission to view inspection requests.
