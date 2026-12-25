import { z } from 'zod';

/**
 * Reference masters: named lists of values, places, tenant units and
 * per-item unit conversions. Messages here are what a field shows.
 */
export const referenceLimits = {
  listCode: 20,
  valueCode: 20,
  valueName: 100,
  remarks: 200,
  placeCode: 20,
  placeName: 100,
  unitCode: 5,
  unitName: 60,
  factorInteger: 14,
  factorDecimals: 6,
} as const;

export const referenceAlreadyExists = 'Already exists';
export const referenceListNotFound = 'The list was not found.';
export const referenceGroupRequired = 'Enter the group letter for this list.';
export const referenceGroupNotUsed = 'This list has no group letter.';
export const referenceParentInactive = 'The parent is inactive. Choose an active one.';
export const referenceParentNotFound = 'The parent was not found.';
export const referenceLevelMismatch = 'This level does not come directly below the parent.';
export const referencePlaceParentInactiveOnReactivate =
  'The parent is inactive. Make it active first.';
export const referenceUnknownStandardUnit = 'Unknown standard unit';
export const referenceUnitNotFound = 'The unit was not found or is inactive.';
export const referenceSameUnit = 'Choose a different unit';
export const referenceFixedRelation = 'These units already have a fixed relation';
export const referenceUnknownCountryPack = 'There is no country pack for this country.';

const version = z
  .number()
  .int('Version must be a whole number.')
  .positive('Version must be at least 1.');

function text(label: string, max: number) {
  return z
    .string()
    .min(1, `${label} is required.`)
    .max(max, `${label} must be at most ${max} characters.`)
    .refine((value) => value.trim().length > 0, `${label} is required.`);
}

const codePattern = /^[A-Za-z0-9][A-Za-z0-9._-]*$/;
const codeMessage = 'Code uses letters, digits, dots, underscores and hyphens.';

function code(max: number) {
  return z
    .string()
    .min(1, 'Code is required.')
    .max(max, `Code must be at most ${max} characters.`)
    .regex(codePattern, codeMessage);
}

const pageSize = z.union([
  z.literal(25),
  z.literal(50),
  z.literal(100),
  z.literal('25'),
  z.literal('50'),
  z.literal('100'),
]);

const pagingFields = {
  search: z.string().max(200).optional().default(''),
  page: z.coerce.number().int().positive().optional().default(1),
  pageSize: pageSize
    .optional()
    .default(25)
    .transform((value) => Number(value) as 25 | 50 | 100),
};

const status = z.enum(['active', 'inactive', 'all']).optional().default('all');

function pageOf<T extends z.ZodType>(row: T) {
  return z.object({
    rows: z.array(row),
    total: z.number().int().nonnegative(),
    page: z.number().int().positive(),
    pageSize: z.number().int().positive(),
  });
}

const audit = {
  version: z.number().int().positive(),
  createdAt: z.string(),
  createdBy: z.string(),
  updatedAt: z.string(),
  updatedBy: z.string(),
};

/** Result of a standard-data load. Both counts are records, never an error. */
export const standardLoadSchema = z.object({
  created: z.number().int().nonnegative(),
  existing: z.number().int().nonnegative(),
});

export type StandardLoad = z.infer<typeof standardLoadSchema>;

// ---------------------------------------------------------------- global master

export const globalListSchema = z.object({
  code: z.string(),
  name: z.string(),
  requiresGroup: z.boolean(),
  valueCount: z.number().int().nonnegative(),
  activeValueCount: z.number().int().nonnegative(),
});

export type GlobalListData = z.infer<typeof globalListSchema>;

export const globalListsSchema = z.object({ rows: z.array(globalListSchema) });

export type GlobalListsData = z.infer<typeof globalListsSchema>;

const sequence = z
  .number()
  .int('Order must be a whole number.')
  .min(0, 'Order must be 0 or more.')
  .max(9999, 'Order must be at most 9999.');

const remarks = z
  .string()
  .max(referenceLimits.remarks, `Remarks must be at most ${referenceLimits.remarks} characters.`);

const groupCode = z.string().regex(/^[A-Z]$/, 'Use one upper-case letter.');

export const createGlobalValueSchema = z.object({
  code: code(referenceLimits.valueCode),
  name: text('Name', referenceLimits.valueName),
  sequence: sequence.optional(),
  remarks: remarks.nullable().optional().default(null),
  groupCode: groupCode.nullable().optional().default(null),
});

export type CreateGlobalValueInput = z.infer<typeof createGlobalValueSchema>;

/** The code and the group letter never change. */
export const updateGlobalValueSchema = z.object({
  name: text('Name', referenceLimits.valueName),
  sequence,
  remarks: remarks.nullable(),
  active: z.boolean(),
  version,
});

