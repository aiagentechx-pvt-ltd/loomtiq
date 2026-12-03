# INV-M2-T03: Contract: pack, unpack, move and nest handling units

| Field | Value |
| --- | --- |
| Module | `core/contracts` only |
| Goal | A screen or the floor app can put stock into a handling unit, take it out, move whole handling units, and nest one in another |
| Contract | This task **is** the contract change. **Needs the owner's approval** (ADR-0028 D5–D7) |
| Generator | None |
| Copy this | `placeStockLineSchema`, `placeResultSchema`, `inventoryMovementPaths` and the four placement commands in `inventory-commands.ts` |
| Depends on | INV-M2-T02 (same file and `index.ts`) |
| Size | Small: about 130 lines. **Stop rule: past 300, stop and tell the planner** |

**The contract (draft for approval).**

```ts
// inventoryCommandLimits
nestingDepthMax: 3,

// inventoryCommandErrors
handlingUnitMoveRequired: { code: 'handling_unit_move_required', message: 'This stock is in a handling unit. Move the whole unit, or unpack it first.' },
handlingUnitTooLarge: { code: 'handling_unit_too_large', message: 'Moving these handling units needs more lines than one movement allows.' },
handlingUnitNotHere: { code: 'handling_unit_not_here', message: 'The stock and the handling unit are not in the same place.' },
nestingNotAllowed: { code: 'nesting_not_allowed', message: 'This handling unit cannot be put inside that one.' },

const handlingUnitLineSchema = z.object({ handlingUnitId: id, toLocationId: id });

/** Whole handling units, with every unit nested in them (ADR-0028 D5, D6). One body, four paths. */
export const moveHandlingUnitsCommandSchema = z.object({
  ...commandEnvelope,
  sourceDocument: sourceDocumentSchema.nullable().default(null),
  lines: linesOf(handlingUnitLineSchema),
});

const packTargetSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('existing'), handlingUnitId: id }),
  handlingUnitInputSchema.extend({ kind: z.literal('new') }),
]);

/** Puts existing stock into one handling unit, in the same place (ADR-0028 D7). */
export const packCommandSchema = z.object({
  ...commandEnvelope,
  handlingUnit: packTargetSchema,
  lines: linesOf(commandStockLineSchema),
});

/** Takes stock out of its handling unit, in the same place. */
export const unpackCommandSchema = z.object({
  ...commandEnvelope,
  lines: linesOf(commandStockLineSchema),
});

/** Not a movement: an audited change of the parent (ADR-0028 D6). Null takes it out. */
export const nestHandlingUnitSchema = z.object({
  commandId,
  handlingUnitId: id,
  parentHandlingUnitId: id.nullable(),
});

export const packResultSchema = placeResultSchema.extend({ handlingUnitId: id });

/** One entry per posted content line, grouped by command line in command order. */
export const moveHandlingUnitsResultSchema = movementResultSchema.extend({
  lines: z.array(
    z.object({ handlingUnitId: id, lineId: id, fromStockKeyId: id, toStockKeyId: id }),
  ),
});

export const nestHandlingUnitResultSchema = z.object({
  commandId,
  handlingUnitId: id,
  parentHandlingUnitId: id.nullable(),
});

// inventoryMovementPaths
pack: '/v1/inventory/movements/pack',
unpack: '/v1/inventory/movements/unpack',
putAwayHandlingUnits: '/v1/inventory/movements/put-away-handling-units',
transferHandlingUnits: '/v1/inventory/movements/transfer-handling-units',
issueHandlingUnitsToProduction: '/v1/inventory/movements/issue-handling-units-to-production',
returnHandlingUnitsFromProduction: '/v1/inventory/movements/return-handling-units-from-production',

// inventoryCommandPaths
handlingUnitParent: '/v1/inventory/handling-units/parent',
```

Unpack returns `placeResultSchema`. Export the inferred types and list them in `src/index.ts`.

**Design decisions**
1. **Four paths for one move body.** A write command's permission is fixed (`CommandDefinition.permission`), and each placement type has its own permission. So "move handling units" has one path per type, mirroring `application/place-stock.ts`. A put-away or transfer that carries a source document is refused by `checkMovementLine`.
2. `unitCost`, segments and owners are untouched.

**Files:** change `core/contracts/src/inventory-commands.ts` and `src/index.ts`; extend `core/contracts/tests/inventory-m2-commands.spec.ts`.

**Acceptance criteria and tests** (`INV-M2-T03 TC<n>`)
- **AC1** *Given* a pack command, *when* its handling unit is `existing` or `new`, *then* each form parses, and a `new` one without `typeKey` is refused.
  - **TC1** (unit) As stated, plus 501 lines refused.
- **AC2** *Given* a move command, *when* it has no lines or a non-UUID handling unit, *then* it is refused.
  - **TC2** (unit) As stated; a valid body with a null source document parses.
- **AC3** *Given* a nest command, *when* the parent is null, *then* it parses (taking the unit out).
  - **TC3** (unit) As stated.
- **AC4** *Given* `inventoryMovementPaths`, *when* the new paths are added, *then* every path is still unique and starts with `/v1/inventory/movements/`.
  - **TC4** (unit) INV-T21 TC5 still passes, with the new paths included.
- **AC5** Checks
  - **TC5** (manual) As INV-M2-T02 TC6.

**Out of scope:** reads (INV-M2-T04); inventory code.
