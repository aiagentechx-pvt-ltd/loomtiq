# Mockup flows and the inward process pack: what is left, and in which order

**Status: proposed, 25 Dec 2026.** Requested by the owner on 25 Dec 2026: every mockup flow from the supplier portal to dispatch, and every flow of the customer's inward process pack (steps P01 to P17, gates G1 to G5), in the app, with neutral support in the core and industry-specific templates.

RBP reads this plan before any issue is opened. Until then the tasks exist only here. It does not change an ADR and builds nothing.

## 1. In short

- Of the 34 mockups from the supplier portal to dispatch, 1 is built as drawn, 22 are built with parts missing or turned off, and 11 are not built.
- **49 tasks can be built now** on accepted decisions, in six lanes: 25 serve Phase 1 of the process pack, 4 serve its "Next" list, and 20 complete a mockup only.
- **18 parts wait** for an ADR, a device, an outside service or the owner. Most of the process pack that is still missing is among them.
- The largest single gap for the customer is approvals (W1), then scanning without a connection (W6).

## 2. Rules for every task

- **Reference:** the mockups in `design/screens`, nothing else.
- **Scope:** the manufacturing floor and its warehouse. No accounting, finance or planning screens, and none of their words. The other system is "the connected system".
- **Core or template:** a capability is core and neutral. What differs by industry (reasons, words, limits, plans, weights) is pack data for both apparel and paints, and an industry's own screen or formula is an edition module. Operating models, such as work at a subcontractor or between units, are core.
- **Look:** the mockup's look wins wherever it passes the WCAG contrast check. Its primary colour `#2580A5` gives 4.46 to 1 with white, just under the 4.5 that normal text needs. It passes the 3 to 1 for large text, icons and borders. So a button with white text of normal size keeps the kit's darker primary unless RBP decides otherwise.
- **Done:** a screen issue closes only with a side-by-side picture against its mockup.
- **Stock:** anything that moves, holds or adjusts stock gets an independent review, and RBP reads it before it is merged. The same holds for sign-in, a new table's row-level security, and raw SQL.
- **Apparel flow:** nothing changes for a branch until it switches the new part on. New settings are off by default.
- **Packages:** `expo-camera` is approved for batch scanning. No other new dependency. NFC stays parked.
- **Contracts** are merged first, in their own pull request.

RBP writes these follow-ups itself, so they are not in this plan: lot attributes on the receipt, demo fabric and yarn tracked by lot, the parameter check for characteristic limits, the measured result to the lot, the lot on a produced line with its trace, and the capture screen for characteristic limits. #1407 comes before task A2.

## 3. The process pack against the app

