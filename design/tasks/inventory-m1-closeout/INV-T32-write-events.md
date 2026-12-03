# INV-T32: Write the events in the posting transaction

| Field | Value |
| --- | --- |
| Module | `core/inventory` only (application, infra, api) |
| Goal | Every posted movement writes exactly one `inventory.stock_moved.v1` event, and a status-changing movement also writes one `inventory.status_changed.v1`, in the same transaction as the ledger (design §7, §8 step 8), so a rolled-back or replayed command writes none |
| Contract | INV-T29 merged (`stockMovedEventSchema`, `statusChangedEventSchema`, `inventoryEventNames`); CO-Q3 |
| Generator | None |
| Copy this | `application/move-stock.ts` `storeMoveLedger` and `application/create-stock.ts` `storeInboundLedger` (where the call goes); `infra/ledger-repository.ts` `insertMovementLines` (one multi-row insert); `core/workforce/infra/repository.ts` `insertEmploymentEvent` (an outbox insert); `application/line-support.ts` `baseQuantityOf` (resolve a base unit code through `ports.unitCodes`) |
| Depends on | INV-T29, INV-T30, INV-T31 and INV-T35 merged; CO-Q6 answered; the owner brings events into M1 (M1-Q4) |
| Size | Medium: about 260 lines. **Stop rule: past 450, stop and tell the planner** |

**Design decisions**
1. **Two writers, one helper.** The posting has two ledger writers: `storeMoveLedger` (status change, placement, sink, production, reversal) and `storeInboundLedger` (receipt, opening balance). Both call one new function, `appendMovementEvents`, in `application/movement-events.ts`, after the lines are inserted. Don't copy the call into any `post-*.ts` file (module `AGENTS.md`).
2. **Payload source:**
   - the movement fields and the prepared lines already in hand: entered quantity, `base.baseQuantity`, key ids, line ids and numbers;
   - item, variant and every dimension of every key (location, status, status reason, owner, segment, lot, serial, handling unit), from **one** batch read: a new `findStockKeys(tx, ids)` in `infra/stock-key-repository.ts`, using `inArray` (R23, no query per line). One function builds a line end from a key row, so no dimension is copied in two places.
3. **Parse before insert.** Each payload is parsed with its contract schema. A parse failure is a bug: let it throw and roll back. **Never loosen the schema to make a posting pass (rule 10).**
4. **`status_changed`** (CO-Q3 default): written when at least one line's from and to keys share a location and differ in status. It is the `stock_moved` payload with only those lines and its own `eventId` (INV-T29 decision 9).
5. **Row fields:**
   - `id` = `eventId` (`uuidv7()`);
   - `created_at` = the posting stamp; `occurredAt` = `stamp.at.toISOString()`;
   - `ordering_key` = `reversalOf ?? movementId`.
6. **Reversal's base unit** is fixed by [INV-T35](INV-T35-ledger-read-and-reversal-fixes.md), which merges first. AC3 below checks it through the event. If INV-T34 merged without the outbox parts, add its decision 4 and AC4/TC6 to the simulation here.
7. **New infra file:** `infra/outbox-repository.ts`, with `insertOutboxEvents(tx, stamp, rows)` (one insert). Tests read rows with the query builder.
8. Command results, audit rows and balances do not change.

**Files:**
- Create `application/movement-events.ts`, `infra/outbox-repository.ts` and `tests/integration/movement-events.integration.spec.ts`.
- Change `application/move-stock.ts`, `application/create-stock.ts`, `application/post-reversal.ts`, `application/reverse-movement.ts`, `infra/stock-key-repository.ts`, `infra/ledger-repository.ts`, `api/movement.controller.ts`, `tests/integration/reversal.integration.spec.ts` (pass `ports`), `README.md` (glossary: stock moved event, status changed event; troubleshooting: "no event for a movement": the command was refused or rolled back) and `AGENTS.md` (only the two ledger writers write `outbox_event`, through `appendMovementEvents`; a new stock key dimension is added to the event's line end in the same change).
- Don't touch `core/contracts`, `infra/schema.ts`, migrations or `ui/`.

**Acceptance criteria and tests** (`INV-T32 TC<n>`, integration)
- **AC1** *Given* any posted movement, *when* it commits, *then* there is exactly one `stock_moved` event for it, parsed by the contract.
  - **TC1** A table-driven test over all 13 posting types, one movement each: `receipt`, `opening_balance`, `put_away`, `transfer`, `issue_production`, `return_production`, `status_change`, `adjustment` (one negative and one positive line), `scrap`, `issue_general`, `ship`, `production` (consume and output) and `reversal`. Each has exactly one `stock_moved` row whose payload parses, whose lines match the ledger lines one to one, and whose `movementId`, `movementType`, `businessDate` and `branchId` match the movement.
  - **TC2** A transfer of `1500 GRM` of an item whose base unit is `KGM`: the line's `quantity` is `1500 GRM` and its `baseQuantity` is `1.5 KGM`. The ends name the right locations, statuses and stock keys, with `ownerKind` `own` and the owner party, segment, lot, serial and handling unit null.
  - **TC2b** A status change on a `vendor_consigned` key (seeded with `availableOwnKey` from `tests/integration/stock-seed.ts`, since no M1 command sets an owner): both ends of the line carry `vendor_consigned` and the owner party's id, in both events.
- **AC2** *Given* a status change, *when* it posts, *then* a `status_changed` event is also written, and other movements write none.
  - **TC3** A status change `available` → `quality_hold` writes one `status_changed`. Its line has `from.status` `available` and `to.status` `quality_hold` on the same location, and its `eventId` differs from the `stock_moved` event's. A transfer, a receipt into hold and a scrap write none.
  - **TC4** Reversing a manual status change (no disposition) writes `stock_moved` and `status_changed`, with the statuses swapped back and `reversalOf` set.
- **AC3** *Given* a reversal, *when* its event is written, *then* the base quantity carries the item's base unit (review fix).
  - **TC5** Reversing the transfer from TC2: the reversal's `baseQuantity` is `1.5 KGM`, not `GRM`. Its `ordering_key` is the original movement's id.
- **AC4** *Given* a refused or replayed command, *when* it runs, *then* no event is written.
  - **TC6** An `insufficient_stock` transfer and a `route_not_allowed` put-away leave the `outbox_event` count unchanged.
  - **TC7** Replaying a receipt with the same `commandId` and body leaves one event; a changed body is `idempotency_conflict` and adds none.
- **AC5** *Given* the event, *when* read, *then* it has no personal data.
  - **TC8** No payload contains the posting user's id, email or name, or the command's note.
- **AC6** *Given* a command naming another branch's stock key, *when* refused, *then* nothing is stored, events included (the branch test).
  - **TC9** Branch test plus replay test, as in every posting task.
- **AC7** Checks.
  - **TC10** (manual) The checks in README §3; every earlier INV-T23 to INV-T28 spec passes.

**Out of scope:** a relay or publisher (CO-Q6); other §7 events; changing the contract; reading events over HTTP; partitioning.