export type UpdateGlobalValueInput = z.infer<typeof updateGlobalValueSchema>;

export const globalValueListQuerySchema = z.object({ status, ...pagingFields });

export type GlobalValueListQuery = z.infer<typeof globalValueListQuerySchema>;

export const globalValueLookupQuerySchema = z.object(pagingFields);

export type GlobalValueLookupQuery = z.infer<typeof globalValueLookupQuerySchema>;

export const globalValueSchema = z.object({
  id: z.uuid(),
  listCode: z.string(),
  code: z.string(),
  name: z.string(),
  sequence: z.number().int(),
  remarks: z.string().nullable(),
  groupCode: z.string().nullable(),
  active: z.boolean(),
  ...audit,
});

export type GlobalValueData = z.infer<typeof globalValueSchema>;

export const globalValuePageSchema = pageOf(globalValueSchema);

export type GlobalValuePage = z.infer<typeof globalValuePageSchema>;

export const globalValueOptionSchema = z.object({
  id: z.uuid(),
  code: z.string(),
  name: z.string(),
  groupCode: z.string().nullable(),
  sequence: z.number().int(),
});

export type GlobalValueOption = z.infer<typeof globalValueOptionSchema>;

export const globalValueLookupSchema = pageOf(globalValueOptionSchema);

export type GlobalValueLookup = z.infer<typeof globalValueLookupSchema>;

// ---------------------------------------------------------------------- places

export const placeLevelSchema = z.object({
  countryCode: z.string(),
  key: z.string(),
  depth: z.number().int().nonnegative(),
  name: z.string(),
  placeType: z.string().nullable(),
});

export type PlaceLevelData = z.infer<typeof placeLevelSchema>;

export const placeLevelQuerySchema = z.object({
  countryCode: z.string().min(1, 'Country code is required.').max(3),
});

export const placeLevelsSchema = z.object({ rows: z.array(placeLevelSchema) });

export type PlaceLevelsData = z.infer<typeof placeLevelsSchema>;

export const placeLookupQuerySchema = z.object({
  parentId: z.uuid().optional(),
  level: z.string().min(1).max(40).optional(),
  ...pagingFields,
});

export type PlaceLookupQuery = z.infer<typeof placeLookupQuerySchema>;

export const placeOptionSchema = z.object({
  id: z.uuid(),
  level: z.string(),
  code: z.string(),
  name: z.string(),
});

export type PlaceOption = z.infer<typeof placeOptionSchema>;

export const placeLookupSchema = pageOf(placeOptionSchema);

export type PlaceLookup = z.infer<typeof placeLookupSchema>;

export const placePathSchema = z.object({
  rows: z.array(
    z.object({
      id: z.uuid(),
      level: z.string(),
      levelName: z.string(),
      code: z.string(),
      name: z.string(),
    }),
  ),
});

export type PlacePath = z.infer<typeof placePathSchema>;

export const placeListQuerySchema = z.object({
  parentId: z.uuid().optional(),
  level: z.string().min(1).max(40).optional(),
  status,
  ...pagingFields,
});

export type PlaceListQuery = z.infer<typeof placeListQuerySchema>;

/** A country comes only from a pack, so a parent is always given. */
export const createPlaceSchema = z.object({
  parentId: z.uuid('Choose the parent place.'),
  level: z.string().min(1, 'Level is required.').max(40),
  code: code(referenceLimits.placeCode),
  name: text('Name', referenceLimits.placeName),
});

export type CreatePlaceInput = z.infer<typeof createPlaceSchema>;

/** Parent, level and code never change. */
export const updatePlaceSchema = z.object({
  name: text('Name', referenceLimits.placeName),
  active: z.boolean(),
  version,
});

export type UpdatePlaceInput = z.infer<typeof updatePlaceSchema>;

export const loadPlacePackSchema = z.object({
  countryCode: z
    .string()
    .min(1, 'Country code is required.')
    .max(3)
    .transform((value) => value.toUpperCase()),
});

export type LoadPlacePackInput = z.infer<typeof loadPlacePackSchema>;

export const placeSchema = z.object({
  id: z.uuid(),
  countryCode: z.string(),
  level: z.string(),
  levelName: z.string(),
  parentId: z.uuid().nullable(),
  parentName: z.string().nullable(),
  code: z.string(),
  name: z.string(),
  active: z.boolean(),
  ...audit,
});

export type PlaceData = z.infer<typeof placeSchema>;

export const placePageSchema = pageOf(placeSchema);

export type PlacePage = z.infer<typeof placePageSchema>;

// ----------------------------------------------------------------------- units

export const unitDimensions = [
  'mass',
  'count',
  'volume',
  'length',
  'area',
  'time',
  'pack',
  'ratio',
  'temperature',
  'mass_per_area',
  'energy',
  'mass_per_volume',
  'dynamic_viscosity',
  'dimensionless',
] as const;

