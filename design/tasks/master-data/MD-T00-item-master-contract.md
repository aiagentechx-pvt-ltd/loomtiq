# MD-T00: Contract: item master (items, variants, the "item changed" change, the copy feed)

Drafted by the task-planner agent (30 Nov 2026). **Ready:** Claude Code (planner) reviewed the schemas on 30 Nov and fixed the long-name message.

Items and variants now live in `core/master-data` ([ADR-0027](../../decisions/0027-item-master-in-master-data.md), D33). This is the contract task for MD-T01, MD-T01b, MD-T01c and INV-T11. The contract is merged first, in its own pull request.

| Field | Value |
| --- | --- |
| Module | `core/contracts` only |
| Goal | One place for the item and variant shapes that master-data writes and returns, the change that master-data tells other modules about, and the feed a module reads to fill its copy. Neither master-data nor inventory imports the other: both import this contract |
| Contract | The schemas below, drafted by the planner. Quantities do not appear here; `baseDecimals` is a count of decimal places, not a quantity |
| Generator | None |
| Copy this | `core/contracts/src/reference.ts` (units: limits, messages, `createUnitOfMeasureSchema`, `updateUnitOfMeasureSchema`, the `version` and `audit` helpers, a page schema) and `core/contracts/tests/branch.spec.ts` for the spec style. `core/contracts/src/inventory-commands.ts` for exported message constants |
| Depends on | Nothing |
| Size | Small. About 200 lines including tests |

## The contract (draft; the implementer copies it, adjusting only for compile errors)

File `core/contracts/src/item-master.ts`:

~~~ts
import { z } from 'zod';

export const itemMasterLimits = {
  codeLength: 40,
  nameLength: 200,
  skuLength: 40,
  /** The scale of `NUMERIC(20,6)` quantities (`QUANTITY_SCALE` in `@loomtiq/quantity`). */
  baseDecimalsMax: 6,
  feedPageSizeDefault: 200,
  feedPageSizeMax: 500,
} as const;

/** Same two modes as `RoundMode` in `@loomtiq/decimal`; core/contracts does not import platform. */
export const itemRoundModes = ['half-up', 'half-even'] as const;

export const itemMasterMessages = {
  codeRequired: 'Code is required.',
  codeTooLong: `Code must be at most ${itemMasterLimits.codeLength} characters.`,
  codeShape: 'Code uses letters, digits, dots, underscores and hyphens.',
  nameRequired: 'Name is required.',
  nameTooLong: `Name must be at most ${itemMasterLimits.nameLength} characters.`,
  skuTooLong: `SKU must be at most ${itemMasterLimits.skuLength} characters.`,
  gtin: 'A GTIN has 8, or 12 to 14, digits.',
  baseDecimals: `Base decimals is a whole number from 0 to ${itemMasterLimits.baseDecimalsMax}.`,
  version: 'Version must be a whole number of at least 1.',
  itemCodeTaken: 'Another item already has this code.',
  itemNotFound: 'The item was not found.',
  itemInactive: 'The item is inactive. Choose an active one.',
  unitNotFound: 'The unit was not found or is inactive.',
  variantCodeTaken: 'Another variant of this item already has this code.',
  variantGtinTaken: 'Another variant already has this GTIN.',
} as const;

const codePattern = /^[A-Za-z0-9][A-Za-z0-9._-]*$/;
const gtinPattern = /^([0-9]{8}|[0-9]{12,14})$/;

const code = z
  .string()
  .min(1, itemMasterMessages.codeRequired)
  .max(itemMasterLimits.codeLength, itemMasterMessages.codeTooLong)
  .regex(codePattern, itemMasterMessages.codeShape);

const name = z
  .string()
  .max(itemMasterLimits.nameLength, itemMasterMessages.nameTooLong)
  .refine((value) => value.trim().length > 0, itemMasterMessages.nameRequired);

const sku = z.string().min(1).max(itemMasterLimits.skuLength, itemMasterMessages.skuTooLong);
const gtin = z.string().regex(gtinPattern, itemMasterMessages.gtin);
const version = z.number().int().positive(itemMasterMessages.version);

export const createItemSchema = z.object({
  code,
  name,
  /** A checked id: `reference.unit_of_measure`. The write path confirms it is an active unit. */
  baseUnitId: z.uuid(),
  baseDecimals: z
    .number()
    .int(itemMasterMessages.baseDecimals)
    .min(0, itemMasterMessages.baseDecimals)
    .max(itemMasterLimits.baseDecimalsMax, itemMasterMessages.baseDecimals),
  roundMode: z.enum(itemRoundModes).default('half-up'),
});

/** The code, base unit, decimals and rounding rule never change: quantities already stored would change meaning. */
export const updateItemSchema = z.object({ name, active: z.boolean(), version });

export const createItemVariantSchema = z.object({
  itemId: z.uuid(),
  code,
  label: name,
  sku: sku.nullable().default(null),
  gtin: gtin.nullable().default(null),
});

export const updateItemVariantSchema = z.object({
  label: name,
  sku: sku.nullable(),
  gtin: gtin.nullable(),
  active: z.boolean(),
  version,
});

