import { z } from 'zod';
import { code, commandId } from './inventory-commands';
import { quantitySchema } from './inventory-read';

/** The limits of a standard that a tenant sets for itself, in place of the pack's (ADR-0026). */
export const standardLimitsPaths = {
  list: '/v1/quality/standard-limits',
  limits: '/v1/quality/standard-limits/{standardCode}',
  clear: '/v1/quality/standard-limits/{standardCode}/clear',
} as const;

const plainDate = z.iso.date();
const version = z.number().int().positive();

/** Limits by code, each a decimal string. */
export const limitsByCodeSchema = z.record(code, quantitySchema.shape.value);

/** A standard with limits a tenant may set, and the pack's value of each. */
export const standardPackLimitsSchema = z.object({
  standardCode: code,
  label: z.string().min(1),
  packLimits: limitsByCodeSchema,
});
export const standardPackLimitsListSchema = z.array(standardPackLimitsSchema);
export type StandardPackLimits = z.infer<typeof standardPackLimitsSchema>;

/** Limits one tenant set. A limit left out keeps the pack's value. `validTo` is the first day without them. */
export const tenantLimitsSchema = z.object({
  limits: limitsByCodeSchema,
  validFrom: plainDate,
  validTo: plainDate.nullable(),
  version,
});
export type TenantLimits = z.infer<typeof tenantLimitsSchema>;

/** `asOf` is today in UTC, the day a tenant's change starts on when it names no date. */
export const standardLimitsSchema = standardPackLimitsSchema.extend({
  asOf: plainDate,
  current: tenantLimitsSchema.nullable(),
  /** The change that starts later. A new one cannot start before it: clear it on its start date first. */
  planned: tenantLimitsSchema.nullable(),
});
export type StandardLimits = z.infer<typeof standardLimitsSchema>;

/** `version` is the planned change's, else the current limits', else null. All limits change together. */
export const setStandardLimitsSchema = z.object({
  commandId,
  limits: limitsByCodeSchema,
  validFrom: plainDate.optional(),
  version: version.nullable(),
});
export type SetStandardLimitsInput = z.infer<typeof setStandardLimitsSchema>;

/** Ends the tenant's limits on `endsOn`, or today. The pack's stand again from that day. */
export const clearStandardLimitsSchema = z.object({
  commandId,
  endsOn: plainDate.optional(),
  version,
});
export type ClearStandardLimitsInput = z.infer<typeof clearStandardLimitsSchema>;
