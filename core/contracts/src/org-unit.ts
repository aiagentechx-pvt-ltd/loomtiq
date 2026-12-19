import { z } from 'zod';
import { pageSize, pageToken } from './inventory-read';
import { queryText } from './query-text';

/**
 * The levels of the organisational hierarchy, root first (ADR-0017). A cost centre is not a level: it is mapped to any unit.
 * The order is kept here so the API and the screens agree. The labels are in the
 * translation catalogue (`org.level.*`). Tenant-configurable labels arrive.
 */
export const unitLevels = [
  'company',
  'division',
  'region_zone',
  'region',
  'zone',
  'branch',
] as const;

export type UnitLevel = (typeof unitLevels)[number];

/**
 * Levels the unit routes create. Companies and branches are written by their own commands and
 * routes, which keep their permission keys and code rules.
 */
export const createUnitLevels = ['division', 'region_zone', 'region', 'zone'] as const;

/** Levels whose parent can be picked: the four above and the branch. */
export const parentOptionLevels = ['division', 'region_zone', 'region', 'zone', 'branch'] as const;

export type ParentOptionLevel = (typeof parentOptionLevels)[number];

export type CreateUnitLevel = (typeof createUnitLevels)[number];

/** The level a child at this level must sit under, or null for the root. */
export function parentLevelOf(level: UnitLevel): UnitLevel | null {
  const index = unitLevels.indexOf(level);
  return index <= 0 ? null : (unitLevels[index - 1] ?? null);
}

/** The level directly below, or null for a branch. */
export function childLevelOf(level: UnitLevel): UnitLevel | null {
  const index = unitLevels.indexOf(level);
  return index < 0 || index >= unitLevels.length - 1 ? null : (unitLevels[index + 1] ?? null);
}

export const unitLimits = {
  code: 40,
  name: 200,
  address: 1000,
  reason: 200,
  search: 100,
} as const;

/** The code of a division, region zone, region or zone. Hidden default units have none. */
export const unitCodePattern = /^[A-Za-z0-9][A-Za-z0-9._-]*$/;

export const unitParentRequired = 'Parent is required.';
export const unitParentWrongLevel = 'The parent must be one level above.';
export const unitParentInactive = 'The parent is inactive. Choose an active parent.';
export const unitParentNotFound = 'The parent was not found.';
export const unitMoveSameParent = 'Choose a different parent.';
export const unitMoveAcrossCompanies =
  'This would move the unit to another company. Use Move to another company on the branch.';
export const unitMoveNotAfterLatest =
  'A move from a later date is already recorded. Choose a date after it.';
export const unitCompanyNotMovable = 'A company has no parent.';
export const unitInactiveHasChildren =
  'This unit has active children. Make them inactive from the same date or earlier first.';
export const unitInactiveBeforeStart = 'Inactive from cannot be before the unit started.';
export const unitSourceDateNotFuture =
  'A company or branch is made inactive from today. Choose today.';
export const unitSourceStartNotFuture = 'A company or branch cannot start after today.';
export const unitUseOwnRoute = 'Create companies and branches from their own screens.';

/** "1002 is already Lakeside plant. Codes never repeat, inactive units included. Next free code: 1006." */
export function unitCodeTaken(
  code: string,
  holderName: string | null,
  nextFree: string | null,
): string {
  const who = holderName ?? 'in use';
  const base = `${code} is already ${who}. Codes never repeat, inactive units included.`;
  return nextFree ? `${base} Next free code: ${nextFree}.` : base;
}

/**
 * Suggest the next free code for a numeric code: one more than the largest
 * numeric code in use at the level, as wide as the code the person typed.
 * Returns null when the typed code is not numeric.
 */
export function nextFreeNumericCode(typed: string, taken: readonly string[]): string | null {
  if (!/^\d+$/.test(typed)) {
    return null;
  }
  const used = new Set(taken.map((entry) => entry.toLowerCase()));
  let highest = 0;
  for (const entry of taken) {
    if (/^\d+$/.test(entry)) {
      highest = Math.max(highest, Number(entry));
    }
  }
  let candidate = Math.max(highest, Number(typed)) + 1;
  while (used.has(String(candidate).padStart(typed.length, '0'))) {
    candidate += 1;
  }
  return String(candidate).padStart(typed.length, '0');
}

const isoDate = z.iso.date('Enter a date.');

const code = z
  .string()
  .min(1, 'Code is required.')
  .max(unitLimits.code, `Code must be at most ${unitLimits.code} characters.`)
  .regex(unitCodePattern, 'Code uses letters, digits, dots, underscores and hyphens.');

const name = z
  .string()
  .min(1, 'Name is required.')
  .max(unitLimits.name, `Name must be at most ${unitLimits.name} characters.`)
  .refine((value) => value.trim().length > 0, 'Name is required.');

