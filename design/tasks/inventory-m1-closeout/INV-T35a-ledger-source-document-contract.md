# INV-T35a: Contract: a ledger row's source document may have no id

| Field | Value |
| --- | --- |
| Module | `core/contracts` only |
| Goal | A movement posted against a document known only by its code (a production report's cut order, sent as `{ type, id: null, code }`) shows that document in the ledger. The command contract already allows `id: null` (`sourceDocumentSchema` in `core/contracts/src/inventory-commands.ts`); the ledger read contract doesn't |
| Contract | This is the contract change. **Approved by the owner on 3 Dec 2026** |
| Generator | None |
| Copy this | `sourceDocumentSchema` in `core/contracts/src/inventory-commands.ts` (`id: id.nullable()`) |
| Depends on | Nothing |
| Size | Extra small: a few lines. **Stop rule: past 60, stop and tell the planner** |

**Design decisions**
1. In `ledgerRowSchema` (`core/contracts/src/inventory-read.ts`), `sourceDocument.id` becomes nullable. `type` and `code` stay required.
2. Nothing else changes. `reversalOf` is already `id.nullable()`.

**Files:** change `core/contracts/src/inventory-read.ts` and its spec in `core/contracts/tests/` (check the file name next to the other inventory read specs).

**Acceptance criteria and tests** (`INV-T35a TC<n>`, unit)
- **TC1** A ledger row with `sourceDocument: { type: 'cut_order', id: null, code: 'CO-17' }` parses.
- **TC2** A row whose `sourceDocument` has no `code` is refused.
- **TC3** (manual) `core-contracts` lint, typecheck, test; `nx affected -t typecheck --base=main` (web and inventory read this type).

**Out of scope:** the read that fills it (INV-T35); any screen change.
