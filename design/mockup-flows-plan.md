# Mockup flows and the inward process pack: what is left, and in which order

**Status: proposed, 25 Dec 2026, third version.** Requested by the owner on 25 Dec 2026: every mockup flow from the supplier portal to dispatch, and every flow of the customer's inward process pack (steps P01 to P17, gates G1 to G5), in the app, with neutral support in the core and industry-specific templates.

It changes no ADR and builds nothing. The second version answered RBP's review of the first one. This one has the fixes RBP asked for on 25 Dec, after which issues may be opened lane by lane.

## 1. In short

- Of the 34 mockups from the supplier portal to dispatch, 1 is built as drawn, 22 are built with parts missing or turned off, and 11 are not built. Section 4 names each.
- **The mockups stop at the gate.** `design/screens` has no mockup of a dispatch or of finished goods. Those screens are built (ADR-0030) and this plan adds nothing to them except the gate's side of a dispatch.
- **108 small tasks can be built on accepted decisions**: 48 serve Phase 1 of the process pack, 15 serve its "Next" list, and 45 complete a mockup only. Each has one module and at most about 400 changed lines; 32 of them are contracts, pack files and wiring of 100 lines or fewer.
- **19 parts wait** for an ADR, a device, an outside service or the owner. The three texts of PR 1733 (W4, W19, W20) are answered and accepted, and prices (W22) are decided yes, all on 26 Dec 2026. Their tasks are in [w4-gate.md](tasks/mockup-flows/w4-gate.md) (GS1 to GS47), [w19-sampling.md](tasks/mockup-flows/w19-sampling.md) (QS1 to QS43) and [w20-parts.md](tasks/mockup-flows/w20-parts.md) (RP1 to RP37, SP1 to SP3). They are not in the counts above.
- Of the 11 mockups that are not built, these tasks build 6, some without the parts that wait. The other 5 wait whole: SUP-Loading, MOB-Loading, GRN-MIS, CON-Tracking and MOB-RFID.
- The largest single gap for the customer is approvals (W1), then scanning without a connection (W6).

## 2. Rules for every task

- **Reference:** the mockups in `design/screens`, nothing else.
- **Scope:** the manufacturing floor and its warehouse. No accounting, finance or planning screens, and no stock value. Some mockups name the other system in their header or texts. A screen does not copy that wording: it says "the connected system".
- **Core or template:** a capability is core and neutral. What differs by industry (reasons, words, limits, classes, weights) is pack data for both apparel and paints, and an industry's own screen or formula is an edition module. A rule or a number of one customer, such as an age band or a window of days, is a setting or pack data. Core says "customer", also where a mockup says "Buyer". Operating models, such as work at a subcontractor or between units, are core.
- **One module per task.** Its own tests, its lines in the translation catalogue and its exports belong to the task. A new page is two tasks: the screen in its module, then its route in the web app.
- **Contracts** are merged first, in their own task and pull request.
- **Look:** the mockup's look wins wherever it passes the WCAG contrast check. Its primary colour `#2580A5` gives 4.46 to 1 with white, under the 4.5 that normal text needs, so a button with white text keeps the kit's darker primary (confirmed by RBP).
- **Done:** a screen issue closes only with a side-by-side picture against its mockup.
- **Stock on a permission alone:** move, hold, release, transfer and return are built now, as the server allows them. Adjusting and scrapping wait for approvals (W1, ADR-0011 §6).
- **Review:** anything that posts or frees stock gets an independent review, and RBP reads it before it is merged. The same holds for sign-in and for a new table's row-level security.
- **No raw SQL:** a task that turns out to need it stops, as rule 5 says.
- **Export:** every export of this plan is a CSV file that a spreadsheet opens, as on the Executive page. GRN-MIS draws "Export Excel": its button says "Export" and gives the same CSV. No task writes an Excel file.
- **Apparel flow:** nothing changes for a branch until it uses the new part.
- **Packages:** `expo-camera` is approved. No other new dependency. NFC stays parked.

RBP writes these follow-ups itself, so they are not in this plan: lot attributes on the receipt, demo fabric and yarn tracked by lot, the parameter check for characteristic limits, the measured result to the lot, the lot on a produced line with its trace, and the capture screen for characteristic limits.