Checked on `develop` at 3bdcad39 by reading the code and the ADRs. No tests were run. The earlier check of 16 Dec is in [the go-live plan](warehouse-go-live-plan.md#2-where-the-flow-stands-16-dec-2026).

| Step                            | In the app today                                             | Still missing                                                           | Where it lands                                             |
| ------------------------------- | ------------------------------------------------------------ | ----------------------------------------------------------------------- | ---------------------------------------------------------- |
| P01 Order release sync          | Orders by file upload; the file exchange for stock documents | Orders picked up from a folder or an API                                | [Go-live plan](warehouse-go-live-plan.md#1-scope), "Later" |
| P02 Packing list, blind receipt | Upload by the buyer or the supplier, typed by the buyer      | Receipt without an order; packing list as a must; typed by the supplier | W7, W2                                                     |
| P03 Dock slot, notice           | Nothing                                                      | Doors, slots, messages                                                  | W4, W13                                                    |
| P04 Gate-in, G1                 | Gate-in with details, checks and photos                      | Hold or turn away a vehicle                                             | B1 to B3; devices in W17                                   |
| P05 Unload, condition           | Timer, photos, discrepancies                                 | Issue and photo on one package                                          | A1, A4, A5, E6                                             |
| P05a Deviation                  | Tolerance per rule, second person confirms                   | Partial receipt and note; approval levels; claim                        | A2, A3; W1, W8                                             |
| P06 Label and measure, G2       | Labels on the web, reprint with a reason, weights            | Printing on the handheld; block without a label                         | W16                                                        |
| P07 Variance, samples           | Weight tolerance and findings                                | Samples chosen by plan; flagged packages always in                      | C1, C4, C5                                                 |
| P08 Receipt to inspection stock | Built                                                        | -                                                                       | -                                                          |
| P09 Pallet by order, lot, batch | Pallets at receiving                                         | Rules on what may share a pallet; pallet capacity                       | W10                                                        |
| P10 Quarantine rack, G3         | Zone by status, suggested bin, scan check                    | Forklift tasks                                                          | W5                                                         |
| P11 Inspection                  | 4-point; characteristic limits as a method                   | Accept and reject numbers; samples; photos; certificates                | C2, C4, C9, C10; W11                                       |
| P11a More samples               | Nothing                                                      | By hand now; by rule later                                              | C8; W11                                                    |
| P12 Laboratory, P13 shade       | Nothing beyond the attributes                                | Several tests per lot, shade groups                                     | W11                                                        |
| P14 Usage decision, G4          | Release, partial release, reject                             | Only when every test is cleared; concession                             | W11, W1                                                    |
| P15 Stock status                | Built through the decision                                   | Hold, release and adjust by hand on a page                              | D1, D2, E1                                                 |
| P16 Re-stack, general rack, G5  | Put-away and whole-unit moves                                | Pallets by shade; same-lot bins; weight                                 | W10, W11                                                   |
| P17 Visibility, order of issue  | Stock, history, first in first out, dock-to-stock            | Stock age, zone use, shade in allocation; first expired                 | F8, F9; #1385 for expiry                                   |

Across the steps: alerts (W13), scanning without a connection (W6), standards the client sets itself (W12) and a daily check against the connected system (built). Chemicals, spares and hazardous goods need item classes, which are in the paints epic (#1385). Reading the room's temperature or humidity is not planned.

## 4. The mockups

| Mockup                         | Built by    | Rest waits in                                           |
| ------------------------------ | ----------- | ------------------------------------------------------- |
| SUP-Home, SUP-PackingList      | B6          | W2                                                      |
| SUP-GatePass                   | -           | W2, W17                                                 |
| SUP-Loading, MOB-Loading       | -           | W3                                                      |
| ACC-SupplierInvite             | B7          | -                                                       |
| GRN-Inbound                    | A6          | W4, W14; the category column needs item classes (#1385) |
| GRN-Gate                       | B3          | W4, W17                                                 |
| GRN-Receiving                  | A2, A5      | W4                                                      |
| GRN-Confirm                    | A3, A5, A6  | W1, W8                                                  |
| GRN-Putaway                    | -           | W5, W10                                                 |
| GRN-MIS                        | F2, F3, F4  | W8, W13                                                 |
| GP-Hub                         | B4, B5      | W1, W9, W15                                             |
| INS-Worklist                   | C6, C7      | W5, W11                                                 |
| INS-FourPoint, TAB-FourPoint   | C5, C9, C10 | W11                                                     |
| INS-Decision                   | C5, C8      | W1, W8, W11                                             |
| INS-Standards                  | C11         | W12                                                     |
| INS-MIS                        | F5, F6, F7  | W1, W2                                                  |
| INV-Overview                   | D7          | W1, W5                                                  |
| INV-Stock                      | D2, D4, D5  | W18                                                     |
| INV-Movements                  | D3          | W1, W18                                                 |
| INV-Allocation                 | D6          | W13, W18                                                |
| INV-MIS                        | F8, F9      | W13                                                     |
| CON-Tracking                   | -           | W14                                                     |
| MOB-Home                       | E5          | W1, W6, W15                                             |
| MOB-Receive                    | E4, E6      | W6                                                      |
| MOB-Putaway                    | -           | W5, W6, W10; device checks in #852 and #935             |
| MOB-Lookup                     | E1, E2      | W16                                                     |
| MOB-Camera                     | E3, E4      | W6                                                      |
| MOB-GatePassList, MOB-GatePass | E7, E8      | W1, W15, W17                                            |
| MOB-RFID                       | -           | W15                                                     |

INS-PointLimits needs nothing. The other connector screens were not compared again.

## 5. Tasks that can be built now

"Tag" is the process pack's own: Phase 1, Next, or Mockup when the pack does not ask for it. "After" lists what must be merged first. Each task links to its files, its acceptance tests and what is out of scope through its lane.

| Task | What it gives                                                                    | Tag     | After       | RBP reads first |
| ---- | -------------------------------------------------------------------------------- | ------- | ----------- | --------------- |
| A1   | Contracts for the receipt note, the partial receipt and package issues           | Phase 1 | -           | -               |
| A2   | A goods receipt keeps a note, and can be confirmed with the rest still to come   | Phase 1 | A1          | Yes             |
| A3   | Review page: partial goods receipt and the note                                  | Phase 1 | A2          | -               |
| A4   | Flag an issue on one package while unloading                                     | Phase 1 | A1, A2      | Yes             |
| A5   | Receiving and review pages show flagged packages                                 | Phase 1 | A4          | -               |
| A6   | Inbound board and review page show the state of postings to the connected system | Mockup  | A5          | -               |
| B1   | Contracts for a held vehicle and the gate pass register                          | Phase 1 | -           | -               |
| B2   | A vehicle can be held at the gate, let in or turned away                         | Phase 1 | B1          | Yes             |
| B3   | Gate page: hold, let in and turn away                                            | Phase 1 | B2          | -               |
| B4   | One register over inbound and outbound gate passes                               | Mockup  | B1          | -               |
| B5   | Gate passes page with the register                                               | Mockup  | B4          | -               |
| B6   | Supplier portal: the details of an order                                         | Mockup  | B5          | -               |
| B7   | Reset the password of a supplier user from the invite page                       | Mockup  | B6          | Yes             |
| C1   | Sampling plans: how many units, and which ones                                   | Phase 1 | -           | -               |
| C2   | Scoring method that counts defects against accept and reject numbers             | Phase 1 | C1          | -               |
| C3   | Contracts for samples, assignment, further inspection and defect photos          | Phase 1 | C2          | -               |
| C4   | The system picks the sample units, when a branch switches it on                  | Phase 1 | C1, C3, A4  | Yes             |
| C5   | Screens show the chosen sample                                                   | Phase 1 | C4          | -               |
| C8   | "Hold and inspect more" sends a lot back for further units                       | Phase 1 | C4          | -               |
| C6   | Assign an inspection, and count what is due                                      | Mockup  | C8          | -               |
| C7   | Worklist page: my work, team and the four tiles                                  | Mockup  | C6          | -               |
| C9   | A defect can carry photos                                                        | Mockup  | C7          | Yes             |
| C10  | 4-point pages: defect photos and the defects along the roll                      | Mockup  | C9          | -               |
| C11  | Standards page: what is tested, how many units, and what passes                  | Mockup  | C10, C5     | -               |
| C12  | The last inspection result of a handling unit                                    | Mockup  | C11         | -               |
| D1   | Reasons for holding, adjusting and scrapping stock                               | Phase 1 | -           | -               |
| D2   | Stock page: move, hold, release and adjust a line                                | Phase 1 | D1          | Yes             |
| D3   | Movements page: start a transfer, a return, a scrap or an adjustment             | Phase 1 | D2          | Yes             |
| D7   | Storekeeper home: scan box, next up and capacity warning                         | Phase 1 | D3          | -               |
| D4   | Stock grouped by item and lot, or by place                                       | Mockup  | D7          | -               |
| D5   | Stock page: grouping, export and saved views                                     | Mockup  | D4, D3      | -               |
| D6   | Allocation board: who holds the stock, and release it                            | Mockup  | D5          | Yes             |
| E1   | Handheld lookup: move to a bin and put on hold                                   | Phase 1 | D1          | Yes             |
| E3   | Field kit: a camera view that keeps scanning                                     | Mockup  | E1          | -               |
| E4   | Handheld receiving: scan many packages with the camera                           | Mockup  | E3          | -               |
| E6   | Handheld receiving: flag a package                                               | Phase 1 | A4, E4      | -               |
| E5   | Handheld home: queue figures, and one scan box for everything                    | Mockup  | E4          | -               |
| E7   | Handheld gate: the list of gate passes                                           | Mockup  | B4, B2, E5  | -               |
| E8   | Handheld gate: check a pass, then gate in, gate out, hold or turn away           | Mockup  | E7          | Yes             |
| E2   | Handheld lookup: stock of a lot, and the inspection result of a unit             | Mockup  | D4, C12, E5 | -               |
| F1   | Contracts for the inbound, quality and stock dashboards                          | Phase 1 | -           | -               |
| F2   | Inbound figures: time per stage, packages per day, discrepancies by reason       | Phase 1 | F1          | -               |
| F8   | Stock health figures: age, no movement, space and count accuracy                 | Phase 1 | F2          | -               |
| F3   | Supplier delivery figures: on time, exact and with discrepancies                 | Next    | F8          | -               |
| F4   | Page: inbound and supplier delivery                                              | Phase 1 | F3          | -               |
| F9   | Page: stock health                                                               | Phase 1 | F8, F4      | -               |
| F5   | Quality figures by supplier, by defect and by week                               | Next    | F9          | -               |
| F6   | Supplier quality score from weights in the pack                                  | Next    | F5, C1      | -               |
| F7   | Page: supplier quality                                                           | Next    | F6, F4      | -               |

## 6. Lanes

Six lanes, each with its own folders. One thread works in a lane, one task at a time, in this order. Phase 1 tasks come first wherever a dependency allows it.

| Lane                                                            | Works in                                                                                        | Tasks, in order                                   |
| --------------------------------------------------------------- | ----------------------------------------------------------------------------------------------- | ------------------------------------------------- |
| **[A. Receiving](tasks/mockup-flows/lane-a.md)**                | `core/purchasing` (staff side)                                                                  | A1, A2, A3, A4, A5, A6                            |
| **[B. Gate and supplier portal](tasks/mockup-flows/lane-b.md)** | `core/gate`, the supplier-portal files of `core/purchasing`, the invite dialog of `core/access` | B1, B2, B3, B4, B5, B6, B7                        |
| **[C. Quality](tasks/mockup-flows/lane-c.md)**                  | `core/quality`, `modules/fabric-inspection`                                                     | C1, C2, C3, C4, C5, C8, C6, C7, C9, C10, C11, C12 |
| **[D. Stock pages](tasks/mockup-flows/lane-d.md)**              | `core/inventory`                                                                                | D1, D2, D3, D7, D4, D5, D6                        |
| **[E. Field app](tasks/mockup-flows/lane-e.md)**                | `apps/mobile`, `platform/mobile-ui`                                                             | E1, E3, E4, E6, E5, E7, E8, E2                    |
| **[F. Management pages](tasks/mockup-flows/lane-f.md)**         | new files for measures and pages in `core/purchasing`, `core/quality` and `core/inventory`      | F1, F2, F8, F3, F4, F9, F5, F6, F7                |

Lane F adds new files beside those of lanes A, C and D and changes none of their screens. Six places are still shared by all lanes, and each lane only adds to them:

- the translation catalogue (`platform/i18n/src`), each lane under its own key prefix;
- the `index.ts` of `core/contracts` and of a module;
- the route and permission lists, and the measures controller, which only lane F changes;
- the host's `ports.ts`, `pack-source.ts` and `groups.ts`;
- the packs' `en.json` and `CHANGELOG.md`, changed by A4, C1, D1 and F6;
- `design/` status notes.

When two lanes meet there, the later one keeps both additions. Migrations of one module stay in one lane: purchasing in A, gate in B, quality in C.

The lanes cross at a few points. C4 uses the package issues of A4. E1 needs D1; E6 needs A4; E7 and E8 need B2 and B4; E2 needs D4 and C12, so it comes last.

## 7. What waits

The details and outline tests are in [waiting.md](tasks/mockup-flows/waiting.md).

| Part                                                                                             | Tag                               | Waits for                     |
| ------------------------------------------------------------------------------------------------ | --------------------------------- | ----------------------------- |
| W1 Approvals: one inbox and one rule set for documents that need a second person                 | Phase 1                           | ADR                           |
| W2 Supplier portal, second part: accept an order, answer a claim, type a packing list            | Phase 1 (packing list) and mockup | ADR                           |
| W3 Vehicle loading at the supplier                                                               | Mockup                            | ADR                           |
| W4 Dock doors and arrival slots                                                                  | Phase 1                           | ADR                           |
| W5 Move tasks for forklift drivers, with priority                                                | Phase 1                           | ADR                           |
| W6 Handheld scanning without a connection                                                        | Phase 1                           | ADR                           |
| W7 Receipt without a purchase order, and a packing list as a must before the gate                | Phase 1                           | ADR                           |
| W8 Supplier claims and return to the supplier                                                    | Phase 1                           | ADR                           |
| W9 Returnable goods and gate passes without a dispatch                                           | Mockup                            | ADR                           |
| W10 Rack and pallet rules, second part: weight, hard limits, ranking and what may share a pallet | Phase 1                           | ADR                           |
| W11 Several tests on one lot: laboratory, shade, shrinkage, and more units after a failure       | Phase 1                           | ADR                           |
| W12 Standards a quality lead can edit and publish                                                | Phase 1 (rules a client can set)  | ADR                           |
| W13 Alerts and escalation when something waits too long                                          | Phase 1                           | ADR and an outside service    |
| W14 Vehicle tracking between the supplier and the gate                                           | Mockup                            | Outside service               |
| W15 RFID: counting packages at the gate and in the racks                                         | Next                              | Device                        |
| W16 Printing from the handheld, and no put-away without a label                                  | Phase 1                           | ADR and a device              |
| W17 Weighbridge, number plate and signed pass checks at the gate                                 | Mockup                            | Device and an outside service |
| W18 Stock kept for an order, and moving it from one order to another                             | Mockup                            | Owner's decision              |

Suggested order of the decisions, by what the process pack asks for in Phase 1:

1. W1 approvals. Five other parts lean on it.
2. W6 scanning without a connection.
3. W11 and W12, one amendment of ADR-0026.
4. W4 and W7, one amendment of ADR-0025.
5. W5 and W10, tasks and rack rules.
6. W2 and W3, one amendment of ADR-0031.
7. W8, W13 and W16. Then the rest.

## 8. For the owner

Yes or no on each. No answer keeps the part waiting and stops nothing else.

1. **Supplier portal, second part** (W2, W3): may the amendment of ADR-0031 be written for accepting and rejecting orders, revisions, claims, vehicle loading, text messages and PDF?
2. **RFID** (W15): is it wanted, and with which reader and tags?
3. **Shipment tracking** (W14): which carrier or tracking service?
4. **The other ADR texts** (W1, W4 to W13, W16): may they be written as Proposed, in the order of §7?
5. **Stock kept for an order** (W18): which order does it follow, while the app has no buyer order?
6. **Message channels** (W13): which provider sends e-mail, text messages or WhatsApp?

For the client: the sampling percentages, the accept and reject numbers and the scorecard weights. The packs carry examples until then.

## 9. Not checked, and risks

- The tablet variants of the mockups, a real handheld, a printer and a live server were not part of the check.
- The sizes are estimates. A task that grows past about 400 changed lines is split on its issue.
- C4 and C8 change how an inspection starts and finishes. They are off, or unused, until a branch uses them, and still need the closest review of the quality lane.
- D2, D3 and E1 let a person adjust or hold stock with a permission alone, as the server does today. If that is not wanted before approvals exist, those actions stay turned off until W1.
- F8 reads the whole stock of a branch. If it needs raw SQL to be fast enough, it stops and asks.
