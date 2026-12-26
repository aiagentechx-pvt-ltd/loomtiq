# Lane E: Field app

Tasks are listed in the order they are built. "After" holds real needs only: a task whose needs are merged can start, whatever stands above it. The rules for every task and what waits are in [the mockup flows plan](../../mockup-flows-plan.md). A test is named after its row, for example `#123 TC1 keeps a trimmed note`.

## FA1: Handheld lookup: move a unit to another bin

- **Tag:** Phase 1. **Covers:** MOB-Lookup.
- **Module:** `products/loomtiq/apps/mobile`
- **Goal:** From a scanned unit, a storekeeper moves it to a scanned bin.
- **Contract:** Exists: `transfer-handling-units`.
- **Generator:** none
- **Files:** `src/lookup/unit-card.tsx`, `src/lookup/move-unit.tsx` (new), `src/lookup/use-move-unit.ts` (new), catalogue keys `floor.lookup.move*`
- **Copy this:** `src/putaway/unit-putaway.tsx` and `src/putaway/use-unit-putaway.ts`
- **After:** nothing in this plan
- **Out of scope:** Printing (W16). A check on a real handheld stays with a person.
- **Size:** about 280 lines
- **Review:** An independent stock review, then **RBP reads it before it is merged**: it posts or frees stock.

| AC  | Given                             | When                             | Then                                     | Test                           |
| --- | --------------------------------- | -------------------------------- | ---------------------------------------- | ------------------------------ |
| AC1 | A unit and a bin                  | The bin is scanned and confirmed | The unit is there and the card shows it  | TC1 moves a unit               |
| AC2 | A bin whose zone refuses the unit | It is confirmed                  | The refusal shows in the worker's words  | TC2 says why a bin refuses     |
| AC3 | A move whose answer was lost      | It is sent again                 | It is posted once                        | TC3 posts a repeated move once |
| AC4 | No network, or no permission      | The card shows                   | The action is turned off with its reason | TC4 says why it cannot move    |

## FA2: Handheld lookup: put a unit on hold

- **Tag:** Phase 1. **Covers:** MOB-Lookup; P15.
- **Module:** `products/loomtiq/apps/mobile`
- **Goal:** From a scanned unit, a storekeeper holds it with a reason.
- **Contract:** ST1.
- **Generator:** none
- **Files:** `src/lookup/unit-card.tsx`, `src/lookup/hold-unit.tsx` (new), `src/lookup/use-hold-unit.ts` (new), catalogue keys `floor.lookup.hold*`
- **Copy this:** `src/putaway/use-unit-putaway.ts` for the command, `src/receive/pause-reasons.ts` for the choice of a reason
- **After:** ST5, ST6
- **Out of scope:** Releasing on the handheld. "Report issue" (W23).
- **Size:** about 230 lines
- **Review:** An independent stock review, then **RBP reads it before it is merged**: it posts or frees stock.

| AC  | Given                         | When                                 | Then                                     | Test                                  |
| --- | ----------------------------- | ------------------------------------ | ---------------------------------------- | ------------------------------------- |
| AC1 | An available unit             | It is held with a reason of the pack | The card shows "On hold" and the reason  | TC1 holds a unit                      |
| AC2 | A unit that waits for quality | The card shows                       | The action is turned off with its reason | TC2 leaves quality's stock to quality |
| AC3 | A hold whose answer was lost  | It is sent again                     | It is posted once                        | TC3 posts a repeated hold once        |
| AC4 | A pack without reasons        | The card shows                       | The action is turned off with its reason | TC4 needs reasons                     |

## FA9: Field kit: take one photo and send it

- **Tag:** Phase 1. **Covers:** MOB-Receive; P05.
- **Module:** `platform/mobile-kit`
- **Goal:** The kit takes a photo with `expo-camera` and uploads it with the session.
- **Contract:** Exists: `core/contracts/src/file.ts` and the files routes.
- **Generator:** none
- **Files:** `src/device/photo-camera.tsx` (new), `src/api/field-api.ts`, `src/index.ts`, their specs
- **Copy this:** `src/device/barcode-camera.tsx`, and `core/purchasing/ui/upload-photo.ts` for the two calls
- **After:** nothing in this plan
- **Out of scope:** The field app takes no photo today: `expo-camera` only scans barcodes and `field-api.ts` has no upload, so both are new here. No new package is needed: `takePictureAsync` is part of `expo-camera`. The permission text of the app (FA15). Photos kept for later (W6).
- **Size:** about 260 lines
- **Review:** Usual review.