const audit = {
  version: z.number().int().positive(),
  createdAt: z.iso.datetime(),
  createdBy: z.uuid(),
  updatedAt: z.iso.datetime(),
  updatedBy: z.uuid(),
};

export const itemSchema = z.object({
  id: z.uuid(),
  code: z.string(),
  name: z.string(),
  baseUnitId: z.uuid(),
  baseDecimals: z.number().int().min(0).max(itemMasterLimits.baseDecimalsMax),
  roundMode: z.enum(itemRoundModes),
  active: z.boolean(),
  ...audit,
});

export const itemVariantSchema = z.object({
  id: z.uuid(),
  itemId: z.uuid(),
  code: z.string(),
  label: z.string(),
  sku: z.string().nullable(),
  gtin: z.string().nullable(),
  active: z.boolean(),
  ...audit,
});

/**
 * What master-data tells a module after an item or a variant changed, in the same transaction.
 * A variant change carries its item too, so a module's copy can repair itself.
 */
export const itemChangeSchema = z.object({ item: itemSchema, variant: itemVariantSchema.nullable() });

/** The feed a module reads to fill its copy: items, then variants, each in id order. */
export const itemFeedQuerySchema = z.object({
  afterId: z.uuid().optional(),
  pageSize: z.coerce
    .number()
    .int()
    .min(1)
    .max(itemMasterLimits.feedPageSizeMax)
    .default(itemMasterLimits.feedPageSizeDefault),
});

export const itemFeedPageSchema = z.object({
  rows: z.array(itemSchema),
  nextAfterId: z.uuid().nullable(),
});

export const itemVariantFeedPageSchema = z.object({
  rows: z.array(itemVariantSchema),
  nextAfterId: z.uuid().nullable(),
});

export type CreateItemInput = z.infer<typeof createItemSchema>;
export type UpdateItemInput = z.infer<typeof updateItemSchema>;
export type CreateItemVariantInput = z.infer<typeof createItemVariantSchema>;
export type UpdateItemVariantInput = z.infer<typeof updateItemVariantSchema>;
export type ItemData = z.infer<typeof itemSchema>;
export type ItemVariantData = z.infer<typeof itemVariantSchema>;
export type ItemChange = z.infer<typeof itemChangeSchema>;
export type ItemFeedQuery = z.infer<typeof itemFeedQuerySchema>;
export type ItemFeedPage = z.infer<typeof itemFeedPageSchema>;
export type ItemVariantFeedPage = z.infer<typeof itemVariantFeedPageSchema>;
~~~

## Files

Create: `core/contracts/src/item-master.ts` (above), `core/contracts/tests/item-master.spec.ts`.
Change: `core/contracts/src/index.ts` (export the new file, in the file's existing order).
Don't touch: any other module, `core/contracts/src/reference.ts`, `inventory-read.ts`, `inventory-commands.ts`.

## Acceptance criteria and checks

Name each test `MD-T00 TC<n>` plus the behaviour.

- **AC1** *Given* a create body, *when* it is parsed, *then* good values pass and bad ones name their field.
  - **TC1** (unit) A good `createItemSchema` body passes, and `roundMode` defaults to `half-up`. A blank code, a code with a space, a 41-character code, a blank name, `baseDecimals` of 7, of -1 and of 2.5, and a `baseUnitId` that is not a UUID are each rejected, naming the field.
  - **TC2** (unit) `createItemVariantSchema`: `sku` and `gtin` default to null. A GTIN of 9 digits is rejected. A GTIN of 8, of 12 and of 14 digits pass. A 41-character SKU is rejected.
- **AC2** *Given* an update body, *when* it is parsed, *then* only the changeable fields are accepted.
  - **TC3** (unit) `updateItemSchema` needs `name`, `active` and `version`. A `version` of 0 is rejected. Extra keys such as `baseUnitId` are not part of the parsed result.
  - **TC4** (unit) `updateItemVariantSchema` accepts null `sku` and `gtin`.
- **AC3** *Given* data shapes, *when* a change is parsed, *then* it carries its item.
  - **TC5** (unit) `itemChangeSchema` accepts `{ item, variant: null }` and `{ item, variant }`, and rejects a change with no `item`.
  - **TC6** (unit) `itemFeedQuerySchema` defaults the page size to 200, rejects 501 and 0, and accepts no `afterId`.
- **AC4** *Given* the constants, *then* they agree with the platform.
  - **TC7** (unit) `itemMasterLimits.baseDecimalsMax` equals `QUANTITY_SCALE` from `@loomtiq/quantity`, and `itemRoundModes` equals the modes `RoundMode` allows (a type-level `satisfies readonly RoundMode[]`, plus the runtime list). A spec may import platform packages; `core/contracts/src` does not.
- **AC5** `pnpm exec nx run core-contracts:test`, lint, typecheck and build pass. `node tools/readability/check-baselines.mjs` and `pnpm readability:knip-jscpd` pass. Every exported name is used by MD-T01 to MD-T01c or INV-T11; if knip reports one as unused, stop and tell the planner.

## Out of scope

Reads for screens (lists, lookups, search): a later task (MD-T02). Import of items from a file. Item class, tracking policy and variant axes (ADR-0027 §2; the owner deferred axes). Where-used rules for deactivating an item. Any quantity or unit conversion.
