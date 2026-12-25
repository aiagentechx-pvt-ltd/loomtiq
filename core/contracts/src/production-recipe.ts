import { z } from 'zod';
import { shortText } from './gate-visit';
import { code, commandId, linesOf, positiveQuantity } from './inventory-commands';
import { inventoryReadLimits, pageSize, pageToken, quantitySchema } from './inventory-read';
import { count, id, namedRef, person, variantRef } from './purchasing-refs';

/** draft: its author may still change it. published: orders may use it, and it never changes. retired: no new order may use it. */
export const recipeVersionStatuses = ['draft', 'published', 'retired'] as const;

export const recipeOutputRoles = ['main', 'co_product', 'by_product'] as const;

/** Whether the figure in one unit is multiplied or divided by the lot's attribute to give the other (ADR-0039 D6). */
export const recipeLinkRules = ['multiply', 'divide'] as const;

export const recipeLimits = { stageLength: 80 } as const;

/** One place for the endpoint paths, so the screens and the API cannot drift apart. */
export const recipePaths = {
  list: '/v1/production/recipes',
  detail: '/v1/production/recipes/{recipeId}',
  saveVersion: '/v1/production/recipe-versions',
  publishVersion: '/v1/production/recipe-versions/publish',
  retireVersion: '/v1/production/recipe-versions/retire',
} as const;

export const recipeMessages = {
  percentagePositive: 'The percentage must be more than zero.',
  percentagesNotHundred: 'The percentages of the lines must add up to exactly 100.',
  balanceLineRepeated: 'Only one line can take the rounding difference.',
  oneMainOutput: 'A recipe version has exactly one main output.',
  linkIncomplete: 'Give both the lot attribute and the rule that links the two units, or neither.',
} as const;

export const recipeErrors = {
  recipeNotFound: { code: 'recipe_not_found', message: 'This recipe does not exist.' },
  versionNotFound: {
    code: 'recipe_version_not_found',
    message: 'This recipe version does not exist.',
  },
  itemInactive: {
    code: 'recipe_item_inactive',
    message: 'An item or variant in this recipe does not exist or is inactive.',
  },
  mainOutputNotRecipeItem: {
    code: 'recipe_main_output_mismatch',
    message: 'The main output must be the item and variant this recipe makes.',
  },
  lineUnitMismatch: {
    code: 'recipe_line_unit_mismatch',
    message: 'In a recipe by percentage, every item is kept in the same kind of unit as the batch.',
  },
  versionNotDraft: {
    code: 'recipe_version_not_draft',
    message: 'This version is published or retired, so it cannot change. Save a new version.',
  },
  versionNotPublished: {
    code: 'recipe_version_not_published',
    message: 'Only a published version can be retired.',
  },
  publisherIsAuthor: {
    code: 'recipe_publisher_is_author',
    message: 'The person who wrote a version cannot publish it. Ask someone else to publish it.',
  },
} as const;

const version = z.number().int().min(1);
const unitCode = quantitySchema.shape.unit;
const percent = quantitySchema.shape.value;
/**
 * A decimal string with no digit from 1 to 9 is zero. Piped, so text that is no decimal stops here
 * and never reaches the sum of the lines.
 */
const positivePercent = percent.pipe(z.string().regex(/[1-9]/, recipeMessages.percentagePositive));

/** How far what is dispensed may fall below or go above the line, in percent of the line. */
const toleranceSchema = z.object({ underPercent: percent, overPercent: percent });

const lineInput = {
  itemId: id,
  variantId: id.nullable().default(null),
  /** An instruction that orders the lines on the screen, never a posting (ADR-0039 D2). */
  stage: shortText(recipeLimits.stageLength).nullable().default(null),
  tolerance: toleranceSchema,
  /** The lot attribute that links the line's unit to the item's own, for comparison only (ADR-0039 D6). */
  linkAttributeKey: code.nullable().default(null),
  linkRule: z.enum(recipeLinkRules).nullable().default(null),
};

const hasWholeLink = (line: { linkAttributeKey: string | null; linkRule: string | null }) =>
  (line.linkAttributeKey === null) === (line.linkRule === null);
const linkIncomplete = { message: recipeMessages.linkIncomplete, path: ['linkRule'] };

/** Strict: a figure of the other basis is refused, not dropped. */
const quantityLineSchema = z
  .strictObject({ ...lineInput, quantity: positiveQuantity })
  .refine(hasWholeLink, linkIncomplete);

const percentageLineSchema = z
  .strictObject({
    ...lineInput,
    percentage: positivePercent,
    /** Takes the rounding difference when the version is scaled; else the largest line does (ADR-0039 D3). */
    balance: z.boolean().default(false),
  })
  .refine(hasWholeLink, linkIncomplete);

type PercentageLine = z.infer<typeof percentageLineSchema>;

/** Exact, without a decimal library: this package imports none. The digits count millionths of a percent. */
function inMillionths(percentage: string): bigint {
  const [whole = '', fraction = ''] = percentage.split('.');
  return BigInt(whole + fraction.padEnd(inventoryReadLimits.decimalDigits, '0'));
}

const HUNDRED_PERCENT = inMillionths('100');

const addUpToHundred = (lines: PercentageLine[]) =>
  lines.reduce((sum, line) => sum + inMillionths(line.percentage), 0n) === HUNDRED_PERCENT;

/** What a version is expected to bring in: a share of the input in percent, or a quantity for the batch. */
const expectedOutputSchema = z.discriminatedUnion('kind', [
  z.strictObject({ kind: z.literal('share'), percent: positivePercent }),
  z.strictObject({ kind: z.literal('quantity'), quantity: positiveQuantity }),
]);

