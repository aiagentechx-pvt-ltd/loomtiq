# INV-T23: Put-away, transfer, issue to production, return from production

| Field | Value |
| --- | --- |
| Module | `core/inventory` only |
| Goal | Stock moves between physical places in one transaction: from receiving to racks, between racks, out to a production floor (WIP), and leftovers back from the floor |
| Contract | INV-T21 merged: `putAwayCommandSchema`, `transferCommandSchema`, `issueToProductionCommandSchema`, `returnFromProductionCommandSchema`, `placeResultSchema` |
| Generator | None. No schema change |
| Copy this | `application/post-status-change.ts` (`prepareChange`, `moveBalances`, `storeLedger`) and `application/change-status.ts` (the command factory) |
| Depends on | INV-T22 |
| Size | Medium: about 420 lines. **Stop rule: past 560, stop and tell the planner** |

**Design decisions**
1. **One shape, four commands.** These four types all take quantity from an existing stock key and add it to the key with the same dimensions at another location. They share one posting function, `postPlacement(session, ports, { type, command })`, in `application/post-placement.ts`. The four command factories are thin and live in `application/place-stock.ts`.
2. **Extract, don't copy.** Code `post-status-change.ts` already has that the placement needs moves into a shared file, `application/move-stock.ts`:
   - reading the from key and its item copy;
   - the base quantity;
   - interning the to key;
   - moving balances in key order;
   - storing the movement and its lines.

   Status change keeps the status-specific parts: `dimensionsWith` changes the status, while placement changes the location. **The existing status-change tests must pass with no change to them.**
3. **The to key.** The to key has the from key's dimensions with `locationId` replaced. A key with the same dimensions is reused (`internStockKey`).
4. **Checks per line,** in order, each naming the line:
   - the from key exists in the branch;
   - the to location exists in the branch and is active;
   - the from and to locations differ;
   - `checkMovementLine`, which covers the route and the status: issue to production refuses held stock;
   - enough unreserved stock (`insufficient_stock`).
5. **Source document.** For issue to production and return from production, it is stored on the movement when given.
6. **Result.** `placeResultSchema`: one entry per line with `fromStockKeyId` and `toStockKeyId`.

**Files:**
- Create `application/move-stock.ts`, `application/post-placement.ts`, `application/place-stock.ts` and `tests/integration/placement.integration.spec.ts`.
- Change `application/post-status-change.ts` (it uses `move-stock.ts`), `index.ts` (export the four factories), `README.md` (glossary: placement, WIP; troubleshooting: "issue refused for held stock") and `AGENTS.md`.
- Don't touch the schema, the API or the UI.

**Acceptance criteria and tests** (`INV-T23 TC<n>`, integration unless marked; stock is set up by posting receipts)
- **TC1** Put-away of 30 of 50 kg from receiving to a storage rack leaves 20 at receiving and 30 at the rack. The ledger has one movement with one line, and the result gives both key ids.
- **TC2** Transfer between two racks keeps status and reason. A second transfer to the same rack reuses its key.
- **TC3** Issue to production moves available fabric to a `production` location. Issuing `quality_hold` stock is refused, naming the line, and nothing is stored.
- **TC4** Return from production moves 2.5 m of end-bits back to storage with exact decimals.
- **TC5** More than the balance is `insufficient_stock` naming `lines.1.quantity` on a two-line command, and **neither** line is stored.
- **TC6** A route outside the type (put-away from storage to receiving; issue from storage to storage) is `route_not_allowed`.
- **TC7** The branch test and the replay test ([README §3](README.md#3-rules-for-every-task)).
- **TC8** The existing status-change integration and unit tests pass with no change to them.
- **TC9** (manual) The checks in README §3.

**Out of scope:** HTTP (INV-T28). Transfers between branches. Moving a whole handling unit. Lots. Reservations.
