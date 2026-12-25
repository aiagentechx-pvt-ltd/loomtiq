# Lane E: Field app

Folders: `apps/mobile`, `platform/mobile-ui`. Tasks are listed in the order they are built. The plan, the rules for every task and what waits for the owner are in [the mockup flows plan](../../mockup-flows-plan.md).

## E1: Handheld lookup: move to a bin and put on hold

- **Tag:** Phase 1. **Covers:** MOB-Lookup.
- **Module:** products/loomtiq/apps/mobile
- **Goal:** From a scanned unit, a storekeeper moves it to another bin or puts it on hold.
- **Contract:** None. The whole-unit transfer and the status change exist; the reasons come from D1.
- **Generator:** None
- **Files:** `src/lookup/lookup-screen.tsx`, new `src/lookup/move-unit.tsx` and `src/lookup/hold-unit.tsx`, `src/navigation/`, catalogue keys `floor.lookup.*`
- **Copy this:** `src/putaway/unit-putaway.tsx` and `src/putaway/use-unit-putaway.ts`
- **Depends on:** D1
- **Out of scope:** Adjusting, printing. A real device check stays with a person.
- **Size:** M, up to 400 lines
- **Review:** **RBP reads it before it is merged**, after an independent stock review: it moves stock.

Acceptance tests:

1. **TC1** Move asks for the bin by scan, names the unit and the bin, and posts on confirm.
2. **TC2** A bin whose zone does not take the unit is refused in the worker's words.
3. **TC3** Hold asks for a reason from the pack; a unit that waits for quality cannot be changed.
4. **TC4** A lost answer keeps the command, and sending again posts once.
5. **TC5** Without the permission the action is turned off with its reason.
6. **TC6** Offline, both are turned off as today.

## E3: Field kit: a camera view that keeps scanning

- **Tag:** Mockup. **Covers:** MOB-Camera.
- **Module:** platform/mobile-ui
- **Goal:** The kit has a full-screen camera view that collects many codes in one go, with a list and a result for each.
- **Contract:** None.
- **Generator:** None
- **Files:** new `src/batch-scanner/` with its test and its entry in `index.ts`, `DESIGN.md`
- **Copy this:** `src/viewfinder-card/viewfinder-card.tsx` and `platform/mobile-kit/src/scan/repeat-guard.ts`
- **Depends on:** E1
- **Out of scope:** New packages: `expo-camera` is there already. If sound or vibration needs one, leave it out and say so.
- **Size:** M, up to 400 lines
- **Review:** Usual review.

Acceptance tests:

1. **TC1** Each new code is added once; the same code again shows "already scanned" and is not counted.
2. **TC2** The caller says whether a code is accepted, and a refused one shows its reason.
3. **TC3** The counts of new, repeated and refused codes show, and "Done" returns the accepted codes in order.
4. **TC4** The torch can be switched when the device has one.
5. **TC5** Every state has words, not only a colour or a sound.

## E4: Handheld receiving: scan many packages with the camera

- **Tag:** Mockup. **Covers:** MOB-Camera, MOB-Receive.
- **Module:** products/loomtiq/apps/mobile
- **Goal:** While unloading, a receiver scans package after package with the camera and reviews them at the end.
- **Contract:** None. Each package is recorded with the existing command.
- **Generator:** None
- **Files:** `src/receive/receive-screen.tsx`, `src/receive/use-receive-scans.ts`, new `src/receive/receive-batch.tsx`
- **Copy this:** `src/receive/use-scan-sends.ts`
- **Depends on:** E3
- **Out of scope:** Working without a connection. A real device check stays with a person.
- **Size:** M, up to 400 lines
- **Review:** Usual review.

Acceptance tests:

1. **TC1** A code that is not on this packing list is refused at once and listed as such.
2. **TC2** A package already received is shown as already scanned.
3. **TC3** On "Done" each accepted package is recorded once; one that fails stays in the list with its reason and can be sent again.
4. **TC4** Leaving with unsent codes asks first.
5. **TC5** The scanner of the device works as before.

## E6: Handheld receiving: flag a package

- **Tag:** Phase 1. **Covers:** MOB-Receive.
- **Module:** products/loomtiq/apps/mobile
- **Goal:** A receiver flags the package in hand with a reason and a photo.
- **Contract:** From A1 and A4.
- **Generator:** None
- **Files:** `src/receive/receive-cards.tsx`, new `src/receive/flag-package.tsx`, catalogue keys `floor.receive.flag.*`
- **Copy this:** `src/receive/use-typed-reason.ts` and the pause reasons
- **Depends on:** A4, E4
- **Out of scope:** Uploading later without a connection. If a photo upload needs a new package, leave the photo out and say so.
- **Size:** S, about 300 lines
- **Review:** Usual review.

Acceptance tests:

1. **TC1** The reasons come from the pack.
2. **TC2** A photo from the camera is attached; without camera permission the flag can still be sent.
3. **TC3** The flagged package shows its reason in the list.
4. **TC4** A lost answer sent again records one flag.
5. **TC5** Without reasons in the pack the action is turned off as today.

