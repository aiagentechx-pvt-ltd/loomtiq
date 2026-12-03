# INV-T29: Event contracts for stock moved and status changed

| Field | Value |
| --- | --- |
| Module | `core/contracts` only |
| Goal | A consumer of inventory's outbox (finance, quality, the floor, or a connector to a sales channel, a floor system, an outside store or an ERP) can parse every stock change and status change from one versioned, zod-checked event, without asking inventory for key details |
| Contract | This task **is** the contract. Owner approval before merge (as INV-T21). Design §7 events table; CO-Q3 |
| Generator | None |
| Copy this | `core/contracts/src/purchasing-events.ts` (event names object, `eventId`, `occurredAt`); `core/contracts/tests/purchasing-goods-receipt.spec.ts` lines 233–278 for the tests |
| Depends on | CTO-office approval. CO-Q3 took its default on 3 Dec 2026 |
| Size | Small: about 90 lines. **Stop rule: past 200, stop and tell the planner** |

**Planner note, 3 Dec 2026.** Before it goes for approval, the draft was tested against the operating models in the [inventory product scope §3](../../inventory-product-scope.md#3-operating-models). Decisions 7 to 9 came from that test.

**Design decisions**
1. Only the two M1 events: `inventory.stock_moved.v1` (one per movement, with its lines) and `inventory.status_changed.v1`. The rest of the §7 table is M2/M3.
2. **Reuse the command schemas** (`code`, `commandId`, `reference`, `sourceDocumentSchema` from `inventory-commands.ts`; `quantitySchema`, `stockStatuses` from `inventory-read.ts`). Anything a command accepted, the event accepts, so building an event can never refuse a valid posting.
3. **No personal data** (design §13.1): no user id, user name or note.
4. `occurredAt` is the posted instant in UTC. `businessDate` is the command's date. Neither is derived from the other (rule 4).
5. Both quantities travel with their unit (rule 3): `quantity` as entered and `baseQuantity` in the item's base unit.
6. The doc comment says: at least once; consumers deduplicate on `eventId`; ordering key is `reversalOf ?? movementId` (ADR-0012 §3).
7. **A line end is the stock key's whole identity:** location, status, status reason, owner, segment, lot, serial and handling unit. A dimension the key doesn't use is null.
   - A consumer that values stock, publishes availability to a sales channel or reports to another owner must tell the company's stock from stock held for someone else.
   - The outbox is append-only: what a stored event leaves out can never be added to it.
   - The lot, serial, handling-unit and segment ids stay null until a later milestone uses them. That milestone then needs no new event version.
8. **`ownerKind` is a `code`, not a closed list,** as `movementType` is. The list lives in `core/inventory/domain/stock-key.ts`, and a second copy here could fall behind it and refuse a valid posting (decision 2). A consumer reads `own` as the company's stock, and any other kind as stock held for `ownerPartyId`.
9. **Both events have one shape.** `status_changed` is the same event with only the lines that keep their location and change status, under its own `eventId`. A hold or quality listener gets the reason code, the source document and, from M2, the lot and handling unit, and there is no second schema to keep in step.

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

/**
 * One end of a movement line: the whole identity of its stock key, so a consumer
 * never needs inventory's stock key table. A dimension the key does not use is null.
 */
const lineEndSchema = z.object({
  stockKeyId: id,
  locationId: id,
  status: z.enum(stockStatuses),
  /** The key's machine token such as `awaiting_qc`. */
  statusReason: z.string().min(1).nullable(),
  /** `own`, or the kind of stock held for another party, which `ownerPartyId` then names. */
  ownerKind: code,
  ownerPartyId: id.nullable(),
  segmentId: id.nullable(),
  lotId: id.nullable(),
  serialId: id.nullable(),
  handlingUnitId: id.nullable(),
});

/**
 * The shape of both events. Written in the posting transaction and published from
 * the outbox at least once. Consumers deduplicate on `eventId` and order by
 * `reversalOf ?? movementId` (ADR-0012 §3). No personal data (inventory design §13.1).
 */
const movementEventSchema = z.object({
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

/** One per movement, with every line. */
export const stockMovedEventSchema = movementEventSchema;

export type StockMovedEvent = z.infer<typeof stockMovedEventSchema>;

/**
 * Written as well when a movement has lines that keep their location and change status
 * (a status change, or the reversal of one). Carries only those lines, under its own `eventId`.
 */
export const statusChangedEventSchema = movementEventSchema;

export type StatusChangedEvent = z.infer<typeof statusChangedEventSchema>;
```

*Unsure, for the tech lead:* `statusReason` is a loose `min(1)` string because I found no shared zod schema for a stock key's status reason. If `core/inventory/domain/stock-key.ts` has a stricter rule, it should move into contracts and be reused here.

**Files:**
- Create `core/contracts/src/inventory-events.ts` and `core/contracts/tests/inventory-events.spec.ts`.
- Change `core/contracts/src/index.ts` (exports, next to the purchasing events block).

**Acceptance criteria and tests** (`INV-T29 TC<n>`)
- **AC1** *Given* a well-formed event, *when* it is parsed, *then* it passes and its name is versioned.
  - **TC1** (unit) A two-line `stock_moved` sample with a source document passes. One line's ends hold the company's stock, with every other dimension null. The other line's ends hold `vendor_consigned` stock with an `ownerPartyId`, a lot and a handling unit. A reversal sample with `reversalOf` passes. `inventoryEventNames.stockMoved` is `inventory.stock_moved.v1`.
  - **TC2** (unit) A `status_changed` sample passes: the same shape, one line whose ends share a location and differ in status. Its name is `inventory.status_changed.v1`.
- **AC2** *Given* a malformed event, *when* it is parsed, *then* it fails.
  - **TC3** (unit) Each fails: a quantity as a number (`6`), a quantity without a unit, an empty `lines`, a `businessDate` with a time, an `occurredAt` that is not an ISO instant, a status `lost`, a line end without `ownerKind`, an `ownerKind` of `Own`.
- **AC3** *Given* the event shape, *when* it is read, *then* it holds no personal data.
  - **TC4** (unit) No key of the event, a line or a line end is `postedBy`, `postedByName`, `userId`, `actorId` or `note` (check the object shapes' keys).
- **AC4** Checks.
  - **TC5** (manual) `pnpm exec nx run core-contracts:lint`, `:typecheck`, `:test`; `node tools/readability/check-baselines.mjs`.

**Out of scope:**
- writing events (INV-T32), the outbox table (INV-T31), any relay, other §7 events, changing the command schemas;
- item, location, lot and party codes in the event: a consumer looks a master up by its id;
- a second quantity on a line (a carton that is counted and weighed; product scope, gap G9): added as an optional field when it is built. A consumer of this version ignores a field it doesn't know;
- events for a new lot, a new handling unit and a nest (product scope, gap G20);
- splitting a large payload for a broker with a size limit (a 500-line movement is roughly 400 kB of JSON): the relay's task.