export const unitOfMeasureCodePattern = /^[A-Za-z0-9%][A-Za-z0-9%./-]*$/;

const unitCode = z
  .string()
  .min(1, 'Code is required.')
  .max(referenceLimits.unitCode, `Code must be at most ${referenceLimits.unitCode} characters.`)
  .regex(unitOfMeasureCodePattern, 'Code uses letters, digits, %, dots, slashes and hyphens.');

export const createUnitOfMeasureSchema = z.object({
  code: unitCode,
  name: text('Name', referenceLimits.unitName),
  standardCode: z.string().min(1, 'Choose the standard unit.').max(3),
});

export type CreateUnitOfMeasureInput = z.infer<typeof createUnitOfMeasureSchema>;

/** The standard code never changes: quantities already written would change meaning. */
export const updateUnitOfMeasureSchema = z.object({
  name: text('Name', referenceLimits.unitName),
  active: z.boolean(),
  version,
});

export type UpdateUnitOfMeasureInput = z.infer<typeof updateUnitOfMeasureSchema>;

export const unitListQuerySchema = z.object({
  status,
  dimension: z.enum(unitDimensions).optional(),
  ...pagingFields,
});

export type UnitListQuery = z.infer<typeof unitListQuerySchema>;

export const unitLookupQuerySchema = z.object({
  dimension: z.enum(unitDimensions).optional(),
  ...pagingFields,
});

export type UnitLookupQuery = z.infer<typeof unitLookupQuerySchema>;

export const unitOfMeasureSchema = z.object({
  id: z.uuid(),
  code: z.string(),
  name: z.string(),
  standardCode: z.string(),
  standardName: z.string(),
  dimension: z.enum(unitDimensions),
  decimals: z.number().int().nonnegative(),
  active: z.boolean(),
  ...audit,
});

export type UnitOfMeasureData = z.infer<typeof unitOfMeasureSchema>;

export const unitOfMeasurePageSchema = pageOf(unitOfMeasureSchema);

export type UnitOfMeasurePage = z.infer<typeof unitOfMeasurePageSchema>;

export const unitOptionSchema = z.object({
  id: z.uuid(),
  code: z.string(),
  name: z.string(),
  standardCode: z.string(),
  dimension: z.enum(unitDimensions),
  decimals: z.number().int().nonnegative(),
});

export type UnitOption = z.infer<typeof unitOptionSchema>;

export const unitLookupSchema = pageOf(unitOptionSchema);

export type UnitLookup = z.infer<typeof unitLookupSchema>;

// ----------------------------------------------------------------- conversions

/** Up to 14 digits before the point and 6 after, greater than zero. Never a JSON number. */
export const conversionFactor = z
  .string()
  .regex(
    new RegExp(
      `^(?=[0-9.]*[1-9])(0|[1-9][0-9]{0,${referenceLimits.factorInteger - 1}})(\\.[0-9]{1,${referenceLimits.factorDecimals}})?$`,
    ),
    'Enter a number greater than zero, with up to 14 digits and 6 decimals.',
  );

export const createUnitConversionSchema = z.object({
  /** An opaque item id. No item table exists yet, so there is no foreign key. */
  itemId: z.uuid('Choose the item.'),
  fromUnitId: z.uuid('Choose a unit.'),
  toUnitId: z.uuid('Choose a unit.'),
  factor: conversionFactor,
});

export type CreateUnitConversionInput = z.infer<typeof createUnitConversionSchema>;

export const updateUnitConversionSchema = z.object({
  factor: conversionFactor,
  active: z.boolean(),
  version,
});

export type UpdateUnitConversionInput = z.infer<typeof updateUnitConversionSchema>;

export const unitConversionListQuerySchema = z.object({
  itemId: z.uuid().optional(),
  status,
  ...pagingFields,
});

export type UnitConversionListQuery = z.infer<typeof unitConversionListQuerySchema>;

export const unitConversionLookupQuerySchema = z.object({
  itemId: z.uuid('Choose the item.'),
  ...pagingFields,
});

export type UnitConversionLookupQuery = z.infer<typeof unitConversionLookupQuerySchema>;

export const unitConversionSchema = z.object({
  id: z.uuid(),
  itemId: z.uuid(),
  fromUnitId: z.uuid(),
  fromCode: z.string(),
  toUnitId: z.uuid(),
  toCode: z.string(),
  factor: z.string(),
  active: z.boolean(),
  ...audit,
});

export type UnitConversionData = z.infer<typeof unitConversionSchema>;

export const unitConversionPageSchema = pageOf(unitConversionSchema);

export type UnitConversionPage = z.infer<typeof unitConversionPageSchema>;