const version = z
  .number()
  .int('Version must be a whole number.')
  .positive('Version must be at least 1.');

const parentId = z.uuid(unitParentRequired);

/** First save. `parentId` is read by the route, like a branch's `companyId`. */
export const createUnitSchema = z.object({
  level: z.enum(createUnitLevels),
  parentId,
  code,
  name,
  activeFrom: isoDate,
});

export type CreateUnitInput = z.infer<typeof createUnitSchema>;

export const moveUnitSchema = z.object({
  parentId,
  effectiveFrom: isoDate,
  /** Shown in the unit's history. */
  reason: z
    .string()
    .max(unitLimits.reason, `Reason must be at most ${unitLimits.reason} characters.`)
    .optional(),
  version,
});

export type MoveUnitInput = z.infer<typeof moveUnitSchema>;

/** `inactiveFrom: null` makes the unit active again. */
export const setUnitInactiveSchema = z.object({
  inactiveFrom: isoDate.nullable(),
  version,
});

export type SetUnitInactiveInput = z.infer<typeof setUnitInactiveSchema>;

export const unitTreeQuerySchema = z.object({
  asOf: isoDate.optional(),
  includeInactive: z
    .union([z.boolean(), z.enum(['true', 'false'])])
    .optional()
    .transform((value) => value === true || value === 'true'),
});

export type UnitTreeQuery = z.infer<typeof unitTreeQuerySchema>;

export const unitParentOptionsQuerySchema = z.object({
  level: z.enum(parentOptionLevels),
  asOf: isoDate.optional(),
  /** Only parents that sit under this company. */
  companyId: z.uuid().optional(),
  /** Part of the code or the name, any case. */
  search: queryText('search').trim().min(1).max(unitLimits.search).optional(),
  pageSize,
  pageToken: pageToken.optional(),
});

export type UnitParentOptionsQuery = z.input<typeof unitParentOptionsQuerySchema>;

export const unitNodeSchema = z.object({
  id: z.uuid(),
  level: z.enum(unitLevels),
  code: z.string(),
  name: z.string(),
  /** Active on the as-of date. */
  active: z.boolean(),
  activeFrom: z.iso.date(),
  inactiveFrom: z.iso.date().nullable(),
  /** The nearest parent that is not a hidden default unit. Null for a company. */
  parentId: z.uuid().nullable(),
  version: z.number().int().positive(),
});

export type UnitNode = z.infer<typeof unitNodeSchema>;

export const unitTreeSchema = z.object({
  asOf: z.iso.date(),
  rows: z.array(unitNodeSchema),
});

export type UnitTreeData = z.infer<typeof unitTreeSchema>;

export const unitPathStepSchema = z.object({
  id: z.uuid(),
  level: z.enum(unitLevels),
  code: z.string(),
  name: z.string(),
});

export type UnitPathStep = z.infer<typeof unitPathStepSchema>;

export const unitParentOptionSchema = unitPathStepSchema.extend({
  /** Names of the ancestors, root first, joined for the hint under the picker. */
  path: z.array(unitPathStepSchema),
});

export type UnitParentOption = z.infer<typeof unitParentOptionSchema>;

export const unitParentOptionsSchema = z.object({
  level: z.enum(parentOptionLevels),
  parentLevel: z.enum(unitLevels),
  rows: z.array(unitParentOptionSchema),
  nextPageToken: z.string().nullable(),
});

export type UnitParentOptions = z.infer<typeof unitParentOptionsSchema>;

export const unitChangeKinds = ['created', 'moved', 'inactive', 'active', 'company_moved'] as const;

const unitRefSchema = z.object({
  level: z.enum(unitLevels),
  code: z.string(),
  name: z.string(),
});

/**
 * One line of "Changes, by effective date". The server sends a kind and its parameters and the
 * screen words it through the translation catalogue.
 */
export const unitChangeSchema = z.object({
  /** The date the change takes effect, from the stored date column. */
  effectiveOn: z.iso.date(),
  kind: z.enum(unitChangeKinds),
  /** The parent after the change, for created and moved. */
  parent: unitRefSchema.nullable(),
  /** The parent before the change, for moved. */
  previous: unitRefSchema.nullable(),
  reason: z.string().nullable(),
  by: z.string(),
  /** When it was recorded, for ordering changes that share a date. */
  recordedAt: z.string(),
});

export type UnitChange = z.infer<typeof unitChangeSchema>;

export const unitDetailSchema = unitNodeSchema.extend({
  /** From the root to this unit, hidden default units left out. */
  path: z.array(unitPathStepSchema),
  parent: unitPathStepSchema.nullable(),
  address: z.string().nullable(),
  changes: z.array(unitChangeSchema),
  createdAt: z.string(),
  updatedAt: z.string(),
});

export type UnitDetailData = z.infer<typeof unitDetailSchema>;
