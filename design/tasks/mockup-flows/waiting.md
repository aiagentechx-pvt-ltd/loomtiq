# What waits

These parts are not ready to build. Each says what it waits for. The plan is [here](../../mockup-flows-plan.md).

The texts for W4, W19 and W20 are proposed in PR 1733. RBP writes their tasks after the owner's answer, and none is opened from this plan. For them and for the open decisions (W21, W22, W23), this page lists only what the text must answer. The other parts have an outline of tests, which the ready tasks refine once the decision is made.

## W1: Approvals: one inbox and one rule set for documents that need a second person

- **Tag:** Phase 1. **Covers:** INV-Movements, GP-Hub, MOB-GatePass, INS-Decision, GRN-Confirm, INV-Overview; P05a, P13, INV-Stock "Adjust".
- **Waits for:** A new ADR for the `core/approvals` module. ADR-0011 §6 and ADR-0025 decided that it comes, and that its design is written first.
- **Goal:** A document that needs approval waits in an inbox, and is posted only after the right people said yes.
- **Scope:** Rules by document type, amount and branch; levels; web inbox and handheld inbox; then the first users: adjustments and disposals above a limit, gate passes, a concession on a failed lot, an accepted deviation at receipt. Adjusting and scrapping stock by hand wait here too: ADR-0011 §6 posts such a movement only after approval. An adjustment sends the counted quantity and the quantity the person saw, and the server works out the difference, so that an old screen cannot adjust twice. The reasons to adjust and to scrap come from the pack, like the hold reasons of ST2.
- **Core or template:** Core capability; reasons, words and limits in the packs.

Acceptance tests, in outline:

1. An adjustment above its limit is not in the ledger until it is approved, and is there exactly once after.
2. The person who raised a document can never approve it.
3. A two-level rule needs both, in order.
4. A refusal keeps its reason, and nothing is posted.
5. With no rule set, every document behaves as today.
6. An adjustment is refused when the stock is no longer the quantity that the person saw.

## W2: Supplier portal, second part: accept an order, answer a claim, type a packing list

- **Tag:** Phase 1 (packing list) and mockup. **Covers:** SUP-Home, SUP-PackingList, SUP-GatePass; P02.
- **Waits for:** **The owner's yes** to an amendment of ADR-0031. Its D6 leaves accepting, revisions, claims, text messages and PDF out of the first version on purpose.
- **Goal:** A supplier answers its orders and sends a packing list without a file.
- **Scope:** Accept or reject an order with a reason, see revisions, answer a claim, choose orders and type or copy packages, print package labels, PDF and text message of a gate pass, see the state of its passes and deliveries.
- **Core or template:** Core capability; reasons, words and limits in the packs.

Acceptance tests, in outline:

1. A supplier accepts an order of its own, and the buyer sees who and when.
2. A rejected order keeps its reason and is not received against.
3. A typed packing list passes the same checks as an uploaded one.
4. A supplier can never see another supplier's rows (party-scope suite).
5. A changed order asks to be accepted again.

## W3: Vehicle loading at the supplier

- **Tag:** Mockup. **Covers:** SUP-Loading, MOB-Loading; P02, P03.
- **Waits for:** **The owner's yes** to the same amendment of ADR-0031 (D6 names vehicle loading). Scanning without a connection also waits for W6. RBP reads it before it is merged if loading moves stock.
- **Goal:** A supplier scans packages onto a vehicle, and the packing list shows what was really loaded.
- **Scope:** Loading session on the web and on a phone, scan against the packing list, vehicle capacity as a warning, seal, several vehicles for one packing list.
- **Core or template:** Core capability; reasons, words and limits in the packs.

Acceptance tests, in outline:

1. A package that is not on the list is refused.
2. A package is on one vehicle only.
3. Closing the load names the packages left behind.
4. The gate and the receiver see the loaded packages of each vehicle.

## W4: A vehicle held or turned away at the gate, dock doors and slots