| AC  | Given                                           | When                 | Then                                              | Test                                  |
| --- | ----------------------------------------------- | -------------------- | ------------------------------------------------- | ------------------------------------- |
| AC1 | Camera access                                   | A photo is taken     | The caller gets its file and its size             | TC1 takes a photo                     |
| AC2 | No camera access                                | The camera is opened | The caller is told once and nothing is drawn      | TC2 says when access is refused       |
| AC3 | A photo that was sent but whose answer was lost | It is sent again     | One file id comes back                            | TC3 uploads once                      |
| AC4 | A photo above the limit of the contract         | It is sent           | It is refused before the upload, naming the limit | TC4 refuses a photo that is too large |

## FA10: Handheld receiving: flag a package

- **Tag:** Phase 1. **Covers:** MOB-Receive; P05.
- **Module:** `products/loomtiq/apps/mobile`
- **Goal:** A receiver flags the package in hand with a reason.
- **Contract:** RC4.
- **Generator:** none
- **Files:** `src/receive/receive-cards.tsx`, `src/receive/flag-package.tsx` (new), `src/receive/use-flag-package.ts` (new), catalogue keys `floor.receive.flag.*`
- **Copy this:** `src/receive/use-typed-reason.ts` and `src/receive/pause-reasons.ts`
- **After:** RC9, RC13
- **Out of scope:** The photo (FA11).
- **Size:** about 220 lines
- **Review:** Usual review.

| AC  | Given                        | When                                    | Then                                     | Test                             |
| --- | ---------------------------- | --------------------------------------- | ---------------------------------------- | -------------------------------- |
| AC1 | A package in hand            | It is flagged with a reason of the pack | The list shows the reason beside it      | TC1 flags a package              |
| AC2 | A flag whose answer was lost | It is sent again                        | There is one flag                        | TC2 records a repeated flag once |
| AC3 | A pack without reasons       | The card shows                          | The action is turned off with its reason | TC3 needs reasons                |

## FA15: The field app says why it needs the camera

- **Tag:** Phase 1. **Covers:** MOB-Receive; P05.
- **Module:** `products/loomtiq/apps/mobile`
- **Goal:** The permission text covers photos as well as labels.
- **Contract:** None.
- **Generator:** none
- **Files:** `app.config.ts`, its spec
- **Copy this:** The `expo-camera` entry as it is
- **After:** nothing in this plan
- **Out of scope:** Taking the photo (FA9, FA11). A new build of the app is a person's step.
- **Size:** about 20 lines
- **Review:** Usual review.

| AC  | Given                 | When       | Then                                                        | Test                               |
| --- | --------------------- | ---------- | ----------------------------------------------------------- | ---------------------------------- |
| AC1 | The app configuration | It is read | The camera text names badges, labels and photos of packages | TC1 asks for the camera for photos |
| AC2 | The app configuration | It is read | No other permission was added                               | TC2 asks for nothing else          |

## FA11: Handheld receiving: a photo with the flag

- **Tag:** Phase 1. **Covers:** MOB-Receive; P05.
- **Module:** `products/loomtiq/apps/mobile`
- **Goal:** A flag carries up to five photos from the camera.
- **Contract:** RC4.
- **Generator:** none
- **Files:** `src/receive/flag-package.tsx` (from FA10), `src/receive/use-flag-package.ts` (from FA10), catalogue keys `floor.receive.flag.photo*`
- **Copy this:** `core/purchasing/ui/photo-picker.tsx` for the states of a photo, `src/receive/use-scan-sends.ts` for sending
- **After:** FA9, FA10, FA15
- **Out of scope:** A check on a real handheld stays with a person.
- **Size:** about 180 lines
- **Review:** Usual review.

