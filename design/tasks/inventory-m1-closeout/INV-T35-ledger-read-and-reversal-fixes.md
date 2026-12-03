# INV-T35: Ledger read and reversal fixes found after M1

| Field | Value |
| --- | --- |
| Module | `core/inventory` only |
| Goal | Fix four defects in shipped M1 code, found while planning M2 and in the INV-T27 review: the ledger hides reversals and code-only source documents, a reversal labels its base quantity with the wrong unit, and a receipt with another item's variant reaches a foreign key instead of a field refusal |
| Contract | INV-T35a merged (`ledgerRowSchema.sourceDocument.id` nullable) |
| Generator | None. No schema change |
| Copy this | `application/line-support.ts` `baseQuantityOf` (resolving a base unit code through `ports.unitCodes`); any other movement factory's `ports` input (`application/production-report.ts`); `infra/ledger-repository.ts` `findMovementWithLines` (one query) |
| Depends on | INV-T30 and INV-T35a merged |
| Size | Small: about 150 lines of source. **Stop rule: past 250, stop and tell the planner** |

**Design decisions**
1. **Ledger: reversals show as reversals.** `application/read-ledger.ts` hard-codes `reversalOf: null`. Read `movement.reversal_of` in the same ledger query and return it.
2. **Ledger: code-only source documents.** `sourceDocumentOf` in `read-ledger.ts` returns `null` when `source_document_id` is null, so a document sent as `{ type, id: null, code }` disappears. Return the document whenever its `type` is present, with `id` null when it has none.
3. **Reversal's base unit.** `post-reversal.ts` builds `baseQuantity: { value: line.baseQuantity, unit: line.quantityUnit }`, the entered unit, not the item's base unit. Only `.value` is used today, but the label is wrong.
   - `findMovementWithLines` also returns each line's base unit id, by joining the from key's `item_copy` in the same single query (no query in a loop, R23).
   - The reversal resolves the unit codes with **one** `ports.unitCodes` call. A missing code throws an `Error` naming the unit id (R16), as `baseQuantityOf` does.
   - `ReverseMovementFactoryInput` gains `ports: InventoryPorts`, as every other movement factory has. Pass it in `api/movement.controller.ts` and in `tests/integration/reversal.integration.spec.ts`.
4. **Variant of another item.** First write the failing test (TC4) to confirm: a receipt line whose `variantId` belongs to a different item. If it reaches `stock_key_variant_fk` (a database error) instead of a field refusal, add the check where the inbound line is prepared (`application/create-stock.ts`): the variant must belong to the line's item, else refuse naming `lines.<n>.variantId`. Reuse the existing variant copy read; one query for all lines. If the test already passes, say so in Done and change nothing here.

**Files:** change `application/read-ledger.ts`, `application/post-reversal.ts`, `application/reverse-movement.ts`, `infra/ledger-repository.ts`, `application/create-stock.ts` (only if decision 4 needs it), `api/movement.controller.ts`, `tests/integration/reversal.integration.spec.ts`, the ledger integration spec, the receipt integration spec, and `README.md` (troubleshooting: "a reversal doesn't show in the ledger" and "a cut order sent by code is missing from the ledger", both fixed here).

**Acceptance criteria and tests** (`INV-T35 TC<n>`, integration)
- **TC1** After reversing a transfer, the ledger row of the reversal has `reversalOf` = the original movement id; the original's rows have `reversalOf` null.
- **TC2** A production report sent with `sourceDocument: { type: 'cut_order', id: null, code: 'CO-17' }` shows that document in the ledger; one with an id shows the id.
- **TC3** Reversing a transfer of `1500 GRM` of an item whose base unit is `KGM`: the reversal's prepared base quantity is `1.5 KGM` (assert through the stored line's base quantity and the unit the reversal resolved; no event table is needed).
- **TC4** A receipt line with a variant of another item is refused naming `lines.0.variantId`, and nothing is stored.
- **TC5** The branch test and the replay test for the reversal still pass ([M1 README §3](../inventory-m1/README.md#3-rules-for-every-task)).
- **TC6** (manual) The checks in the close-out README §3.

**Out of scope:** events (INV-T32); variants in reads (INV-M2-T18); item-tier conversions; any contract change beyond INV-T35a.
