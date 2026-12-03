# INV-M2-T02: Contract: lots, tracking dimensions and attribute values

| Field | Value |
| --- | --- |
| Module | `core/contracts` only (`src/inventory-commands.ts`, `src/index.ts`) |
| Goal | Inbound lines (receipt, opening balance, production output) can name a lot, a handling unit and a serial number; an item's tracking dimensions can be set; a measured attribute can be recorded |
| Contract | This task **is** the contract change. **Needs the owner's approval** (M2-Q1, ADR-0028 D1–D3, D8–D10) |
| Generator | None |
| Copy this | `receiveLineSchema`, `producedLineSchema`, `productionReportCommandSchema`, `setInspectionRequiredSchema` and `inventoryCommandErrors` in the same file |
| Depends on | INV-M2-T01 accepted |
| Size | Medium: about 200 lines. **Stop rule: past 300, stop and tell the planner** |

**The contract (draft for approval).** Add to `core/contracts/src/inventory-commands.ts`:

```ts
// inventoryCommandLimits
attributesMax: 50,

// inventoryCommandMessages
attributesTooMany: `A lot or handling unit takes at most ${inventoryCommandLimits.attributesMax} attribute values at once.`,
attributesRequired: 'Add at least one attribute value.',
lotDatesReversed: 'The manufacture date must not be after the expiry date.',
expiryNeedsLot: 'An expiry date can be required only for an item tracked by lot.',
madeFromOutOfRange: 'A produced line names a consumed line that is not in this report.',

// inventoryCommandErrors: notSupportedYet.message becomes neutral; add the rest
notSupportedYet: { code: 'not_supported_yet', message: 'This is not supported yet.' },
lotRequired: { code: 'lot_required', message: 'This item is tracked by lot. Enter the lot.' },
lotNotTracked: { code: 'lot_not_tracked', message: 'This item is not tracked by lot. Leave the lot out.' },
expiryRequired: { code: 'expiry_required', message: 'This item needs an expiry date on its lot.' },
handlingUnitRequired: { code: 'handling_unit_required', message: 'This item is kept in handling units. Enter the handling unit.' },
handlingUnitNotTracked: { code: 'handling_unit_not_tracked', message: 'This item is not kept in handling units. Leave the handling unit out.' },
serialRequired: { code: 'serial_required', message: 'This item is tracked by serial. Enter one serial number per unit.' },
attributeNotDefined: { code: 'attribute_not_defined', message: 'This attribute is not defined for this lot or handling unit.' },
attributeValueInvalid: { code: 'attribute_value_invalid', message: 'This value does not fit the attribute.' },
attributeRequired: { code: 'attribute_required', message: 'This attribute is required at receipt.' },
trackingChangeStrandsStock: { code: 'tracking_change_strands_stock', message: 'Stock exists that this tracking change would leave behind. Move or reclassify it first.' },

const plainDate = z.iso.date(inventoryCommandMessages.businessDate);

const attributeValues = z
  .array(stockAttributeSchema)
  .max(inventoryCommandLimits.attributesMax, inventoryCommandMessages.attributesTooMany);

/** A lot on an inbound line: found by item, supplier and code, or made (ADR-0028 D3). */
export const lotInputSchema = z
  .object({
    code: reference,
    /** Checked id of the supplier party; null for own production. */
    supplierPartyId: id.nullable().default(null),
    supplierLotCode: reference.nullable().default(null),
    manufactureDate: plainDate.nullable().default(null),
    expiryDate: plainDate.nullable().default(null),
    retestDate: plainDate.nullable().default(null),
    attributes: attributeValues.default([]),
  })
  .refine(
    (lot) =>
      lot.manufactureDate === null || lot.expiryDate === null || lot.manufactureDate <= lot.expiryDate,
    { message: inventoryCommandMessages.lotDatesReversed, path: ['expiryDate'] },
  );

/** A handling unit on an inbound line. M2: a null code is refused (M2-Q7). */
export const handlingUnitInputSchema = z.object({
  code: reference.nullable(),
  typeKey: code,
  attributes: attributeValues.default([]),
});

/** Tracking on an inbound line (receipt, opening balance, production output). */
const trackedInbound = {
  lot: lotInputSchema.optional(),
  handlingUnit: handlingUnitInputSchema.optional(),
  /** Only for a serial-tracked item; the line's quantity is then 1 in the base unit. */
  serialNumber: reference.nullable().default(null),
};

// receiveLineSchema: replace its `lot` and `handlingUnit` with ...trackedInbound
// openingBalanceLineSchema: add ...trackedInbound
// producedLineSchema: add ...trackedInbound and
//   madeFrom: z.array(z.number().int().min(0)).max(inventoryCommandLimits.linesMax).optional(),
//   (indexes into `consumed`; left out = every consumed line, ADR-0028 D8)

// productionReportCommandSchema: append
  .superRefine((command, ctx) => {
    command.produced.forEach((line, index) => {
      if (line.madeFrom?.some((consumedIndex) => consumedIndex >= command.consumed.length)) {
        ctx.addIssue({
          code: 'custom',
          path: ['produced', index, 'madeFrom'],
          message: inventoryCommandMessages.madeFromOutOfRange,
        });
      }
    });
  });

/** Tracking policy version 1 (ADR-0028 D9). The inspection flag keeps its own command. */
export const setTrackingDimensionsSchema = z
  .object({
    commandId,
    itemId: id,
    lotTracked: z.boolean(),
    expiryRequired: z.boolean(),
    handlingUnitTracked: z.boolean(),
    serialTracked: z.boolean(),
  })
  .refine((policy) => policy.lotTracked || !policy.expiryRequired, {
    message: inventoryCommandMessages.expiryNeedsLot,
    path: ['expiryRequired'],
  });
export const trackingDimensionsResultSchema = z.object({
  commandId,
  itemId: id,
  lotTracked: z.boolean(),
  expiryRequired: z.boolean(),
  handlingUnitTracked: z.boolean(),
  serialTracked: z.boolean(),
});

export const attributeTargetKinds = ['lot', 'handling_unit'] as const;

/** A measured value added to a lot or handling unit; never overwrites (ADR-0011 §4). */
export const recordAttributesCommandSchema = z.object({
  commandId,
  target: z.object({ kind: z.enum(attributeTargetKinds), id }),
  reasonCode: code,
  attributes: attributeValues.min(1, inventoryCommandMessages.attributesRequired),
});
export const recordAttributesResultSchema = z.object({ commandId, attributeValueIds: z.array(id) });

// inventoryCommandPaths
trackingDimensions: '/v1/inventory/tracking-policy/dimensions',
attributes: '/v1/inventory/attributes',
```

