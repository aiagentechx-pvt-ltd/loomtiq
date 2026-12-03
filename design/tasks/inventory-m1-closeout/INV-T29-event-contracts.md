# INV-T29: Event contracts for stock moved and status changed

| Field | Value |
| --- | --- |
| Module | `core/contracts` only |
| Contract | This task **is** the contract. Owner approval before merge (as INV-T21). Design §7 events table; CO-Q3 |
| Generator | None |
| Copy this | `core/contracts/src/purchasing-events.ts` (event names object, `eventId`, `occurredAt`); `core/contracts/tests/purchasing-goods-receipt.spec.ts` lines 233–278 for the tests |
| Size | Small: about 90 lines. **Stop rule: past 200, stop and tell the planner** |

**Design decisions**
1. Only the two M1 events: `inventory.stock_moved.v1` (one per movement, with its lines) and `inventory.status_changed.v1`. The rest of the §7 table is M2/M3.
2. **Reuse the command schemas** (`code`, `commandId`, `reference`, `sourceDocumentSchema` from `inventory-commands.ts`; `quantitySchema`, `stockStatuses` from `inventory-read.ts`). Anything a command accepted, the event accepts, so building an event can never refuse a valid posting.
3. **No personal data** (design §13.1): no user id, user name or note.
4. `occurredAt` is the posted instant in UTC. `businessDate` is the command's date. Neither is derived from the other (rule 4).
5. Both quantities travel with their unit (rule 3): `quantity` as entered and `baseQuantity` in the item's base unit.
6. The doc comment says: at least once; consumers deduplicate on `eventId`; ordering key is `reversalOf ?? movementId` (ADR-0012 §3).

**The contract (draft, `core/contracts/src/inventory-events.ts`):**

```ts
import { z } from 'zod';
import { code, commandId, sourceDocumentSchema } from './inventory-commands';
import { quantitySchema, stockStatuses } from './inventory-read';

export const inventoryEventNames = {
  stockMoved: 'inventory.stock_moved.v1',
  statusChanged: 'inventory.status_changed.v1',
} as const;

const id = z.uuid();

const lineEndSchema = z.object({
  stockKeyId: id,
  locationId: id,
});

/**
 */
  eventId: id,
  /** The posted instant, UTC. */
  occurredAt: z.iso.datetime(),
  movementId: id,
  commandId,
  movementType: code,
  branchId: id,
  businessDate: z.iso.date(),
  reversalOf: id.nullable(),
  sourceDocument: sourceDocumentSchema.nullable(),
  reasonCode: code.nullable(),
  dispositionId: id.nullable(),
  lines: z
    .array(
      z.object({
        lineId: id,
        lineNumber: z.number().int().min(1),
        itemId: id,
        variantId: id.nullable(),
        from: lineEndSchema,
        to: lineEndSchema,
        /** As entered. */
        quantity: quantitySchema,
        /** In the item's base unit, as balances hold it. */
        baseQuantity: quantitySchema,
      }),
    )
    .min(1),
});

export type StockMovedEvent = z.infer<typeof stockMovedEventSchema>;

/**
 */

export type StatusChangedEvent = z.infer<typeof statusChangedEventSchema>;
```

*Unsure, for the tech lead:* `statusReason` is a loose `min(1)` string because I found no shared zod schema for a stock key's status reason. If `core/inventory/domain/stock-key.ts` has a stricter rule, it should move into contracts and be reused here.

**Files:**
- Create `core/contracts/src/inventory-events.ts` and `core/contracts/tests/inventory-events.spec.ts`.
- Change `core/contracts/src/index.ts` (exports, next to the purchasing events block).

**Acceptance criteria and tests** (`INV-T29 TC<n>`)
- **AC1** *Given* a well-formed event, *when* it is parsed, *then* it passes and its name is versioned.
- **AC2** *Given* a malformed event, *when* it is parsed, *then* it fails.
- **AC3** *Given* the event shape, *when* it is read, *then* it holds no personal data.
- **AC4** Checks.
  - **TC5** (manual) `pnpm exec nx run core-contracts:lint`, `:typecheck`, `:test`; `node tools/readability/check-baselines.mjs`.

