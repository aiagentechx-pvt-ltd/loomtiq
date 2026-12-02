# INV-T27: Reversal of a posted movement

| Field | Value |
| --- | --- |
| Module | `core/inventory` only |
| Goal | A wrong movement is corrected by a reversal that points to it and nets it to zero, never by an edit (rule 7, inventory design §6.3 "Corrections", invariant I5) |
| Contract | INV-T21 merged: `reverseCommandSchema`, `inventoryCommandErrors.reversalNotAllowed` |
| Generator | **Yes:** a migration for a unique index. Change `infra/schema.ts`, then run the module's Drizzle generate target (check its name in `core/inventory/project.json`). Never hand-write the SQL or edit a merged migration |
| Copy this | `application/move-stock.ts` (INV-T23) for moving balances in key order; `infra/ledger-repository.ts` for reading lines |
| Depends on | INV-T26 |
| Size | Medium: about 260 lines. **Stop rule: past 560, stop and tell the planner** |

**Design decisions**
1. **Once only.** Add a unique index on `(tenant_id, branch_id, reversal_of)` where `reversal_of` is not null. A second reversal of the same movement fails on the index, which the command turns into `reversal_not_allowed`, naming `movementId`.
2. **What may be reversed in M1.** The command refuses with `reversal_not_allowed`, naming `movementId`, when the original:
   - is itself a reversal;
   - has a type with `reversible: false`;
   - **has a source document or a disposition.** A receipt from a goods receipt, a quality-released status change, a shipment, an issue against a job and a production report are corrected in the module that owns the document. Reversing them here would leave purchasing, quality or the floor out of step.

   In M1, that leaves manual put-aways, transfers, adjustments, scraps, general issues and opening balances.
3. **The mirror.** One movement of type `reversal`, with `reversal_of` set and the reason stored. Each original line becomes a line from its `to` key to its `from` key, with the same quantity and base quantity. Lines are checked against the **original** type with the ends swapped, not against `reversal`'s own routes.
4. **Balances.** Decreases use `decreaseBalanceUnreserved`. A reversal can't take back stock that has since moved on: that is `insufficient_stock`, naming the original line number. Virtual ends are not checked, as in INV-T24.
5. **Business date** is the command's date, not the original's (rule 4: a correction happens when it's made).
6. **Result:** `movementResultSchema`.

**Files:**
- Change `infra/schema.ts` and add the **generated** migration.
- Create `application/post-reversal.ts`, `application/reverse-movement.ts` and `tests/integration/reversal.integration.spec.ts`.
- Change `infra/ledger-repository.ts` (a read of one movement and its lines, in one query), `index.ts`, `README.md` (glossary: reversal; troubleshooting: "reversal refused": a source document, already reversed, or the stock has moved on) and `AGENTS.md`.

**Acceptance criteria and tests** (`INV-T27 TC<n>`, integration)
- **TC1** Reversing a two-line transfer restores both balances exactly. The reversal's lines mirror the original's, and the sum per key over both movements is zero (I5).
- **TC2** Reversing a scrap brings the stock back to the place it left, with its status.
- **TC3** A second reversal of the same movement is `reversal_not_allowed`. Two concurrent reversals of it give one success and one `reversal_not_allowed` (the index).
- **TC4** Reversing a receipt that has a source document, a status change with a disposition, or a reversal is `reversal_not_allowed`, and nothing is stored.
- **TC5** Reversing a put-away after the stock was transferred on is `insufficient_stock`.
- **TC6** The branch test (a movement id of another branch is refused as not found) and the replay test.
- **TC7** (manual) The checks in README §3, plus `pnpm db:migrate && pnpm db:migrate:check && pnpm db:rls:check`.

**Out of scope:** reversing documents owned by other modules, partial reversal, HTTP.