const outputInputSchema = z.object({
  role: z.enum(recipeOutputRoles),
  itemId: id,
  variantId: id.nullable().default(null),
  expected: expectedOutputSchema,
});

const saveFields = {
  commandId,
  recipe: z.discriminatedUnion('kind', [
    z.object({ kind: z.literal('existing'), recipeId: id }),
    z.object({
      kind: z.literal('new'),
      outputItemId: id,
      outputVariantId: id.nullable().default(null),
    }),
  ]),
  /**
   * The draft to write over, at the version read. Null starts a new version, and so does the draft
   * of somebody else: only its author changes a draft.
   */
  draft: z.object({ recipeVersionId: id, version }).nullable().default(null),
  outputs: linesOf(outputInputSchema).refine(
    (outputs) => outputs.filter((output) => output.role === 'main').length === 1,
    { message: recipeMessages.oneMainOutput },
  ),
};

export const saveRecipeVersionCommandSchema = z.discriminatedUnion('basis', [
  z.object({
    ...saveFields,
    basis: z.literal('by_quantity'),
    /** The batch the quantities are stated for, such as 1 piece or 1,000 kg. */
    baseBatch: positiveQuantity,
    lines: linesOf(quantityLineSchema),
  }),
  z.object({
    ...saveFields,
    basis: z.literal('by_percentage'),
    batchUnit: unitCode,
    lines: linesOf(percentageLineSchema)
      .refine(addUpToHundred, { message: recipeMessages.percentagesNotHundred })
      .refine((lines) => lines.filter((line) => line.balance).length <= 1, {
        message: recipeMessages.balanceLineRepeated,
      }),
  }),
]);

export const saveRecipeVersionResultSchema = z.object({
  commandId,
  recipeId: id,
  recipeVersionId: id,
  versionNumber: count.min(1),
  version,
});

/** `version` is the one read with the recipe version; it changes with every save. */
export const publishRecipeVersionCommandSchema = z.object({
  commandId,
  recipeVersionId: id,
  version,
});

export const retireRecipeVersionCommandSchema = z.object({
  commandId,
  recipeVersionId: id,
  version,
});

export const recipeVersionStatusResultSchema = z.object({
  commandId,
  recipeVersionId: id,
  status: z.enum(recipeVersionStatuses),
  version,
});

export const recipeListQuerySchema = z.object({
  outputItemId: id.optional(),
  /** The status of the recipe's newest version. */
  status: z.enum(recipeVersionStatuses).optional(),
  pageSize,
  pageToken: pageToken.optional(),
});

/** `versionNumber` counts the versions of a recipe from 1. */
const versionRef = z.object({ recipeVersionId: id, versionNumber: count.min(1) });

const recipeFields = { recipeId: id, outputItem: namedRef, outputVariant: variantRef.nullable() };

export const recipeRowSchema = z.object({
  ...recipeFields,
  newestVersion: versionRef.extend({ status: z.enum(recipeVersionStatuses) }),
  /** The newest version orders may use; null when none is published. */
  publishedVersion: versionRef.nullable(),
});

export const recipePageSchema = z.object({
  rows: z.array(recipeRowSchema),
  nextPageToken: z.string().nullable(),
});

const lineFields = {
  lineNo: count.min(1),
  item: namedRef,
  variant: variantRef.nullable(),
  stage: z.string().nullable(),
  tolerance: toleranceSchema,
  linkAttributeKey: z.string().nullable(),
  linkRule: z.enum(recipeLinkRules).nullable(),
};

const versionFields = {
  recipeVersionId: id,
  versionNumber: count.min(1),
  version,
  status: z.enum(recipeVersionStatuses),
  /** The author, who cannot publish it. */
  createdBy: person,
  createdAt: z.iso.datetime(),
  outputs: z.array(
    z.object({
      role: z.enum(recipeOutputRoles),
      item: namedRef,
      variant: variantRef.nullable(),
      expected: expectedOutputSchema,
    }),
  ),
};

export const recipeVersionSchema = z.discriminatedUnion('basis', [
  z.object({
    ...versionFields,
    basis: z.literal('by_quantity'),
    baseBatch: quantitySchema,
    lines: z.array(z.object({ ...lineFields, quantity: quantitySchema })),
  }),
  z.object({
    ...versionFields,
    basis: z.literal('by_percentage'),
    batchUnit: unitCode,
    lines: z.array(z.object({ ...lineFields, percentage: percent, balance: z.boolean() })),
  }),
]);

/** Every version, newest first. */
export const recipeSchema = z.object({
  ...recipeFields,
  versions: z.array(recipeVersionSchema).min(1),
});

export type SaveRecipeVersionCommand = z.infer<typeof saveRecipeVersionCommandSchema>;
export type SaveRecipeVersionResult = z.infer<typeof saveRecipeVersionResultSchema>;
export type PublishRecipeVersionCommand = z.infer<typeof publishRecipeVersionCommandSchema>;
export type RetireRecipeVersionCommand = z.infer<typeof retireRecipeVersionCommandSchema>;
export type RecipeVersionStatusResult = z.infer<typeof recipeVersionStatusResultSchema>;
export type RecipeListQuery = z.infer<typeof recipeListQuerySchema>;
export type RecipeRow = z.infer<typeof recipeRowSchema>;
export type RecipePage = z.infer<typeof recipePageSchema>;
export type RecipeVersion = z.infer<typeof recipeVersionSchema>;
export type Recipe = z.infer<typeof recipeSchema>;