- **Tag:** Phase 1. **Covers:** GRN-Gate "Reject vehicle" and "Dock", GRN-Inbound "Dock schedule", GRN-Receiving, MOB-GatePass "Hold" and "Reject"; P03, P04, gate G1.
- **Waits for:** The owner's answer to the amendment of ADR-0025 proposed in PR 1733. Today it says "Reject vehicle and dock assignment stay later work", and a gate visit changes once, at gate-out.
- **Gives, once decided:** the vehicles that wait, on the gate page and on the handheld; the dock schedule of the inbound board.

What it must answer:

1. Is a vehicle that may not enter a gate visit, or a record of its own that never becomes one?
2. Who may hold, let in and turn away, and is a reason always needed?
3. What happens to the expected receipt of a vehicle that is turned away?
4. Is a dock door master data of the branch, and is it chosen at the gate, before, or both?
5. Can one door have two deliveries at the same time, and who may change a booked slot?

## W5: Move tasks for forklift drivers, with priority

- **Tag:** Phase 1. **Covers:** GRN-Putaway, INV-Overview, INS-Worklist, MOB-Home, MOB-Putaway; P10, P16.
- **Waits for:** A new ADR for tasks: who owns them, how they are given out and closed. The go-live plan puts them after Phase 1.
- **Goal:** Work that must be moved is a task with a priority and a person, on the handheld.
- **Scope:** Tasks from put-away, inspection requests, picks and re-stacking; assign or take the next; done when the stock movement is posted.
- **Core or template:** Core capability; reasons, words and limits in the packs.

Acceptance tests, in outline:

1. Confirming the movement closes its task, in one transaction.
2. Two drivers never get the same task.
3. The most urgent task is offered first.
4. Stock moved without its task closes it too.

## W6: Handheld scanning without a connection

- **Tag:** Phase 1. **Covers:** MOB-Home, MOB-Receive, MOB-Putaway, MOB-Camera; physical issue "no network in the racks".
- **Waits for:** Amendments of ADR-0005, ADR-0008 and ADR-0023. ADR-0034 says that the offline work needs its own approval.
- **Goal:** A worker goes on scanning when the network is gone, and everything is sent once it is back.
- **Scope:** A queue on the device, the order of sending, what a person sees when a queued scan is refused, how long a signed-in session may work alone, wiping the queue when a device is lost.
- **Core or template:** Core capability; reasons, words and limits in the packs.

Acceptance tests, in outline:

1. Fifty scans made without a connection arrive once each and in order.
2. A refused scan is shown to the worker with its reason and blocks only what depends on it.
3. Another person signing in never sends the first person's queue as their own.
4. The queue survives a restart of the app.

## W7: Receipt without a purchase order, and a packing list as a must before the gate

- **Tag:** Phase 1. **Covers:** GRN-Gate, GRN-Receiving; P02, P04.
- **Waits for:** An amendment of ADR-0025. Its answer Q2 is "no receipt without a purchase order in v1; it becomes a setting later".
- **Goal:** A branch can allow a receipt without an order, with approval, or can refuse a vehicle without a packing list.
- **Scope:** Two settings per branch, a receipt without an order lines, its approval, and linking it to an order later.
- **Core or template:** Core capability; reasons, words and limits in the packs.

Acceptance tests, in outline:

1. Both settings are off by default, and nothing changes.
2. Without approval the goods are not in stock.
3. Linking to an order later updates what is received on it.
4. With the second setting on, gate-in without a packing list is refused.

## W8: Supplier claims and return to the supplier

- **Tag:** Phase 1. **Covers:** GRN-Confirm, INS-Decision, INV-Movements "Disposal", GRN-MIS, SUP-Home; P05a, P15.
- **Waits for:** A new ADR: a claim is only a word on a discrepancy today, and rejected goods at the dock make no ledger entry (ADR-0025 Q1).
- **Goal:** What the supplier owes is one claim with its evidence, and rejected goods leave on a return document.
- **Scope:** Claim from receipt differences and failed lots, its answer and settlement, a claim message for the connected system, a return dispatch with its gate pass. No accounting document and no finance screen: a debit note belongs to the connected system.
- **Core or template:** Core capability; reasons, words and limits in the packs.

Acceptance tests, in outline:

1. A short delivery and a failed lot can be on one claim with their photos.
2. Returned stock leaves the ledger once, at gate-out.
3. The claim message carries quantities, reasons and the order, and no accounting entry.
4. A closed claim never changes.

## W9: Returnable goods and gate passes without a dispatch

- **Tag:** Mockup. **Covers:** GP-Hub.
- **Waits for:** A new ADR for goods at an outside place. ADR-0030 covers only a dispatch to a customer, and approvals (W1) come first.
- **Goal:** Goods sent to a subcontractor or for repair are tracked until they are back.
- **Scope:** Outbound pass for returnable goods, the date they are due, partial returns, passes between units.
- **Core or template:** Core capability; reasons, words and limits in the packs.

Acceptance tests, in outline:

1. Goods that are out show at the outside place, not in the warehouse.
2. A partial return leaves the rest open.
3. What is overdue is listed with its age.

## W10: Rack and pallet rules, second part: weight, hard limits, ranking and what may share a pallet

- **Tag:** Phase 1. **Covers:** GRN-Putaway, MOB-Putaway, INV-Overview; P09, P10, P16.
- **Waits for:** An amendment of ADR-0034: a hard limit needs a decision on lock order, and weight and ranking are named as later. Segregation of hazardous or controlled goods needs store classes, which come with ADR-0036 of the paints epic (#1385).
- **Goal:** The suggested bin respects weight and size, prefers the bins of the same lot, and a pallet never mixes what must stay apart.
- **Scope:** Weight capacity, ranking by same lot, age and distance, an override with a reason, blocking a place, pallet grouping rules in the pack, container types with a capacity.
- **Core or template:** Core capability; reasons, words and limits in the packs.

Acceptance tests, in outline:

1. A pallet too heavy for a bin is not suggested there.
2. With a free bin beside the same lot, that bin comes first.
3. Two people cannot overfill a bin with a hard limit.
4. A blocked place takes no stock and says why.
5. A pallet that would mix two lots is refused when the pack says so.

## W11: Several tests on one lot: laboratory, shade, shrinkage

- **Tag:** Phase 1. **Covers:** INS-FourPoint (Shade, GSM, Shrinkage, Relaxation), INS-Decision, TAB-FourPoint, INS-Worklist "Yarn"; P12, P13, P14, gate G4.
- **Waits for:** An amendment of ADR-0026: today one request has one standard and one result. It follows the amendment for sampling (W19).
- **Goal:** A lot is released only when every test it needs is done and passed.
- **Scope:** A list of tests per standard, a result for each, laboratory results typed or attached, shade groups per unit, override with approval, test certificates. The capture screen for characteristic limits is built (#1418) and takes one standard at a time.
- **Core or template:** Core: tests, results and groups. Packs: which tests, limits and group names.

Acceptance tests, in outline:

1. A lot with one open test cannot be released whole.
2. A failed laboratory test fails the lot with its reason.
3. Each unit has its shade group, and a pallet can be built by group.
4. A tenant that uses one test sees no change.

## W12: Standards a quality lead can edit and publish

- **Tag:** Phase 1 (rules a client can set). **Covers:** INS-Standards.
- **Waits for:** An amendment of ADR-0026. Its D1 keeps standards in the pack, and D7 of the 21 Dec amendment says "no tenant standards in Phase 1".
- **Goal:** A quality lead writes a new version of a standard for a customer, a supplier or an item class, with the date it starts.
- **Scope:** Drafts, publishing, versions, which rule wins, and starting from the pack's standard.
- **Core or template:** Core capability; reasons, words and limits in the packs.

Acceptance tests, in outline:

1. A published version never changes.
2. The most specific rule wins: supplier, then customer and material, then customer, then default.
3. An inspection keeps the version it started with.
4. A tenant that sets nothing uses the pack's standard.

## W13: Alerts and escalation when something waits too long

- **Tag:** Phase 1. **Covers:** GRN-MIS "Email weekly", INV-MIS "Monthly email", SUP-GatePass "SMS", INV-Allocation "Ask the holder"; P03.
- **Waits for:** A new ADR for alerts. Sending by e-mail, text message or WhatsApp also needs a provider account from the owner.
- **Goal:** A vehicle, a lot or a task that waits beyond its limit is told to the right person, and then to the next one.
- **Scope:** Limits per kind and branch, the alert list in the app, steps of escalation, channels, a weekly report by e-mail.
- **Core or template:** Core capability; reasons, words and limits in the packs.

Acceptance tests, in outline:

1. A lot on hold beyond its limit makes one alert, not one each minute.
2. Unanswered after its time, it goes to the next person.
3. Closed when the cause is gone.
4. Nobody gets a message about a branch they may not see.

## W14: Vehicle tracking between the supplier and the gate

- **Tag:** Mockup. **Covers:** CON-Tracking, GRN-Inbound "In transit".
- **Waits for:** **The owner's yes**: it needs an outside carrier or tracking service, which the owner chooses.
- **Goal:** A delivery on its way shows where it is and when it will arrive.
- **Scope:** A connector for positions, the expected time, late warnings, the "In transit" tab of the board.
- **Core or template:** Core: a neutral connector. The provider is configuration.

Acceptance tests, in outline:

1. A position from the provider shows on its delivery only.
2. An old position says how old it is.
3. Without a provider the page says so.

## W15: RFID: counting packages at the gate and in the racks

- **Tag:** Next. **Covers:** MOB-RFID, GP-Hub, MOB-GatePass, SUP-Loading.
- **Waits for:** **The owner's yes**: a new dependency and a device. The reader and the tags are not chosen.
- **Goal:** A pallet or a rack is counted without scanning each package.
- **Scope:** Writing tags, reading at the gate, a sweep on the handheld with what is missing and what is extra.
- **Core or template:** Core capability; reasons, words and limits in the packs.

Acceptance tests, in outline:

1. A sweep of a rack lists found, missing and unexpected units.
2. A tag read twice counts once.
3. A unit without a tag can still be scanned.

## W16: Printing from the handheld, and no put-away without a label

- **Tag:** Phase 1. **Covers:** MOB-Lookup "Print label"; P06, gate G2.
- **Waits for:** An amendment of ADR-0033, which leaves both out, and a real printer (see #919 and #922).
- **Goal:** A lost label is printed again where the package stands, and an unlabelled package does not go into a rack.
- **Scope:** Choosing a printer on the handheld, reprint with its reason, a setting that refuses put-away of a unit whose label was never printed.
- **Core or template:** Core capability; reasons, words and limits in the packs.

Acceptance tests, in outline:

1. A reprint is audited with its reason, as on the web.
2. With the setting on, a unit without a printed label is refused at put-away.
3. The setting is off by default.

## W17: Weighbridge, number plate and signed pass checks at the gate

- **Tag:** Mockup. **Covers:** GRN-Gate, GP-Hub, MOB-GatePass; P04.
- **Waits for:** Devices and an outside gate system. The signed pass also needs the amendment of ADR-0031.
- **Goal:** The gate reads weight and plate by itself and compares them with the pass.
- **Scope:** Weighbridge reading, plate reading, a pass that proves who made it, the link to a gate system.
- **Core or template:** Core capability; reasons, words and limits in the packs.

Acceptance tests, in outline:

1. A weight outside the limit is shown before the vehicle enters.
2. A plate that differs from the pass needs a person.
3. A changed pass is not accepted.
4. Without the devices the guard types, as today.

## W18: Stock kept for an order, and moving it from one order to another

- **Tag:** Mockup. **Covers:** INV-Movements "Buyer-PO transfer", INV-Stock "Group: buyer PO", INV-Allocation.
- **Waits for:** A decision on what the order is: ADR-0011 §2 accepted the idea, but there is no customer order in the app yet. It also adds to the stock key, which RBP reads.
- **Goal:** Stock bought for one order cannot be used for another unless someone moves it with a reason.
- **Scope:** The order on the stock key, transfer between orders, grouping and filtering stock by order.
- **Core or template:** Core capability; reasons, words and limits in the packs.

Acceptance tests, in outline:

1. Stock of one order is never offered to another.
2. A transfer between orders keeps the total and the history.
3. Stock without an order works as today.

## W19: Sampling, further inspection and photos on a defect

- **Tag:** Phase 1. **Covers:** INS-FourPoint, TAB-FourPoint, INS-Decision "Hold and inspect more", INS-Standards sampling, INS-Worklist "Trims AQL", MOB-Receive "sampling"; P07, P11, P11a.
- **Waits for:** The owner's answer to the amendment of ADR-0026 proposed in PR 1733. The amendment of 21 Dec says "No sampling" for Phase 1 (D7), calls system-picked samples a later task that changes how a request is created (D2), and lets an inspection change state once (D3).
- **Gives, once decided:** the sampling parts of the standards page (QA9), the sample in the unit picker and on the decision page, "Hold and inspect more", the photo of a defect; the defects along the roll (a drawing in the kit first, then the 4-point page), which Q13 of 21 Dec leaves out and S8 of the proposed text brings in.

What it must answer:

1. Where does a sampling plan live: the pack only, or also a setting of the branch?
2. When are the units chosen, and is the choice stored with the request?
3. Is a package that receiving flagged always in the sample? This is one customer's rule, so it is a setting and off by default.
4. May an inspector take a chosen unit out, and with what reason?
5. Are more units a second inspection of the same request, a new request, or a second round? An inspection that is finished does not open again today.
6. Which result counts for the lot when there are two?
7. Can accept and reject numbers follow the lot size (the method itself is QA1)?
8. Does a photo belong to a defect or to a unit, who may see it, and how long is it kept?

## W20: A delivery received in parts, and the inbound figures that measure it

- **Tag:** Phase 1, and Next for the supplier figures. **Covers:** GRN-Confirm "Partial GRN", GRN-MIS; P05a.
- **Waits for:** The owner's answer to the amendment of ADR-0025 on receipts in parts, proposed in PR 1733. ADR-0025 assumes one goods receipt for an expected receipt, and `newestReceipt` in `core/purchasing/domain/inbound-stage.ts` treats any confirmed receipt as final. The button "Approve and confirm" is W1.
- **Gives, once decided:** "Partial GRN" on the review page; the GRN-MIS page with its contract, three separate reads (time per stage; packages per day and discrepancies by reason; figures per supplier), the screen and its web page.

What it must answer:

1. Can an expected receipt have more than one confirmed goods receipt, or does the rest become a new expected receipt?
2. Which stage does the delivery have between the two?
3. Are the missing packages still expected, and until when? Who closes them?
4. Against what is a tolerance judged: each part or the whole?
5. For the figures: which receipt counts for "on time", "in full" and the time per stage?

## W21: Request material to the inspection place

- **Tag:** Mockup. **Covers:** INS-Worklist "Request material to inspection zone".
- **Waits for:** The open point of #888 (its task T9): a reading of ADR-0028 by the CTO office. `move-to-inspection.ts` works for loose stock and refuses a request made of handling units, and nearly every request is made of units.
- **Gives, once decided:** the button on the worklist, turned off until then.

What it must answer:

1. May quality move whole handling units to an inspection place, or does it ask the store to do it (W5)?
2. Does the button move the stock, or only ask for it?

## W22: Prices on the supplier portal

- **Tag:** Mockup. **Covers:** SUP-Home.
- **Waits for:** **The owner's yes.** ADR-0031 D6 names the open orders, the upload and the gate pass, and no prices. The order page of GP8 to GP11 is built without them.
- **Gives, once decided:** a price column on the supplier's order page.

What must be answered:

1. May a supplier see the price of its own order lines?

## W23: "Report issue" on the handheld lookup

- **Tag:** Mockup. **Covers:** MOB-Lookup "Report issue".
- **Waits for:** A decision on what a report creates. Nothing in the app takes one today: a package flag (RC9) exists only while unloading, and a hold (FA2) changes stock.
- **Gives, once decided:** the button on the lookup, turned off until then.

What must be answered:

1. Is it an inspection request for the unit, a note for the storekeeper, or a help desk ticket? Suggested: an inspection request, so that it lands in a list that someone works through.