## 3. The process pack against the app

Compared again on `develop` at **52b7b90e** (25 Dec 2026) by reading the code and the ADRs. No tests were run. The first version was made at 3bdcad39. What changed since, for this plan:

- goods receipts of items tracked by lot work, with the lot of each package (#1407, #1416), and the measured result reaches the lot (#1420 to #1422, #1436);
- characteristic limits have their capture screen, and the web opens the screen that the scoring method names (#1418, #1419);
- a produced line has its lot, and a lot can be traced one level back (#1423 to #1425);
- the contracts, columns and ports for shelf life are there (#1540, #1541, #1543, #1546, #1547), and lane S has merged the pick order by first expired and the refusals of expired stock (#1548 to #1552);
- quality can inspect production output and has the action `adjust` (#1482, #1483), and inventory knows an item's class (#1456);
- the core reads its edition from configuration (lane E) and has a production module (lane P);
- no screen of a mockup became built, and no part that was turned off was turned on.

| Step                            | In the app today                                                       | Still missing                                                            | Where it lands                                             |
| ------------------------------- | ---------------------------------------------------------------------- | ------------------------------------------------------------------------ | ---------------------------------------------------------- |
| P01 Order release sync          | Orders by file upload; the file exchange for stock documents           | Orders picked up from a folder or an API                                 | [Go-live plan](warehouse-go-live-plan.md#1-scope), "Later" |
| P02 Packing list, blind receipt | Upload by the buyer or the supplier, typed by the buyer                | Receipt without an order; packing list as a must; typed by the supplier  | W7, W2                                                     |
| P03 Dock slot, notice           | Nothing                                                                | Doors, slots, messages                                                   | GS24 to GS45; W13                                          |
| P04 Gate-in, G1                 | Gate-in with details, checks and photos                                | The same on the handheld; hold or turn away a vehicle                    | FA13; GS1 to GS23, GS46, GS47; devices in W17              |
| P05 Unload, condition           | Timer, photos, discrepancies                                           | Issue and photo on one package                                           | RC4 to RC11, RC13, FA9 to FA11                             |
| P05a Deviation                  | Tolerance per rule, second person confirms                             | Note; receipt in parts; approval levels; claim                           | RC1 to RC3; RP1 to RP37; W1, W8                            |
| P06 Label and measure, G2       | Labels on the web, reprint with a reason, weights                      | Printing on the handheld; block without a label                          | W16                                                        |
| P07 Variance, samples           | Weight tolerance and findings                                          | Samples by plan                                                          | QS1 to QS18                                                |
| P08 Receipt to inspection stock | Built, by lot too                                                      | -                                                                        | -                                                          |
| P09 Pallet by order, lot, batch | Pallets at receiving, with the lot of each package                     | Rules on what may share a pallet; pallet capacity                        | W10                                                        |
| P10 Quarantine rack, G3         | Zone by status, suggested bin, another bin when it is full, scan check | Forklift tasks                                                           | W5                                                         |
| P11 Inspection                  | 4-point; characteristic limits as a method                             | Accept and reject numbers; samples, photos; certificates                 | QA1; QS1 to QS18, QS25, QS26, QS38, QS39; W11              |
| P11a More samples               | Nothing                                                                | Further inspection, by hand or by rule                                   | QS19 to QS24, QS35 to QS37                                 |
| P12 Laboratory, P13 shade       | Measured values on the lot                                             | Several tests per lot, shade groups                                      | W11                                                        |
| P14 Usage decision, G4          | Release, partial release, reject                                       | Only when every test is cleared; concession                              | W11, W1                                                    |
| P15 Stock status                | Built through the decision                                             | Hold and release by hand; adjust                                         | ST1 to ST8, FA2; W1                                        |
| P16 Re-stack, general rack, G5  | Put-away and whole-unit moves                                          | A warning when a place fills up; pallets by shade, same-lot bins, weight | ST27 to ST31; W10, W11                                     |
| P17 Visibility, order of issue  | Stock, history, first in first out, first expired, dock-to-stock       | Stock age and zone use; shade in allocation                              | MG10 to MG14, MG21 to MG24; W11                            |

Across the steps: alerts (W13), scanning without a connection (W6), standards the client sets itself (W12) and a daily check against the connected system (built). Chemicals, spares and hazardous goods need item classes, which lane I builds. Reading the room's temperature or humidity is not planned.

## 4. The mockups

"Today" is the state on `develop` at 52b7b90e. "Built" means that the screen does its work, and what is left of the drawing waits.

| Mockup                       | Today                                       | Tasks in this plan         | Rest waits in                                            |
| ---------------------------- | ------------------------------------------- | -------------------------- | -------------------------------------------------------- |
| SUP-Home                     | Built in part                               | GP8 to GP11, SP1 to SP3    | W2                                                       |
| SUP-PackingList              | Built in part                               | GP10                       | W2                                                       |
| SUP-GatePass                 | Built                                       | -                          | PDF and text message in W2; signed pass in W17           |
| SUP-Loading, MOB-Loading     | **Not built**                               | -                          | W3                                                       |
| ACC-SupplierInvite           | Built in part                               | GP14                       | Messages in W2                                           |
| GRN-Inbound                  | Built in part                               | RC12, GP12, GS23, RP34     | W14; the category column needs item classes (lane I)     |
| GRN-Gate                     | Built in part                               | GP12, GP13, GS19 to GS21   | W17                                                      |
| GRN-Receiving                | Built in part                               | RC4 to RC10, GS22, RP31    | -                                                        |
| GRN-Confirm                  | Built in part                               | RC1 to RC3, RC11, RC12     | W1, W8                                                   |
| GRN-Putaway                  | Built                                       | -                          | W5, W10                                                  |
| GRN-MIS                      | **Not built**                               | -                          | On time and in full (no task yet); claims in W8, weekly e-mail in W13 |
| GP-Hub                       | Built in part                               | GP1 to GP7                 | W1, W9, W15                                              |
| INS-Worklist                 | Built in part                               | QA2 to QA6, QA12, QS37     | W21 "Request material"; W11 "Yarn"; W5; "Trims AQL" needs a pack standard |
| INS-FourPoint, TAB-FourPoint | Built in part                               | QS31, QS33, QS39           | W11                                                      |
| INS-Decision                 | Built in part                               | QS35, QS36                 | W1, W8, W11                                              |
| INS-Standards                | **Not built**                               | QA9, QA10, QS40, QS41, QS43 | Editing in W12                                          |
| INS-PointLimits              | Built as drawn                              | -                          | -                                                        |
| INS-MIS                      | **Not built**                               | MG1 to MG9, MG15 to MG20   | W1, W2                                                   |
| INV-Overview                 | Built in part                               | ST25 to ST32               | W1, W5                                                   |
| INV-Stock                    | Built in part                               | ST1 to ST8, ST13 to ST21   | W1 "Adjust", W18                                         |
| INV-Movements                | Built in part                               | ST9 to ST12                | W1, W18                                                  |
| INV-Allocation               | Built in part                               | ST22 to ST24               | W13, W18                                                 |
| INV-MIS                      | **Not built**                               | MG10 to MG14, MG21 to MG24 | W13                                                      |
| CON-Tracking                 | **Not built**                               | -                          | W14                                                      |
| MOB-Home                     | Built in part                               | FA7, FA8                   | W1, W6, W15                                              |
| MOB-Receive                  | Built in part                               | FA6, FA9 to FA11, FA15     | W6; sampling on the handheld needs a decision of its own |
| MOB-Putaway                  | Built, "Bin full, suggest another" included | -                          | W5, W6, W10; device checks in #852 and #935              |
| MOB-Lookup                   | Built in part                               | FA1 to FA4                 | W16 "Print label", W23 "Report issue"                    |
| MOB-Camera                   | **Not built**                               | FA5, FA6                   | W6                                                       |
| MOB-GatePassList             | **Not built**                               | FA12, GS47                 | W1                                                       |
| MOB-GatePass                 | **Not built**                               | FA13, FA14, GS46           | W1, W15, W17                                             |
| MOB-RFID                     | **Not built**                               | -                          | W15                                                      |

The other connector screens were not compared again. Three drawn parts were checked one by one:

- INV-Overview "Start pick" opens the issue page of the request, which is built. ST26 and ST32 add the button.
- MOB-Putaway "Bin full, suggest another" works already (`products/loomtiq/apps/mobile/src/putaway/unit-putaway.tsx`).
- INS-Worklist draws the tabs "Yarn" and "Trims AQL". The tabs come from the standards of the pack, and the apparel pack has only the 4-point standard. A yarn standard needs the client's tests (W11). A trims standard needs a pack standard and the client's figures, after the method of QA1 and the sampling tasks QS1 to QS29.

## 5. Tasks that can be built now

"Tag" is the process pack's own: Phase 1, Next, or Mockup when the pack does not ask for it. "After" lists only what a task really needs. A Phase 1 task never waits for a later tag. Files, acceptance cases with their tests, size, review and scope are in the lane's file.

| Task | What it gives                                                                  | Tag     | After           | RBP reads first |
| ---- | ------------------------------------------------------------------------------ | ------- | --------------- | --------------- |
| RC1  | Contract: a note on a goods receipt                                            | Phase 1 | -               | -               |
| RC2  | A goods receipt keeps its note                                                 | Phase 1 | RC1             | -               |
| RC3  | Review page: the note                                                          | Phase 1 | RC2             | -               |
| RC4  | Contract: an issue flagged on one package                                      | Phase 1 | -               | -               |
| RC5  | The reasons for a package issue come from the pack                             | Phase 1 | RC4             | -               |
| RC6  | Pack data: package issue reasons for apparel                                   | Phase 1 | RC5             | -               |
| RC7  | Pack data: package issue reasons for paints                                    | Phase 1 | RC5             | -               |
| RC8  | A flagged package is kept with its receipt                                     | Phase 1 | RC4             | Yes             |
| RC9  | Flag an issue on one package                                                   | Phase 1 | RC5, RC8        | -               |
| RC10 | Receiving page: see and add package issues                                     | Phase 1 | RC9             | -               |
| RC11 | Review page: a flagged package is a finding                                    | Phase 1 | RC9             | -               |
| RC12 | Inbound board and review page can show how postings stand                      | Phase 1 | -               | -               |
| RC13 | The host loads the package issue reasons                                       | Phase 1 | RC5, RC6        | -               |
| GP13 | Gate page: the posting banner takes counts                                     | Phase 1 | -               | -               |
| GP12 | One reader for how postings stand, given to the board, the review and the gate | Phase 1 | RC12, GP13      | -               |
| GP1  | Contract: one register over all gate passes                                    | Mockup  | -               | -               |
| GP2  | Purchasing lists the inbound passes of a branch                                | Mockup  | GP1             | -               |
| GP3  | Shipping lists the outbound passes of a branch                                 | Mockup  | GP1             | -               |
| GP4  | The gate reads one register from two sources                                   | Mockup  | GP1             | -               |
| GP5  | The host gives the gate its two pass sources                                   | Mockup  | GP2, GP3, GP4   | -               |
| GP6  | Gate pass register screen                                                      | Mockup  | GP4             | -               |
| GP7  | Web page for the gate pass register                                            | Mockup  | GP5, GP6        | -               |
| GP8  | Contract: a supplier reads one of its orders                                   | Mockup  | -               | -               |
| GP9  | A supplier reads one of its orders                                             | Mockup  | GP8             | -               |
| GP10 | Supplier screens: the order, and an upload text that fits                      | Mockup  | GP9             | -               |
| GP11 | Supplier route for one order                                                   | Mockup  | GP10            | -               |
| GP14 | Reset the password of a supplier user from the invite dialog                   | Mockup  | -               | Yes             |
| QA1  | Scoring method that counts defects against accept and reject numbers           | Phase 1 | -               | -               |
| QA2  | Contract: assignment, the worklist figures and the last result of a unit       | Phase 1 | -               | -               |
| QA3  | Give an inspection request to a person                                         | Mockup  | QA2             | -               |
| QA4  | What is due, late and how long inspections take                                | Mockup  | QA2             | -               |
| QA6  | Worklist: "My work", and assign from a card                                    | Mockup  | QA3             | -               |
| QA9  | Standards screen: what is tested and what passes                               | Mockup  | -               | -               |
| QA10 | Web page for the standards                                                     | Mockup  | QA9             | -               |
| QA11 | The last inspection result of a handling unit                                  | Mockup  | QA2             | -               |
| QA12 | Setting: over how many days the turnaround is measured                         | Mockup  | QA4             | -               |
| QA5  | Worklist: the four tiles show figures                                          | Mockup  | QA4, QA12       | -               |
| ST1  | Contract: reasons for holding stock, and a hold on a whole handling unit       | Phase 1 | -               | -               |
| ST2  | The reasons for holding stock come from the pack                               | Phase 1 | ST1             | -               |
| ST3  | Pack data: hold reasons for apparel                                            | Phase 1 | ST2             | -               |
| ST4  | Pack data: hold reasons for paints                                             | Phase 1 | ST2             | -               |
| ST5  | The host loads the hold reasons                                                | Phase 1 | ST2, ST3        | -               |
| ST6  | Hold or release a whole handling unit                                          | Phase 1 | ST1             | Yes             |
| ST7  | Stock page: move a line                                                        | Phase 1 | -               | Yes             |
| ST8  | Stock page: hold and release a line                                            | Phase 1 | ST5, ST6        | Yes             |
| ST25 | Storekeeper home: the scan box                                                 | Phase 1 | -               | -               |
| ST26 | Storekeeper home: next up, with "Start pick"                                   | Phase 1 | -               | -               |
| ST27 | Contract: places that are nearly full                                          | Phase 1 | -               | -               |
| ST28 | Which places are nearly full                                                   | Phase 1 | ST27            | -               |
| ST29 | Pack data: when a place counts as nearly full in apparel                       | Phase 1 | ST28            | -               |
| ST30 | Pack data: when a place counts as nearly full in paints                        | Phase 1 | ST28            | -               |
| ST31 | Storekeeper home: warn about nearly full places                                | Phase 1 | ST28            | -               |
| ST32 | Web page: the storekeeper home opens what was scanned or chosen                | Phase 1 | ST25, ST26      | -               |
| ST9  | Contract: filter the list of movements                                         | Mockup  | -               | -               |
| ST10 | The list of movements can be filtered                                          | Mockup  | ST9             | -               |
| ST11 | Movements page: start a transfer or a return, and filter                       | Mockup  | ST7, ST10       | Yes             |
| ST12 | Web page: the movement filters in the address                                  | Mockup  | ST11            | -               |
| ST13 | Contract: stock in groups, and stock of one lot                                | Mockup  | -               | -               |
| ST14 | The stock list can be asked for one lot                                        | Mockup  | ST13            | -               |
| ST15 | Stock in groups with exact totals                                              | Mockup  | ST13            | -               |
| ST16 | Stock page: grouping                                                           | Mockup  | ST15            | -               |
| ST17 | Stock page: export                                                             | Mockup  | -               | -               |
| ST18 | Contract: a person's saved stock views                                         | Mockup  | -               | -               |
| ST19 | A person's saved views are stored                                              | Mockup  | ST18            | -               |
| ST20 | Stock page: saved views                                                        | Mockup  | ST16, ST18      | -               |
| ST21 | Web page: saved stock views                                                    | Mockup  | ST19, ST20      | -               |
| ST22 | Contract: who holds stock                                                      | Mockup  | -               | -               |
| ST23 | The holds behind the allocation board                                          | Mockup  | ST22            | -               |
| ST24 | Allocation board: see and release a hold                                       | Mockup  | ST23            | Yes             |
| FA1  | Handheld lookup: move a unit to another bin                                    | Phase 1 | -               | Yes             |
| FA2  | Handheld lookup: put a unit on hold                                            | Phase 1 | ST5, ST6        | Yes             |
| FA9  | Field kit: take one photo and send it                                          | Phase 1 | -               | -               |
| FA10 | Handheld receiving: flag a package                                             | Phase 1 | RC9, RC13       | -               |
| FA15 | The field app says why it needs the camera                                     | Phase 1 | -               | -               |
| FA11 | Handheld receiving: a photo with the flag                                      | Phase 1 | FA9, FA10, FA15 | -               |
| FA3  | Handheld lookup: the stock of a lot                                            | Mockup  | ST14            | -               |
| FA4  | Handheld lookup: how a unit scored                                             | Mockup  | QA11            | -               |
| FA5  | Field kit: a camera view that keeps scanning                                   | Mockup  | -               | -               |
| FA6  | Handheld receiving: scan many packages with the camera                         | Mockup  | FA5             | -               |
| FA7  | Handheld home: what waits                                                      | Mockup  | -               | -               |
| FA8  | Handheld home: scan a gate pass to open its delivery                           | Mockup  | -               | -               |
| FA12 | Handheld gate: the list of passes                                              | Mockup  | GP5             | -               |
| FA13 | Handheld gate: check a pass and let the vehicle in                             | Mockup  | FA12            | -               |
| FA14 | Handheld gate: let a dispatch out                                              | Mockup  | FA13            | Yes             |
| MG10 | Contract: how healthy the stock is                                             | Phase 1 | -               | -               |
| MG12 | How full the zones are, and how exact the counts were                          | Phase 1 | MG10, ST28      | -               |
| MG21 | The age bands and the idle days come from the pack                             | Phase 1 | MG10            | -               |
| MG11 | How old the stock is, and what did not move                                    | Phase 1 | MG10, MG21      | -               |
| MG13 | Stock health screen                                                            | Phase 1 | MG11, MG12      | -               |
| MG22 | Pack data: age bands and idle days for apparel                                 | Phase 1 | MG21            | -               |
| MG23 | Pack data: age bands and idle days for paints                                  | Phase 1 | MG21            | -               |
| MG24 | The host loads the age bands and the idle days                                 | Phase 1 | MG11, MG22      | -               |
| MG14 | Web page for stock health                                                      | Phase 1 | MG13, MG24      | -               |
| MG1  | Contract: quality figures by supplier                                          | Next    | -               | -               |
| MG3  | Quality figures by week and by defect                                          | Next    | MG1             | -               |
| MG15 | Contract: the events of a lot result and a decision                            | Next    | -               | -               |
| MG16 | Quality has an outbox                                                          | Next    | MG15            | Yes             |
| MG17 | A lot result and a decision write their event                                  | Next    | MG16            | Yes             |
| MG18 | The supplier figures as a read model                                           | Next    | MG16            | Yes             |
| MG2  | Quality figures by supplier, from the read model                               | Next    | MG1, MG18       | -               |
| MG4  | Supplier score from weights in the pack                                        | Next    | MG2             | -               |
| MG5  | Pack data: supplier score weights for apparel                                  | Next    | MG4             | -               |
| MG6  | Pack data: supplier score weights for paints                                   | Next    | MG4             | -               |
| MG7  | The host loads the supplier score weights                                      | Next    | MG4, MG5        | -               |
| MG8  | Supplier quality screen                                                        | Next    | MG2, MG3        | -               |
| MG19 | Rebuild the supplier figures from the events                                   | Next    | MG18            | -               |
| MG20 | The host runs the projection                                                   | Next    | MG17, MG18      | -               |
| MG9  | Web page for supplier quality                                                  | Next    | MG8, MG20       | -               |

## 6. Lanes

Six lanes. One thread works in a lane, one task at a time, in this order: Phase 1 first, then Next, then Mockup. The order inside a lane is only the order of priority. A free thread may take any task whose "After" is merged, except where two tasks change the same file.

| Lane                                                            | Tasks, in order                                                                                                                                                                       |
| --------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **[A. Receiving](tasks/mockup-flows/lane-a.md)**                | RC1, RC2, RC3, RC4, RC5, RC6, RC7, RC8, RC9, RC10, RC11, RC12, RC13                                                                                                                   |
| **[B. Gate and supplier portal](tasks/mockup-flows/lane-b.md)** | GP13, GP12, GP1, GP2, GP3, GP4, GP5, GP6, GP7, GP8, GP9, GP10, GP11, GP14                                                                                                             |
| **[C. Quality](tasks/mockup-flows/lane-c.md)**                  | QA1, QA2, QA3, QA4, QA6, QA9, QA10, QA11, QA12, QA5                                                                                                                                   |
| **[D. Stock pages](tasks/mockup-flows/lane-d.md)**              | ST1, ST2, ST3, ST4, ST5, ST6, ST7, ST8, ST25, ST26, ST27, ST28, ST29, ST30, ST31, ST32, ST9, ST10, ST11, ST12, ST13, ST14, ST15, ST16, ST17, ST18, ST19, ST20, ST21, ST22, ST23, ST24 |
| **[E. Field app](tasks/mockup-flows/lane-e.md)**                | FA1, FA2, FA9, FA10, FA15, FA11, FA3, FA4, FA5, FA6, FA7, FA8, FA12, FA13, FA14                                                                                                       |
| **[F. Management pages](tasks/mockup-flows/lane-f.md)**         | MG10, MG12, MG21, MG11, MG13, MG22, MG23, MG24, MG14, MG1, MG3, MG15, MG16, MG17, MG18, MG2, MG4, MG5, MG6, MG7, MG8, MG19, MG20, MG9                                                 |

### Order against the paints lanes

These are the real collisions: the paints lanes (#1385) change the same tables or files. The paints task goes first unless the table says otherwise. Each task also names its own.

| Place                                       | Paints tasks                | Tasks of this plan that come after                   |
| ------------------------------------------- | --------------------------- | ---------------------------------------------------- |
| Inventory: posting files of a handling unit | #1569, not at the same time | ST6                                                  |
| Inventory: movement contract and queries    | #1563, #1573                | ST9, ST10                                            |
| Inventory: return against an order          | #1506                       | ST11                                                 |
| Purchasing: confirm of a receipt            | #1554                       | RC2: the later one rebases                           |
| Purchasing: receipt line screen             | #1555                       | RC3, RC10                                            |
| Shipping: refusals at gate-out              | #1556 with #1557            | FA14; GP3 is near it                                 |
| Host: `ports.ts`                            | #1517, #1518, #1557         | GP5, QA12, RC13, ST5, MG7, MG20, MG24: one at a time |
| Web: `quality-routes.ts`                    | #1474                       | QA10, MG9                                            |

These were in the table before and are merged now, so nothing waits for them: #1418, #1419, #1456, #1457, #1482, #1483, #1548 to #1550, #1552, #1553, #1560 and #1562.

Within this plan, FA12 comes after FA7, because both change the home of the field app. ST28 builds the read of units against capacity, and MG12 uses it.

**Migrations:** one schema change at a time per module. This plan has two in purchasing (RC2, then RC8) and four in quality (QS8 of W19 first, then QA3, MG16, MG18). The accepted amendments bring more in purchasing, after RC2 and RC8: the two turns of W20, RP4 then RP5. They bring three in gate, in this order: GS6, GS25, GS36. It has none in inventory, where #1566 has its turn, nor in shipping, access or master data.

Shared by all lanes, and only added to: the translation catalogue, the `index.ts` of `core/contracts`, the web's route files, and the packs' `en.json` and `CHANGELOG.md`. When two tasks meet there, the later one keeps both additions.

## 7. What waits

The questions, and the outline tests of the other parts, are in [waiting.md](tasks/mockup-flows/waiting.md). W4, W19, W20 and W22 no longer wait: the owner accepted them on 26 Dec 2026, and their tasks are in [w4-gate.md](tasks/mockup-flows/w4-gate.md), [w19-sampling.md](tasks/mockup-flows/w19-sampling.md) and [w20-parts.md](tasks/mockup-flows/w20-parts.md).

| Part                                                                                             | Tag                                        | Waits for                               |
| ------------------------------------------------------------------------------------------------ | ------------------------------------------ | --------------------------------------- |
| W1 Approvals: one inbox and one rule set for documents that need a second person                 | Phase 1                                    | ADR                                     |
| W2 Supplier portal, second part: accept an order, answer a claim, type a packing list            | Phase 1 (packing list) and mockup          | ADR                                     |
| W3 Vehicle loading at the supplier                                                               | Mockup                                     | ADR                                     |
| W5 Move tasks for forklift drivers, with priority                                                | Phase 1                                    | ADR                                     |
| W6 Handheld scanning without a connection                                                        | Phase 1                                    | ADR                                     |
| W7 Receipt without a purchase order, and a packing list as a must before the gate                | Phase 1                                    | ADR                                     |
| W8 Supplier claims and return to the supplier                                                    | Phase 1                                    | ADR                                     |
| W9 Returnable goods and gate passes without a dispatch                                           | Mockup                                     | ADR                                     |
| W10 Rack and pallet rules, second part: weight, hard limits, ranking and what may share a pallet | Phase 1                                    | ADR                                     |
| W11 Several tests on one lot: laboratory, shade, shrinkage                                       | Phase 1                                    | ADR                                     |
| W12 Standards a quality lead can edit and publish                                                | Phase 1 (rules a client can set)           | ADR                                     |
| W13 Alerts and escalation when something waits too long                                          | Phase 1                                    | ADR and an outside service              |
| W14 Vehicle tracking between the supplier and the gate                                           | Mockup                                     | Outside service                         |
| W15 RFID: counting packages at the gate and in the racks                                         | Next                                       | Device                                  |
| W16 Printing from the handheld, and no put-away without a label                                  | Phase 1                                    | ADR and a device                        |
| W17 Weighbridge, number plate and signed pass checks at the gate                                 | Mockup                                     | Device and an outside service           |
| W18 Stock kept for an order, and moving it from one order to another                             | Mockup                                     | Owner's decision                        |
| W21 Request material to the inspection place                                                     | Mockup                                     | CTO office, with #888                   |
| W23 "Report issue" on the handheld lookup                                                        | Mockup                                     | Owner's decision                        |

Suggested order of the decisions, by what the process pack asks for in Phase 1:

1. W1 approvals. Adjusting and scrapping, receipts without an order (W7), returnable goods (W9) and a concession (W11) lean on it.
2. W6 scanning without a connection.
3. W11, then W12, after the sampling tasks (QS1 to QS43).
4. W5 and W10, tasks and rack rules, then W7.
5. W2 and W3, one amendment of ADR-0031.
6. W8, W13 and W16. Then the rest.

## 8. For the owner

Yes or no on each. No answer keeps the part waiting and stops nothing else.

1. **Supplier portal, second part** (W2, W3): may the amendment of ADR-0031 be written for accepting and rejecting orders, revisions, claims, vehicle loading, text messages and PDF?
2. **Prices** (W22): decided yes on 26 Dec 2026. A supplier sees the prices of its own order lines, read-only (amendment of ADR-0031, 26 Dec 2026). The tasks are SP1 to SP3.
3. **RFID** (W15): is it wanted, and with which reader and tags?
4. **Shipment tracking** (W14): which carrier or tracking service?
5. **The other ADR texts** (W1, W5 to W13, W16): may they be written as Proposed, in the order of section 7?
6. **Stock kept for an order** (W18): which order does it follow, while the app has no customer order?
7. **Message channels** (W13): which provider sends e-mail, text messages or WhatsApp?

For the client: the reasons for package issues and holds, the share at which a place counts as nearly full, the age bands and idle days of the stock, and the scorecard weights. The packs carry examples until then.

## 9. Not checked, and risks

- The tablet variants of the mockups, a real handheld, a printer and a live server were not part of the check.
- The sizes are estimates. The largest are MG8, MG13 (390 lines each), GP6 and ST11 (380 each).
- The comparison is a day's picture. The paints lanes merge every hour, so a task is checked against `develop` once more when its issue is written.
- ST7, ST8, FA1 and FA2 let a person move or hold stock with one permission, as the server does today. Every one of them is in the history with who and when.
- The supplier figures are a read model, as ADR-0026 decision 9 says. Quality writes no events today, so MG15 to MG20 come first, and the figures start with the lots decided after MG17. Older lots are not filled in; the page names the month its figures start.
- MG17 is on the path that decides held stock. It adds an event and changes no posting.
- GP8 and GP9 show a supplier the received quantity of its own order line, from the order's figures and not from a goods receipt (decided by RBP).
