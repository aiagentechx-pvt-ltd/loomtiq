import { z } from 'zod';
import { unitLevels } from './org-unit';

/**
 * A cost centre is a reporting dimension, mapped to org units of any level for dated
 * ranges. There is no department master yet, so a cost centre maps to org units only.
 * Budget and "used so far" are left out until a budget model exists.
 */
export const costCentreLimits = {
  code: 40,
  description: 200,
  transactionKey: 60,
  transactionKeys: 20,
} as const;

export const costCentreAlreadyExists = 'Already exists';
export const costCentreMappingOverlap =
  'This cost centre is already mapped to that unit for those dates.';
export const costCentreUnitNotFound = 'The unit was not found.';
export const costCentreUnitInactive = 'The unit is inactive. Choose an active unit.';
export const costCentreMappingNotFound = 'The mapping was not found.';
export const costCentreMappingEndBeforeStart = 'A mapping cannot end before it starts.';
export const costCentreMappingClosed = 'A mapping that has ended cannot be changed.';
export const costCentreMappingEndPast = 'A mapping cannot end in the past.';

const code = z
  .string()
  .min(1, 'Code is required.')
  .max(costCentreLimits.code, `Code must be at most ${costCentreLimits.code} characters.`)
  .regex(
    /^[A-Za-z0-9][A-Za-z0-9._-]*$/,
    'Code uses letters, digits, dots, underscores and hyphens.',
  );

const description = z
  .string()
  .min(1, 'Description is required.')
  .max(
    costCentreLimits.description,
    `Description must be at most ${costCentreLimits.description} characters.`,
  )
  .refine((value) => value.trim().length > 0, 'Description is required.');

/** A transaction-type key such as `stock_issue`. The list of types arrives with the transactions. */
const transactionKey = z
  .string()
  .min(1)
  .max(costCentreLimits.transactionKey)
  .regex(/^[a-z][a-z0-9_]*$/, 'Use lower-case letters, digits and underscores.');

const mustBeChosenOn = z
  .array(transactionKey)
  .max(costCentreLimits.transactionKeys)
  .refine((keys) => new Set(keys).size === keys.length, 'Each transaction type is listed once.');

const version = z
  .number()
  .int('Version must be a whole number.')
  .positive('Version must be at least 1.');

const isoDate = z.iso.date('Enter a date.');

export const costCentreMappingInputSchema = z.object({
  unitId: z.uuid('Choose a unit.'),
  validFrom: isoDate,
  validTo: isoDate.nullable().default(null),
});

export type CostCentreMappingInput = z.infer<typeof costCentreMappingInputSchema>;

export const costCentreMappingEndSchema = z.object({
  id: z.uuid(),
  validTo: isoDate,
});

export type CostCentreMappingEnd = z.infer<typeof costCentreMappingEndSchema>;

export const createCostCentreSchema = z.object({
  code,
  description,
  mustBeChosenOn: mustBeChosenOn.default([]),
  mappings: z.array(costCentreMappingInputSchema).max(100).default([]),
});

export type CreateCostCentreInput = z.infer<typeof createCostCentreSchema>;

/**
 * Later save. The code is immutable. A mapping is never deleted: add new ones and end
 * existing ones with a date. Mappings left out of both lists stay as they are.
 */
export const updateCostCentreSchema = z.object({
  description,
  active: z.boolean(),
  mustBeChosenOn,
  addMappings: z.array(costCentreMappingInputSchema).max(100).default([]),
  endMappings: z.array(costCentreMappingEndSchema).max(100).default([]),
  version,
});

export type UpdateCostCentreInput = z.infer<typeof updateCostCentreSchema>;

export const costCentreListQuerySchema = z.object({
  search: z.string().max(200).optional().default(''),
  status: z.enum(['all', 'active', 'inactive']).optional().default('all'),
  /** Only cost centres mapped to a unit of this level on the as-of date. */
  mappedLevel: z.enum(unitLevels).optional(),
  /** Only cost centres mapped to this unit on the as-of date. */
  unitId: z.uuid().optional(),
  asOf: isoDate.optional(),
});

export type CostCentreListQuery = z.infer<typeof costCentreListQuerySchema>;

export const costCentreMappingSchema = z.object({
  id: z.uuid(),
  unitId: z.uuid(),
  level: z.enum(unitLevels),
  unitCode: z.string(),
  unitName: z.string(),
  validFrom: z.iso.date(),
  validTo: z.iso.date().nullable(),
});

export type CostCentreMappingData = z.infer<typeof costCentreMappingSchema>;

export const costCentreSchema = z.object({
  id: z.uuid(),
  code: z.string(),
  description: z.string(),
  active: z.boolean(),
  mustBeChosenOn: z.array(z.string()),
  /** Mappings that apply on the as-of date. */
  mappings: z.array(costCentreMappingSchema),
  /** Every mapping, ended and future ones included. Only the single-record read fills this. */
  allMappings: z.array(costCentreMappingSchema),
  version: z.number().int().positive(),
  createdAt: z.string(),
  updatedAt: z.string(),
});

export type CostCentreData = z.infer<typeof costCentreSchema>;

export const costCentreListSchema = z.object({
  asOf: z.iso.date(),
  rows: z.array(costCentreSchema),
  total: z.number().int().nonnegative(),
});

export type CostCentreListData = z.infer<typeof costCentreListSchema>;
