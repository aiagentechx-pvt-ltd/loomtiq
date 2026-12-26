import { z } from 'zod';
import { gateMessages } from './gate-visit';
import { quantitySchema, signedQuantitySchema } from './inventory-read';

export const itemMasterLimits = {
  codeLength: 40,
  nameLength: 200,
  skuLength: 40,
  /** The scale of `NUMERIC(20,6)` quantities (`QUANTITY_SCALE` in `@loomtiq/quantity`). */
  baseDecimalsMax: 6,
  feedPageSizeDefault: 200,
  feedPageSizeMax: 500,
  attributesMax: 50,
  attributeTextLength: 1000,
  attributeReasonLength: 200,
} as const;

/** Same two modes as `RoundMode` in `@loomtiq/decimal`; core/contracts does not import platform. */
export const itemRoundModes = ['half-up', 'half-even'] as const;

/** The value types a pack can give an item or variant attribute (ADR-0036 D1). */
export const itemAttributeValueTypes = [
  'text',
  'decimal',
  'date',
  'boolean',
  'enumerated',
] as const;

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
  attributeValueEmpty: 'Enter a value, or clear it.',
  attributeTextTooLong: `A value must be at most ${itemMasterLimits.attributeTextLength} characters.`,
  attributeDecimal: 'A value with a unit is a decimal number.',
  attributeReasonTooLong: `Reason must be at most ${itemMasterLimits.attributeReasonLength} characters.`,
  attributeReasonEmpty: 'Enter a reason, or leave it out.',
  attributesTooMany: `A save takes at most ${itemMasterLimits.attributesMax} attribute values.`,
  attributeRepeated: 'An attribute is listed twice.',
  definitionUnit: 'A decimal attribute has a unit, and no other attribute has one.',
  definitionAllowedValues:
    'An enumerated attribute has values to choose from, and no other attribute has any.',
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

/** Signed, as inventory's attributes are: a storage temperature can be below zero. */
const attributeDecimal = signedQuantitySchema.shape.value;
const attributeUnit = quantitySchema.shape.unit;

/** Trimmed, and without the NUL character a database text cannot hold. */
export const trimmedText = (max: number, tooLongMessage: string) =>
  z
    .string()
    .trim()
    .max(max, tooLongMessage)
    .refine((text) => !text.includes('\u0000'), { message: gateMessages.textHasNul });
export const attributeText = trimmedText(
  itemMasterLimits.attributeTextLength,
  itemMasterMessages.attributeTextTooLong,
).min(1, itemMasterMessages.attributeValueEmpty);

/**
 * One value in a save. Text, enumerated values and `YYYY-MM-DD` dates are strings, a decimal is a
 * decimal string with its unit, and `null` clears the value. This shape does not know the value type,
 * so a decimal sent without a unit passes here as text. The write path checks each value against the
 * pack's definition and refuses it.
 */
export const attributeInputSchema = z
  .object({
    code,
    value: z.union([attributeText, z.boolean()]).nullable(),
    unit: attributeUnit.nullable(),
    reason: trimmedText(
      itemMasterLimits.attributeReasonLength,
      itemMasterMessages.attributeReasonTooLong,
    )
      .min(1, itemMasterMessages.attributeReasonEmpty)
      .optional(),
  })
  .refine(
    ({ value, unit }) =>
      unit === null || value === null || attributeDecimal.safeParse(value).success,
    { path: ['value'], message: itemMasterMessages.attributeDecimal },
  );

const attributeInputsSchema = z
  .array(attributeInputSchema)
  .max(itemMasterLimits.attributesMax, itemMasterMessages.attributesTooMany)
  .refine((inputs) => new Set(inputs.map((input) => input.code)).size === inputs.length, {
    message: itemMasterMessages.attributeRepeated,
  });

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
  itemClass: code.nullable().optional(),
  attributes: attributeInputsSchema.optional(),
});

/** The code, base unit, decimals and rounding rule never change: quantities already stored would change meaning. */
export const updateItemSchema = z.object({
  name,
  active: z.boolean(),
  /** Absent keeps the class as it is; `null` removes it. */
  itemClass: code.nullable().optional(),
  /** Absent, or a code left out of the list, changes no value. */
  attributes: attributeInputsSchema.optional(),
  version,
});

export const createItemVariantSchema = z.object({
  itemId: z.uuid(),
  code,
  label: name,
  sku: sku.nullable().default(null),
  gtin: gtin.nullable().default(null),
  attributes: attributeInputsSchema.optional(),
});

export const updateItemVariantSchema = z.object({
  label: name,
  sku: sku.nullable(),
  gtin: gtin.nullable(),
  active: z.boolean(),
  attributes: attributeInputsSchema.optional(),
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
  /** The code of the item's one class, or `null` when it has none (ADR-0036 D3). */
  itemClass: code.nullable(),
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

const attributeOrigin = {
  code,
  /** Whose value this is: a variant without its own value shows its item's (ADR-0036 D5). */
  from: z.enum(['item', 'variant']),
};

/** A current value. A cleared value is left out of reads, so there is no `null` here. */
export const attributeValueSchema = z.discriminatedUnion('valueType', [
  z.object({
    ...attributeOrigin,
    valueType: z.literal('decimal'),
    value: attributeDecimal,
    unit: attributeUnit,
  }),
  z.object({
    ...attributeOrigin,
    valueType: z.literal('date'),
    value: z.iso.date(),
    unit: z.null(),
  }),
  z.object({
    ...attributeOrigin,
    valueType: z.literal('boolean'),
    value: z.boolean(),
    unit: z.null(),
  }),
  z.object({
    ...attributeOrigin,
    valueType: z.enum(['text', 'enumerated']),
    value: attributeText,
    unit: z.null(),
  }),
]);

/** An item or a variant with its values. The feed and the change listener carry no values. */
export const itemDetailSchema = itemSchema.extend({ attributes: z.array(attributeValueSchema) });
export const itemVariantDetailSchema = itemVariantSchema.extend({
  attributes: z.array(attributeValueSchema),
});

/**
 * What master-data tells a module after an item or a variant changed, in the same transaction.
 * A variant change carries its item too, so a module's copy can repair itself.
 */
export const itemChangeSchema = z.object({
  item: itemSchema,
  variant: itemVariantSchema.nullable(),
});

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
export type AttributeInput = z.infer<typeof attributeInputSchema>;
export type AttributeValue = z.infer<typeof attributeValueSchema>;
export type ItemData = z.infer<typeof itemSchema>;
export type ItemVariantData = z.infer<typeof itemVariantSchema>;
export type ItemDetail = z.infer<typeof itemDetailSchema>;
export type ItemVariantDetail = z.infer<typeof itemVariantDetailSchema>;
export type ItemChange = z.infer<typeof itemChangeSchema>;
export type ItemFeedQuery = z.infer<typeof itemFeedQuerySchema>;
export type ItemFeedPage = z.infer<typeof itemFeedPageSchema>;
export type ItemVariantFeedPage = z.infer<typeof itemVariantFeedPageSchema>;