Export the inferred types `LotInput`, `HandlingUnitInput`, `SetTrackingDimensionsInput`, `TrackingDimensionsResult`, `RecordAttributesCommand` and `RecordAttributesResult`, and list every new name in `src/index.ts`.

**Design decisions**
1. **Results don't change.** `receiveResultSchema` and `productionResultSchema` stay as they are. A new required field would break `core/inventory`'s typecheck, which this task can't edit. A client reads the lot and handling unit through `GET /stock/{toStockKeyId}` (INV-M2-T18).
2. **Old inputs still parse.** `lot.attributes` and `handlingUnit.attributes` gain a default; nothing that parsed before stops parsing.
3. `stockAttributeSchema` (in `inventory-read.ts`) is reused as it is.

**Files:** change `core/contracts/src/inventory-commands.ts` and `src/index.ts`; create `core/contracts/tests/inventory-m2-commands.spec.ts`.

**Acceptance criteria and tests** (`INV-M2-T02 TC<n>`)
- **AC1** *Given* an inbound line, *when* it names a lot, a handling unit or a serial number, *then* the schema accepts valid values and refuses bad ones.
  - **TC1** (unit) Receipt, opening and produced lines each parse with a lot (all fields), with a handling unit, and with a serial number. A lot with `manufactureDate` after `expiryDate` is refused at `expiryDate`. 51 attribute values are refused. A date `2026-13-01` is refused.
- **AC2** *Given* a production report, *when* a produced line's `madeFrom` names a consumed line that doesn't exist, *then* it is refused at `produced.<n>.madeFrom`.
  - **TC2** (unit) Two consumed lines with `madeFrom: [0, 1]` parse; `madeFrom: [2]` is refused; leaving `madeFrom` out parses.
- **AC3** *Given* tracking dimensions, *when* `expiryRequired` is true without `lotTracked`, *then* it is refused.
  - **TC3** (unit) That case is refused; all four flags true parse; a missing flag is refused.
- **AC4** *Given* a record-attributes command, *when* it has no values or an unknown target kind, *then* it is refused.
  - **TC4** (unit) Empty `attributes` refused; `kind: 'serial'` refused; one valid value parses.
- **AC5** *Given* the existing inputs, *when* they are parsed, *then* they behave as before.
  - **TC5** (unit) `inventory-commands.spec.ts` and `inventory-m1-commands.spec.ts` pass unchanged.
- **AC6** Checks
  - **TC6** (manual) `pnpm exec nx run contracts:lint`, `:typecheck` and `:test` (check the project name); `pnpm readability:knip-jscpd`; `node tools/readability/check-baselines.mjs`.

**Out of scope:** any inventory code (INV-M2-T02b and later); handling-unit commands (INV-M2-T03); reads (INV-M2-T04); changing result schemas.