| AC  | Given                              | When                 | Then                                       | Test                                  |
| --- | ---------------------------------- | -------------------- | ------------------------------------------ | ------------------------------------- |
| AC1 | A flag with two photos             | It is sent           | The receipt shows the flag with both       | TC1 sends the photos with the flag    |
| AC2 | A person who refuses camera access | A package is flagged | The flag can still be sent without a photo | TC2 flags without a camera            |
| AC3 | A photo that fails to upload       | The flag is sent     | The screen says so and keeps both          | TC3 keeps the flag when a photo fails |

## FA3: Handheld lookup: the stock of a lot

- **Tag:** Mockup. **Covers:** MOB-Lookup.
- **Module:** `products/loomtiq/apps/mobile`
- **Goal:** A scanned lot shows how much there is and where.
- **Contract:** ST13.
- **Generator:** none
- **Files:** `src/lookup/lookup-screen.tsx`, `src/lookup/stock-lines-card.tsx`, `src/lookup/use-read.ts`
- **Copy this:** `src/lookup/place-card.tsx`
- **After:** ST14
- **Out of scope:** The history of a lot.
- **Size:** about 130 lines
- **Review:** Usual review.

| AC  | Given               | When           | Then                                                                            | Test                             |
| --- | ------------------- | -------------- | ------------------------------------------------------------------------------- | -------------------------------- |
| AC1 | A lot in two places | It is scanned  | Both lines show with place, state and quantity, and a total per unit of measure | TC1 shows the stock of a lot     |
| AC2 | A lot without stock | It is scanned  | The card says so                                                                | TC2 says when a lot has no stock |
| AC3 | The read fails      | The card shows | It offers a retry                                                               | TC3 offers a retry               |

## FA4: Handheld lookup: how a unit scored

- **Tag:** Mockup. **Covers:** MOB-Lookup.
- **Module:** `products/loomtiq/apps/mobile`
- **Goal:** A scanned unit shows its last figure and grade.
- **Contract:** QA2.
- **Generator:** none
- **Files:** `src/lookup/unit-card.tsx`, `src/lookup/use-read.ts`, catalogue keys `floor.lookup.result*`
- **Copy this:** `src/lookup/stock-lines-card.tsx`
- **After:** QA11
- **Out of scope:** The single tests behind the figure.
- **Size:** about 120 lines
- **Review:** Usual review.

| AC  | Given                                | When                | Then                                              | Test                                   |
| --- | ------------------------------------ | ------------------- | ------------------------------------------------- | -------------------------------------- |
| AC1 | A unit with a finished result        | It is scanned       | Its figure and grade show in the industry's words | TC1 shows the last result              |
| AC2 | A unit without a result              | It is scanned       | It says "Not inspected"                           | TC2 says when a unit was not inspected |
| AC3 | A person who may not see inspections | The unit is scanned | The card says that, and the rest shows            | TC3 says when results are hidden       |

## FA5: Field kit: a camera view that keeps scanning

- **Tag:** Mockup. **Covers:** MOB-Camera.
- **Module:** `platform/mobile-ui`
- **Goal:** The kit collects many codes in one go and says what happened to each.
- **Contract:** None.
- **Generator:** none
- **Files:** `src/batch-scanner/` (new), its spec, `src/index.ts`, `DESIGN.md`
- **Copy this:** `src/viewfinder-card/viewfinder-card.tsx`; the camera itself comes in as a child, as there
- **After:** nothing in this plan
- **Out of scope:** Sound, vibration and the torch.
- **Size:** about 260 lines
- **Review:** Usual review.

| AC  | Given                                          | When              | Then                                       | Test                           |
| --- | ---------------------------------------------- | ----------------- | ------------------------------------------ | ------------------------------ |
| AC1 | The same code twice                            | It is read        | It counts once and shows "already scanned" | TC1 counts a code once         |
| AC2 | A code that the caller refuses                 | It is read        | It shows with the reason                   | TC2 shows a refused code       |
| AC3 | Codes that were accepted, repeated and refused | "Done" is pressed | The accepted ones come back in order       | TC3 returns the accepted codes |
| AC4 | A person who sees no colour and hears no sound | A code is read    | Words say the result                       | TC4 has words for each result  |

## FA6: Handheld receiving: scan many packages with the camera

