# Screen mockups: warehouse, inspection, inventory and connectors

Clickable mockups of the apparel edition's supply-chain screens, from the supplier's loading bay to the stock ledger and the ERP sync. They show the intended flow and layout. They are not the build specification: a screen is built from its ready task and from `platform/ui/DESIGN.md`, and where they differ, the task wins.

The company, people, suppliers, vehicles and documents in them are invented.

**Corrected on 23 December 2026** to the kit rules decided in #558 (#563): one typeface and teal actions in Status-System, soft fills with a word on status blocks, a tonal button in place of the green one, a visible label on the scan boxes of INS-FourPoint, GRN-Receiving, INV-Overview and SUP-Loading, a badge scan line that moves with `transform`, and group and detail rows drawn the way the Community grid shows them.

## Viewing

Start a local web server in this folder, then open a page through it:

```bash
cd design/screens
python3 -m http.server 8800
```

Then open `http://localhost:8800/Main.dc.html`. Opening a file straight from disk may not work, because some browsers block its scripts.

Each page has a desktop version (`<name>.dc.html`) and most have tablet versions: `.tl.dc.html` (landscape) and `.tp.dc.html` (portrait). `SUP-Loading.ph.dc.html` is a phone version.

## Base structure

`base/` holds setup and administration mockups (users, roles, sign-in, organisation, masters, approvals, menu configuration, form studio, plan and usage) kept as base structure. They are not the reference: see `base/README.md`.

## Screens

**Overview and system**

- `Main` — flow map and personas
- `MIS-Executive` — MIS-00 executive supply-chain dashboard
- `Status-System` — the unified status and UI system

**Sign-in and access**

- `AUTH-SignIn` — AUTH-01 sign in
- `AUTH-Verify` — AUTH-02 two-step check
- `AUTH-Workspace` — AUTH-03 choose plant
- `AUTH-Floor` — AUTH-04 floor device sign-in (badge)
- `ACC-SupplierInvite` — ACC-01 invite a supplier user (buyer)

**Supplier portal and gate passes**

- `SUP-Home` — SUP-01 supplier home and raw-material PO approval
- `SUP-PackingList` — SUP-02 packing list by PO line and item
- `SUP-Loading` — SUP-03 vehicle loading (roll or lot, drag or scan)
- `SUP-GatePass` — SUP-04 dispatch gate pass
- `GP-Hub` — GP-01 factory gate pass register

**Warehouse: goods receipt**

- `GRN-Inbound` — GRN-01 inbound control tower
- `GRN-Gate` — GRN-02 gate entry (gate pass QR)
- `GRN-Receiving` — GRN-03 receiving workspace
- `GRN-Confirm` — GRN-04 discrepancies and GRN confirm
- `GRN-Putaway` — GRN-05 putaway with suggestions
- `GRN-MIS` — inbound and supplier delivery MIS

**Warehouse: inspection**

- `INS-Worklist` — INS-01 inspector worklist
- `INS-FourPoint` — INS-02 four-point capture
- `INS-Decision` — INS-03 lot result and disposition
- `INS-Standards` — INS-04 standards and sampling plans
- `INS-PointLimits` — INS-05 point limits of the tenant (desktop only)
- `INS-MIS` — supplier quality scorecard

**Inventory**

- `INV-Overview` — INV-01 storekeeper home
- `INV-Stock` — INV-02 stock explorer and item view
- `INV-Movements` — INV-03 movement hub
- `INV-Allocation` — INV-04 allocation board
- `INV-MIS` — stock health, aging and utilisation

**Connectors (ERP and tracking)**

- `CON-Hub` — CON-01 connector hub and health
- `CON-Setup` — CON-02 connection setup
- `CON-Mapping` — CON-03 field and master mapping
- `CON-Runs` — CON-04 sync runs and error queue
- `CON-Reconcile` — CON-05 reconciliation
- `CON-Tracking` — CON-06 inbound shipment tracking

**Field app (phone and tablet)**

- `MOB-Home` — M-00 home
- `MOB-Receive` — M-01 scan package into container
- `MOB-Putaway` — M-02 guided putaway
- `MOB-Lookup` — M-03 stock lookup
- `MOB-GatePassList` — M-04 gate pass inbox
- `MOB-GatePass` — M-05 gate pass approval
- `MOB-Camera` — M-06 camera batch scan
- `MOB-RFID` — M-07 RFID sweep
- `MOB-Loading` — M-09 supplier loading
- `TAB-FourPoint` — T-01 tablet four-point inspection

## Other files

- `canvas.json` — where each page sits on the design canvas, with its notes.
- `_runtime/` — the scripts that render the pages in a browser (React and its DOM renderer, under the MIT licence, and the page runtime). They are not part of the design and are not used by the product.
