import { z } from 'zod';
import { commandId } from './inventory-commands';

/** Scoped settings. */

const plainDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use a date as YYYY-MM-DD.');

export const settingValueSchema = z.union([
  z.boolean(),
  z.number().int(),
  z.string(),
  z.record(z.string(), z.string()),
]);

export const settingTypeSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('boolean') }),
  z.object({
    kind: z.literal('integer'),
    min: z.number().int().optional(),
    max: z.number().int().optional(),
  }),
  z.object({ kind: z.literal('decimal') }),
  z.object({ kind: z.literal('decimals'), names: z.array(z.string()) }),
  z.object({ kind: z.literal('text'), maxLength: z.number().int().positive().optional() }),
  z.object({ kind: z.literal('enum'), options: z.array(z.string()) }),
]);
export type SettingType = z.infer<typeof settingTypeSchema>;

export const settingGroupSchema = z.object({
  key: z.string(),
  labelKey: z.string(),
  subject: z.object({ kind: z.string(), labelKey: z.string() }).nullable(),
  attributes: z.array(
    z.object({
      key: z.string(),
      labelKey: z.string(),
      type: settingTypeSchema,
      default: settingValueSchema,
      levels: z.array(z.string()),
    }),
  ),
});
export type SettingGroup = z.infer<typeof settingGroupSchema>;
export const settingGroupListSchema = z.array(settingGroupSchema);

export const settingRecordSchema = z.object({
  id: z.string(),
  group: z.string(),
  attribute: z.string(),
  subject: z.string().nullable(),
  level: z.string(),
  unitId: z.string(),
  value: settingValueSchema,
  locked: z.boolean(),
  validFrom: plainDate,
  validTo: plainDate.nullable(),
  version: z.number().int(),
});
export type SettingRecordData = z.infer<typeof settingRecordSchema>;

export const settingOriginSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('default') }),
  z.object({
    kind: z.literal('set'),
    level: z.string(),
    unitId: z.string(),
    unitName: z.string().nullable(),
    recordId: z.string(),
    validFrom: plainDate,
    locked: z.boolean(),
  }),
]);
export type SettingOrigin = z.infer<typeof settingOriginSchema>;

export const effectiveSettingsSchema = z.object({
  group: z.string(),
  subject: z.string().nullable(),
  level: z.string(),
  unitId: z.string(),
  asOf: plainDate,
  attributes: z.array(
    z.object({
      key: z.string(),
      value: settingValueSchema,
      origin: settingOriginSchema,
      lockedAt: z.string().nullable(),
      own: settingRecordSchema.nullable(),
      planned: settingRecordSchema.nullable(),
    }),
  ),
});
export type EffectiveSettings = z.infer<typeof effectiveSettingsSchema>;

export const attributeValuesSchema = z.object({
  group: z.string(),
  attribute: z.string(),
  subject: z.string().nullable(),
  asOf: plainDate,
  effective: z.object({
    value: settingValueSchema,
    origin: settingOriginSchema,
    lockedAt: z.string().nullable(),
  }),
  levels: z.array(
    z.object({
      level: z.string(),
      unitId: z.string(),
      unitName: z.string().nullable(),
      allowed: z.boolean(),
      canEdit: z.boolean(),
      lockedAbove: z.boolean(),
      record: settingRecordSchema.nullable(),
      shadowed: z.boolean(),
    }),
  ),
});
export type AttributeValues = z.infer<typeof attributeValuesSchema>;

export const settingsQuerySchema = z.object({
  unitId: z.string().uuid().optional(),
  subject: z.string().max(100).optional(),
  asOf: plainDate.optional(),
});
export type SettingsQuery = z.infer<typeof settingsQuerySchema>;

/** `:scope` in a path: the tenant, or an org unit id. */
export const settingScopeSchema = z.union([z.literal('tenant'), z.string().uuid()]);

export const setSettingBodySchema = z.object({
  commandId,
  value: settingValueSchema,
  locked: z.boolean().optional(),
  validFrom: plainDate.optional(),
  subject: z.string().max(100).optional(),
  version: z.number().int().positive().nullable(),
});
export type SetSettingBody = z.infer<typeof setSettingBodySchema>;

export const clearSettingBodySchema = z.object({
  commandId,
  endsOn: plainDate.optional(),
  subject: z.string().max(100).optional(),
  version: z.number().int().positive(),
});
export type ClearSettingBody = z.infer<typeof clearSettingBodySchema>;