## E5: Handheld home: queue figures, and one scan box for everything

- **Tag:** Mockup. **Covers:** MOB-Home.
- **Module:** products/loomtiq/apps/mobile
- **Goal:** The home shows what waits, and scanning any code opens the right screen.
- **Contract:** None. The gate, put-away and inbound counts exist.
- **Generator:** None
- **Files:** `src/home/home.tsx`, `src/scan/scan-route.ts`, `src/scan/scan-handling.tsx`, `src/navigation/routes.ts`, catalogue keys `floor.home.*`
- **Copy this:** `src/scan/scan-route.ts`
- **Depends on:** E4
- **Out of scope:** The approval inbox, RFID.
- **Size:** M, up to 400 lines
- **Review:** Usual review.

Acceptance tests:

1. **TC1** Vehicles on site, deliveries expected today and units awaiting put-away show with their figures, each only for someone who may see it.
2. **TC2** A figure that cannot be read shows a dash.
3. **TC3** Scanning a delivery's pass or packing list number opens receiving on that delivery.
4. **TC4** Scanning a unit or a place opens the lookup, as today.
5. **TC5** An unknown code says so in the worker's language.

## E7: Handheld gate: the list of gate passes

- **Tag:** Mockup. **Covers:** MOB-GatePassList.
- **Module:** products/loomtiq/apps/mobile
- **Goal:** A guard sees the passes of the day on the handheld, inbound, outbound and done.
- **Contract:** From B1.
- **Generator:** None
- **Files:** new `src/gate/pass-list-screen.tsx`, `src/navigation/built-routes.ts`, `src/home/home.tsx`, catalogue keys `floor.gate.*`; kit parts only from `@loomtiq/mobile-ui`
- **Copy this:** `src/receive/delivery-picker.tsx`
- **Depends on:** B4, B2, E5
- **Out of scope:** Approvals ("5 to approve" is left out until they exist).
- **Size:** M, up to 400 lines
- **Review:** Usual review.

Acceptance tests:

1. **TC1** Tabs Inbound, Outbound and Done today, each with its count.
2. **TC2** A row shows the pass, vehicle, supplier or customer, packages and how long it waits.
3. **TC3** Scanning a pass opens it.
4. **TC4** A held vehicle shows its reason.
5. **TC5** Without the gate permission the tile is not on the home.

## E8: Handheld gate: check a pass, then gate in, gate out, hold or turn away

- **Tag:** Mockup. **Covers:** MOB-GatePass.
- **Module:** products/loomtiq/apps/mobile
- **Goal:** A guard checks the vehicle against its pass on the handheld and records the result.
- **Contract:** None new. The gate-in, gate-out, dispatch gate-out and hold commands exist after B2.
- **Generator:** None
- **Files:** new `src/gate/pass-check-screen.tsx`, `src/gate/use-gate-commands.ts`, catalogue keys `floor.gate.*`
- **Copy this:** `core/gate/ui/security-checklist.tsx` for the checks, `src/receive/use-scan-commands.ts` for the commands
- **Depends on:** E7
- **Out of scope:** A signed pass, plate photo matching, RFID counts, weighbridge. A real device check stays with a person.
- **Size:** M, up to 400 lines
- **Review:** **RBP reads it before it is merged**, after an independent stock review: it moves stock.

Acceptance tests:

1. **TC1** The pass shows vehicle, driver, packing list, packages and seal.
2. **TC2** The four security checks can be answered, and the seal can be scanned and compared.
3. **TC3** "Gate in" records the visit with the checks; a delivery already on site is refused in words.
4. **TC4** "Gate out" of a dispatch posts it once, and a refusal of stock names the unit.
5. **TC5** "Hold" and "Reject" ask for a reason.
6. **TC6** A lost answer sent again records once.

## E2: Handheld lookup: stock of a lot, and the inspection result of a unit

- **Tag:** Mockup. **Covers:** MOB-Lookup.
- **Module:** products/loomtiq/apps/mobile
- **Goal:** A lookup shows how much of the lot is in stock and where, and how the unit scored.
- **Contract:** The `lotId` filter comes from D4 and the result from C12.
- **Generator:** None
- **Files:** `src/lookup/unit-card.tsx`, `src/lookup/stock-lines-card.tsx`, `src/lookup/use-read.ts`
- **Copy this:** `src/lookup/place-card.tsx`
- **Depends on:** D4, C12, E5
- **Out of scope:** History beyond what is shown today.
- **Size:** S, about 250 lines
- **Review:** Usual review.

Acceptance tests:

1. **TC1** A scanned lot shows its lines with place, state and quantity, and the total per unit of measure.
2. **TC2** A scanned unit shows its last figure and grade in the industry's words, or "Not inspected".
3. **TC3** Someone who may not see inspections sees that, not an empty value.
4. **TC4** A failed read of one card leaves the others.