- **Tag:** Mockup. **Covers:** MOB-Camera, MOB-Receive.
- **Module:** `products/loomtiq/apps/mobile`
- **Goal:** A receiver scans package after package and reviews them at the end.
- **Contract:** Exists: the command per package.
- **Generator:** none
- **Files:** `src/receive/receive-batch.tsx` (new), `src/receive/receive-screen.tsx`, `src/receive/use-receive-scans.ts`
- **Copy this:** `src/receive/use-scan-sends.ts`
- **After:** FA5
- **Out of scope:** Working without a connection (W6). A check on a real handheld stays with a person.
- **Size:** about 320 lines
- **Review:** Usual review.

| AC  | Given                                  | When              | Then                                                       | Test                          |
| --- | -------------------------------------- | ----------------- | ---------------------------------------------------------- | ----------------------------- |
| AC1 | A code that is not on the packing list | It is read        | It is refused at once with its reason                      | TC1 refuses a foreign package |
| AC2 | Three accepted packages                | "Done" is pressed | Each is recorded once                                      | TC2 records each package once |
| AC3 | One of three that fails                | "Done" is pressed | It stays in the list with its reason and can be sent again | TC3 keeps a failed package    |
| AC4 | Codes that were not sent               | The person leaves | The screen asks first                                      | TC4 asks before losing codes  |

## FA7: Handheld home: what waits

- **Tag:** Mockup. **Covers:** MOB-Home.
- **Module:** `products/loomtiq/apps/mobile`
- **Goal:** The home shows vehicles on site, deliveries expected today and units to put away.
- **Contract:** Exists: the three reads.
- **Generator:** none
- **Files:** `src/home/home.tsx`, `src/home/use-queue-figures.ts` (new), catalogue keys `floor.home.queue.*`
- **Copy this:** `src/putaway/use-suggestion.ts` for a read
- **After:** nothing in this plan
- **Out of scope:** Passes to approve (W1). RFID (W15).
- **Size:** about 180 lines
- **Review:** Usual review.

| AC  | Given                                       | When           | Then                                    | Test                                   |
| --- | ------------------------------------------- | -------------- | --------------------------------------- | -------------------------------------- |
| AC1 | 4 vehicles on site and 12 units to put away | The home shows | Both figures are there                  | TC1 shows the figures                  |
| AC2 | A person who may not see the gate           | The home shows | That figure is not drawn                | TC2 draws only what the person may see |
| AC3 | A read that fails                           | The home shows | Its figure is a dash and the rest shows | TC3 keeps the other figures            |

## FA8: Handheld home: scan a gate pass to open its delivery

- **Tag:** Mockup. **Covers:** MOB-Home.
- **Module:** `products/loomtiq/apps/mobile`
- **Goal:** Scanning the pass of a delivery opens receiving on it.
- **Contract:** Exists: `GET gate-passes/lookup`.
- **Generator:** none
- **Files:** `src/scan/scan-handling.tsx`, `src/scan/scan-route.ts`, catalogue keys `floor.home.scan*`
- **Copy this:** `src/receive/delivery-picker.tsx`, which finds a delivery and opens receiving on it
- **After:** nothing in this plan
- **Out of scope:** A vehicle number or a packing list number typed by hand.
- **Size:** about 170 lines
- **Review:** Usual review.

| AC  | Given                                          | When          | Then                             | Test                               |
| --- | ---------------------------------------------- | ------------- | -------------------------------- | ---------------------------------- |
| AC1 | The pass of a delivery that is being unloaded  | It is scanned | Receiving opens on that delivery | TC1 opens the delivery             |
| AC2 | The pass of a delivery that is not at the dock | It is scanned | The screen says where it stands  | TC2 says where the delivery stands |
| AC3 | A unit, a lot or a place                       | It is scanned | It opens as today                | TC3 keeps the lookup               |
| AC4 | An unknown code                                | It is scanned | The screen says so               | TC4 says when a code is unknown    |

## FA12: Handheld gate: the list of passes

- **Tag:** Mockup. **Covers:** MOB-GatePassList.
- **Module:** `products/loomtiq/apps/mobile`
- **Goal:** A guard sees the passes of the day.
- **Contract:** GP1.
- **Generator:** none
- **Files:** `src/gate/pass-list-screen.tsx` (new), `src/gate/use-pass-list.ts` (new), `src/navigation/built-routes.ts`, `src/navigation/routes.ts`, `src/home/home.tsx`, catalogue keys `floor.gate.list.*`
- **Copy this:** `src/receive/delivery-picker.tsx`
- **After:** GP5
- **Order against other work:** After FA7, which changes the same `src/home/home.tsx`. This task is built before GS47.
- **Out of scope:** "To approve" (W1). The Held tab is GS47.
- **Size:** about 300 lines
- **Review:** Usual review.

