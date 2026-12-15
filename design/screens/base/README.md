# Base structure screens

Setup and administration mockups kept as base structure for the MES: users and roles, two-step sign-in, kiosk sign-in, organisation and branches, places, units, godowns, item master, quality masters, approvals, workflow definitions, document numbering, date rules, the goods receipt form, menu configuration, the form studio and plan and usage. `users/` holds the newer users, employees, roles and approvals set.

They are not the screen reference. The reference is the parent folder, `design/screens`. Where the two differ, the parent folder and the ready task win.

Out of scope and left out: finance (account groups, ledgers, cost centres, tax rates, item and item-type posting) and the payment-voucher menu screens. Some pages still mention a cost centre, a ledger or a payment voucher as sample data, or link to those pages. Ignore those parts.

The company, people and documents in them are invented.

## Viewing

Serve the parent folder and open a page under `base/`. The pages use the runtime in `../_runtime`:

```bash
cd design/screens
python3 -m http.server 8800
```

Then open `http://localhost:8800/base/UsersList.dc.html`.

Shared parts: `AppHeader`, `ModuleRail`, `ScreenNav`, `AdminNavProposed`, `StudioNav` and `GrnForm` are imported by the pages and are not screens on their own.
