# Warehouse go-live: Phase 1 plan

Owner's scope, 16 Dec 2026. A warehouse client goes live on the inward flow, from purchase order to rack-located, issue-ready stock (the customer's process pack, steps P01 to P17 and gates G1 to G5).

**Status: accepted by the owner, 16 Dec 2026, with the answers in §6.** Each lane becomes ready tasks in the order of §4.

## 1. Scope

| Topic                      | Phase 1                                                                                                                                      | Later                                                                                                                      |
| -------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------- |
| Materials                  | Fabric rolls and yarn cones                                                                                                                  | Trims, packaging, chemicals (expiry, FEFO), spares. Each is pack data: a handling-unit type and its attributes, never code |
| Link to the customer's ERP | File exchange: the integration first slice (#484–#507), CSV or JSON files in a folder. Purchase orders come in by the existing upload screen | API and SFTP adapters; picking up purchase-order files from a folder                                                       |
| Quality                    | Fabric 4-point inspection: points per roll, points per 100 sq yd, grade, lot decision                                                        | Lab tests, shade grading, extra sampling, AQL for trims, COA for chemicals                                                 |
| Devices                    | Android handhelds (field app, ADR-0005), Zebra label printers                                                                                | iOS, RFID                                                                                                                  |

## 2. Where the flow stands (16 Dec 2026)

Built on the web: purchase-order upload, supplier portal packing list (ASN), gate pass and gate-in, receiving with the unloading timer, photos, package weights and discrepancies, tolerance approval, goods receipt into quality hold, inspection request and worklist, release or reject, a plain put-away screen, the stock explorer and allocation.

The gaps that stop a go-live:

1. Inventory refuses lots and handling units (`core/inventory/application/post-receipt.ts`), so a roll, a cone carton or a pallet has no identity in stock.
2. Inspection is a release or reject click. No 4-point capture.
3. No field app: no offline scanning, no scan-confirmed put-away.
4. Labels print from the browser, not on a Zebra printer.
5. No rack zones by stock status, no scan confirm at the rack (G3, G5), nothing blocks an unlabelled package (G2).
6. No file exchange with the ERP yet (GBR's queue).

## 3. Lanes

### A. Inventory tracking (ADR-0028, accepted 7 Dec)

Merged: HOST-4, INV-M2-T05, T05b, PACK-T01, PACK-T02. The apparel pack already has the `roll`, `cone`, `carton` and `pallet` handling-unit types.

1. **Contracts, CTO office approves:** INV-M2-T02 (lots and attribute values), T02b, T03 (pack, unpack, move, nest handling units), T04 (handling-unit view, scan).
2. **Pack data:** yarn attributes for cones (count, dye lot, weight per cone, cones per carton) in `packs/industry/apparel/inventory/attribute-definitions.json`.
3. **Schema chain, strictly one at a time:** T07 → T08 → T09 → T10 → T10b (#589: a handling unit belongs to one branch; stock keys indexed by unit) → T11 → T11b → T12 → T13 → T14, then T18 (tracked reads) and T20 (barcode resolver). T06 (GS1 parser) beside it. T11c (#590) keeps a unit in one place on adjustments, count postings and reversals.
   - **Go-live dependency (17 Dec 2026):** from T11 on, issue to production, put-away, transfer and return refuse stock that sits in a handling unit (ADR-0028 D5). Fabric rolls are units, so fabric cannot be issued to production until **T13 (unpack) or T14 (move units)** is merged. Both are Phase 1, not later. Until then allocation skips unit stock (#591), so nothing is reserved that cannot be issued.
   - **A unit belongs to one branch** (decided 17 Dec 2026, from the T11 review): set when the unit is made, never changed until T14 moves it. A receipt naming a unit of another branch is refused (`handling_unit_not_here`).
4. **Next, not Phase 1:** genealogy, serials, trace (T15–T17, T19).

**Coordination:** INT-T05 (GBR) changes the same inventory migration journal. One order for both machines (§6 question 4).

### B. 4-point inspection

The tasks are FPI-01 to FPI-27 (#937, decided in the [ADR-0026 amendment](decisions/0026-quality-and-inspection.md#amendment-21-dec-2026-4-point-inspection-in-phase-1)): the contracts FPI-03 (setup and start, replaces QA-T00b), FPI-04 (result capture, replaces QA-T00c) and FPI-05 (decision per unit, replaces QA-T00d), then the decision screens FPI-20 and FPI-21 and the 4-point capture screens FPI-22 to FPI-24 (mockup `INS-FourPoint`, tablet `TAB-FourPoint`). The scoring method shipped is `four_point` only. It needs a roll's identity and its length and width, so it follows lane A's T11 and T12.

The capture screen is the web app on a tablet in Phase 1, so it does not wait for the field app.

### C. Field app (ADR-0005, ADR-0023; plan in `design/tasks/floor/README.md`)

1. F01 (translation catalogue and tokens to universal packages; runs between kit tasks, it touches the same files), F02, F03, F03b (absorbs kit issue #557), F04, F05, F10 (offline command queue).
2. Floor flows: receive with label and weigh, put-away with pallet-and-location scan (G3), move a pallet, re-palletise to the general rack (G5). These are F11 to F14, reshaped to the process pack.
3. Badge and PIN sign-in (F06–F09) is optional for go-live: employee code and password already work.
4. **Owner action before F03:** Android SDK Platform 37, Build-Tools 37.0.0, NDK 27.1.12297006, `JAVA_HOME` set to JDK 17 (F-D8).
5. Mockup corrections in #563 land before the camera and gate-pass screens are built.

### D. Zebra printing (design doc first)

Labels: roll face label and core-end label, cone carton label, pallet label, with a reprint that is audited (label missing exception). Options for the doc:

- The server sends ZPL to a network printer on port 9100.
- Zebra Browser Print on the desk computer.
- Bluetooth from the handheld (a native module outside Expo's set: a new dependency).

The answer to §6 question 2 picks one. Templates are per handling-unit type and printer, kept as data.

### E. Rack minimum (design doc first)

Zones by stock status (quarantine and general), a capacity limit per location, the suggested zone on put-away, and scan confirm of pallet and location (G3, G5). Slot ranking (lot or shade adjacency, FIFO, ABC, travel distance) and the forklift task queue with priority and SLA are Next unless the owner moves them.

### F. File exchange (GBR, #484–#507)

The outward slice: goods receipt, issue, transfer, adjustment and status change sent as files, with the error queue and the daily stock reconciliation. INT-T00 (design doc) waits for the owner's approval; everything after it waits on that.

**How it starts at go-live.** Stock posted before #490 is deployed has no events, and nothing adds them later. A flow also sends only what is posted after it is switched on. So the exchange starts from a stock reconciliation (#499), not from history: compare the ERP's stock file with the stock in loomtiq and settle the differences first.

### G. Gates and KPIs

G1 hold-in-yard state, G2 block on an unlabelled package, G4 inspection cleared before release. KPI tiles for dock-to-stock time and quality-hold ageing on the warehouse home, from reads lanes A and B add.

## 4. Order on this machine

One heavy job at a time. After the owner's yes:

1. Lane A contracts (owner approval), lane D and E design docs, cone pack data.
2. Lane A schema chain, with F01 to F05 between its tasks.
3. Lane B after T12; F10 and the floor flows after T14.
4. Lane D printing, lane E rack minimum, then the gates in lane G.

The remaining kit and parity work (#544, #547, #548, #551–#556, #559–#562) runs beside lanes A to E, interleaved one heavy job at a time (§6, answer 4).

## 5. Not checked

Effort in days is not estimated here. The Zebra printer models are not known yet.

## 6. Owner's answers (16 Dec 2026)

1. **Cones:** a weight check on day one: carton or cone weight against the declared weight, with the package-weight check that already exists. No inspection screen for cones.
2. **Zebra printers:** models not known yet. Lane D designs for network desk printers first (the server sends ZPL to port 9100). Bluetooth printers paired with the handheld are the next step.
3. **Handhelds:** Zebra TC26 and TC21 Android handhelds with the built-in scanner, and the Zebra DS2208 desk scanner, as in the reference application the owner gave. Phase 1 configures DataWedge for keystroke output, so a scan arrives as typed text and Enter in the field app's scan field: no native module. The camera (`expo-camera`) stays as the fallback for phones. DataWedge intent output (a native module) is a later option if keystroke output is not enough.
4. **Order:** both. The client lanes and the remaining kit and screen-parity work run side by side, because the client also needs screens that match the mockups. Kit tasks interleave with the client lanes, one heavy job at a time. On the shared inventory migration journal, lane A's schema chain goes before GBR's INT-T05 unless the owner changes it.
