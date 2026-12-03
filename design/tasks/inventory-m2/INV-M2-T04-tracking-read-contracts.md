# INV-M2-T04: Contract: handling-unit view, trace and scan

| Field | Value |
| --- | --- |
| Module | `core/contracts` only (`src/inventory-read.ts`, `src/index.ts`) |
| Goal | Screens and the floor app can open a handling unit with its contents, trace a lot, handling unit or serial backward and forward, and resolve a scanned code into what it names |
| Contract | This task **is** the contract change. **Needs the owner's approval** (ADR-0028 D8, D11) |
| Generator | None |
| Copy this | `stockLineSchema`, `ledgerQuerySchema` (a refine that needs exactly one target) and `inventoryReadPaths` in `inventory-read.ts` |
| Depends on | INV-M2-T03 (`index.ts`) |
| Size | Small to medium: about 150 lines. **Stop rule: past 300, stop and tell the planner** |

**The contract (draft for approval).** In `inventory-read.ts`:

```ts
// inventoryReadLimits
traceDepthMax: 20,
traceRowsMax: 1000,
scanLengthMax: 200,

// inventoryReadPaths
handlingUnit: '/v1/inventory/handling-units/{handlingUnitId}',
trace: '/v1/inventory/trace',
scan: '/v1/inventory/scan',

export const traceQueryNeedsOneTarget = 'Trace one lot, handling unit or serial.';

export const handlingUnitViewSchema = z.object({
  id,
  code: z.string(),
  typeKey: z.string(),
  parent: z.object({ id, code: z.string() }).nullable(),
  /** Null when the unit is empty (ADR-0028 D4). */
  location: z.object({ id, code: z.string(), path: z.string() }).nullable(),
  attributes: z.array(stockAttributeSchema),
  children: z.array(z.object({ id, code: z.string(), typeKey: z.string() })),
  contents: z.array(stockLineSchema),
});

export const traceDirections = ['backward', 'forward'] as const;

export const traceQuerySchema = z
  .object({
    direction: z.enum(traceDirections),
    lotId: id.optional(),
    handlingUnitId: id.optional(),
    serialId: id.optional(),
    depthMax: z.coerce
      .number()
      .int()
      .min(1)
      .max(inventoryReadLimits.traceDepthMax)
      .default(inventoryReadLimits.traceDepthMax),
  })
  .refine(
    (query) =>
      [query.lotId, query.handlingUnitId, query.serialId].filter((target) => target !== undefined)
        .length === 1,
    { message: traceQueryNeedsOneTarget, path: ['lotId'] },
  );

export const traceRowSchema = z.object({
  level: z.number().int().min(0),
  movementId: id,
  lineId: id,
  movementType: z.string(),
  businessDate,
  sourceDocument: z.object({ type: z.string(), id: id.nullable(), code: z.string() }).nullable(),
  item: z.object({ id, code: z.string(), name: z.string() }),
  lot: z.object({ id, code: z.string() }).nullable(),
  handlingUnit: z.object({ id, code: z.string(), typeKey: z.string() }).nullable(),
  serial: z.object({ id, serialNumber: z.string() }).nullable(),
  /** In the item's base unit. */
  quantity: quantitySchema,
  /** The line this one was linked from; null on level 0. */
  linkedFromLineId: id.nullable(),
});

export const traceResultSchema = z.object({
  rows: z.array(traceRowSchema),
  /** True when depthMax or traceRowsMax cut the trace short. */
  truncated: z.boolean(),
});

export const scanQuerySchema = z.object({
  scanned: z.string().min(1).max(inventoryReadLimits.scanLengthMax),
});

export const scanReferenceSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('variant'), itemId: id, variantId: id, gtin: z.string() }),
  z.object({ kind: z.literal('lot'), lotId: id, itemId: id, code: z.string() }),
  z.object({ kind: z.literal('serial'), serialId: id, itemId: id, serialNumber: z.string() }),
  z.object({ kind: z.literal('handling_unit'), handlingUnitId: id, code: z.string(), typeKey: z.string() }),
  z.object({ kind: z.literal('location'), locationId: id, path: z.string() }),
]);

export const scanResultSchema = z.object({
  scanned: z.string(),
  /** The GS1 fields read from the scan; null when it isn't a GS1 code. */
  gs1: z
    .object({
      gtin: z.string().nullable(),
      batch: z.string().nullable(),
      expiryDate: businessDate.nullable(),
      sscc: z.string().nullable(),
      serial: z.string().nullable(),
    })
    .nullable(),
  /** Empty when nothing matched in this tenant. */
  references: z.array(scanReferenceSchema),
});
```

Export the inferred types and list everything in `src/index.ts`.

**Design decisions**
1. **`stockLineSchema` doesn't change.** Adding `serial` would break `core/inventory/ui/inventory-sample.ts` and `read-stock.ts` at typecheck. A serial is shown through the trace and the scan.
2. The trace's `sourceDocument.id` is nullable, so a cut order sent only as a code is kept. This avoids `ledgerRowSchema`'s problem (README §1b.2).

**Files:** change `core/contracts/src/inventory-read.ts` and `src/index.ts`; extend `core/contracts/tests/inventory-read.spec.ts`.

**Acceptance criteria and tests** (`INV-M2-T04 TC<n>`)
- **AC1** *Given* a trace query, *when* it names zero or two targets, *then* it is refused at `lotId`.
  - **TC1** (unit) As stated; one target parses with `depthMax` defaulting to 20; `depthMax=21` is refused.
- **AC2** *Given* a scan result, *when* it holds several references, *then* each kind parses, and an unknown kind is refused.
  - **TC2** (unit) As stated, including `gs1: null`.
- **AC3** *Given* a handling-unit view, *when* the unit is empty, *then* `location: null` and `contents: []` parse.
  - **TC3** (unit) As stated.
- **AC4** *Given* `inventoryReadPaths`, *then* every path is unique.
  - **TC4** (unit) As stated.
- **AC5** Checks
  - **TC5** (manual) As INV-M2-T02 TC6.

**Out of scope:** inventory code; changing `stockLineSchema` or `ledgerRowSchema`.