| AC  | Given                                 | When            | Then                                   | Test                               |
| --- | ------------------------------------- | --------------- | -------------------------------------- | ---------------------------------- |
| AC1 | Inbound, outbound and finished passes | A tab is chosen | Only its passes show, with their count | TC1 lists passes by tab            |
| AC2 | A vehicle on site for 12 minutes      | The list shows  | Its row says so on the branch's clock  | TC2 shows how long a vehicle waits |
| AC3 | A pass                                | It is scanned   | It opens                               | TC3 opens a scanned pass           |
| AC4 | A person without the gate permission  | The home shows  | The tile is not there                  | TC4 needs the gate permission      |
| AC5 | The finished screen                   | It is compared  | The picture is on the issue            | TC5 matches MOB-GatePassList       |

## FA13: Handheld gate: check a pass and let the vehicle in

- **Tag:** Mockup. **Covers:** MOB-GatePass; P04.
- **Module:** `products/loomtiq/apps/mobile`
- **Goal:** A guard answers the checks and records the gate-in.
- **Contract:** Exists: the gate-in command.
- **Generator:** none
- **Files:** `src/gate/pass-check-screen.tsx` (new), `src/gate/use-gate-in.ts` (new), catalogue keys `floor.gate.check.*`
- **Copy this:** `core/gate/ui/security-checklist.tsx` for the checks, `src/receive/use-scan-commands.ts` for the command
- **After:** FA12
- **Out of scope:** Hold and turn away (GS46), devices (W17, W15).
- **Size:** about 370 lines
- **Review:** Usual review.

| AC  | Given                                               | When                                            | Then                               | Test                                  |
| --- | --------------------------------------------------- | ----------------------------------------------- | ---------------------------------- | ------------------------------------- |
| AC1 | A pass with its seal                                | The seal is scanned and the checks are answered | "Gate in" records both             | TC1 records a gate-in with its checks |
| AC2 | A seal that differs                                 | It is scanned                                   | The screen shows both numbers      | TC2 shows a seal that differs         |
| AC3 | A delivery that is on site already                  | "Gate in" is pressed                            | The refusal shows in words         | TC3 refuses a second gate-in          |
| AC4 | A gate-in whose answer was lost                     | It is sent again                                | There is one visit                 | TC4 records a repeated gate-in once   |
| AC5 | Weighbridge, plate photo and RFID                   | The screen shows                                | Each is turned off with its reason | TC5 says what waits                   |

## FA14: Handheld gate: let a dispatch out

- **Tag:** Mockup. **Covers:** MOB-GatePass.
- **Module:** `products/loomtiq/apps/mobile`
- **Goal:** A guard records the gate-out of a dispatch.
- **Contract:** Exists: `POST dispatches/gate-out`.
- **Generator:** none
- **Files:** `src/gate/pass-check-screen.tsx` (from FA13), `src/gate/use-dispatch-gate-out.ts` (new), catalogue keys `floor.gate.out.*`
- **Copy this:** `core/shipping/ui/use-gate-out.ts`
- **After:** FA13
- **Order against other work:** After #1556 and #1557 (released together), which add refusals at gate-out.
- **Out of scope:** A check on a real handheld stays with a person.
- **Size:** about 220 lines
- **Review:** An independent stock review, then **RBP reads it before it is merged**: it posts or frees stock.

| AC  | Given                            | When                    | Then                                        | Test                               |
| --- | -------------------------------- | ----------------------- | ------------------------------------------- | ---------------------------------- |
| AC1 | A dispatch that is ready         | "Gate out" is confirmed | It is shipped once and the pass says "left" | TC1 ships a dispatch               |
| AC2 | Stock that is refused            | "Gate out" is confirmed | The refusal names the unit                  | TC2 names the refused unit         |
| AC3 | A gate-out whose answer was lost | It is sent again        | The stock leaves once                       | TC3 posts a repeated gate-out once |
