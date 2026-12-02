# INV-T25: Opening balance

| Field | Value |
| --- | --- |
| Module | `core/inventory` only |
| Goal | A new client's stock is posted once at go-live from the virtual `opening` location, never as an adjustment, so shrinkage reports stay clean (ADR-0006) |
| Contract | INV-T21 merged: `openingBalanceCommandSchema`, `receiveResultSchema` |
| Generator | None. No schema change |
| Copy this | `application/post-receipt.ts` and `application/receive-stock.ts`: an opening balance creates stock keys as a receipt does, from `opening` instead of `supplier` |
| Depends on | INV-T24 |
| Size | Medium: about 250 lines. **Stop rule: past 560, stop and tell the planner.** If the receipt's line preparation can be shared rather than copied (jscpd will tell you), extract it into a shared file and keep the receipt tests unchanged |

**Design decisions**
1. **Lines.** Each line names an item, a quantity in any unit convertible to the base unit, a physical location and a status (`available` or `quality_hold`). The key is interned with those dimensions; reason null, owner the tenant, as the receipt does.
2. **Source.** The `opening` virtual location of the branch, through `ensureVirtualLocation`.
3. **WIP.** A `production` location is allowed, so work in progress can be counted in at cutover (platform plan §9).
4. **Unit cost** (M1-Q1 answered (a)): a line with `unitCost` is refused with `not_supported_yet`, naming `lines.<n>.unitCost`, until M4 stores it.
5. **No re-run guard yet.** Who may post is controlled by the permission (M1-Q2). A cutover date check comes when the date has a home.
6. **Result:** `receiveResultSchema`, with each line's new `toStockKeyId`.

**Files:** create `application/post-opening.ts`, `application/opening-balance.ts` and `tests/integration/opening-balance.integration.spec.ts`. Change `index.ts`, `README.md` (glossary: opening balance, cutover; troubleshooting: "opening stock shows in the adjustment report": it must not) and `AGENTS.md`.

**Acceptance criteria and tests** (`INV-T25 TC<n>`, integration)
- **TC1** Opening 120 m of fabric to a rack and 40 pcs `quality_hold` to quality creates two keys. The ledger rows come from the `opening` location, with movement type `opening_balance`.
- **TC2** A line in a unit that converts (kg to g, or the item's own conversion if INV-T14's rules allow it) stores the base quantity exactly. A unit with no conversion is `unit_not_convertible`.
- **TC3** Opening into a `production` location works. Opening into `receiving` is `route_not_allowed`.
- **TC4** Reading the ledger by movement type `adjustment` finds no opening rows.
- **TC5** A line with `unitCost` is refused with `not_supported_yet`, naming `lines.<n>.unitCost`, and nothing is stored. The same line without it posts.
- **TC6** The branch test and the replay test ([README §3](README.md#3-rules-for-every-task)).
- **TC7** (manual) The checks in README §3.

**Out of scope:** the import toolkit (`platform/migration`), file upload, cost layers, the cutover date, HTTP.
