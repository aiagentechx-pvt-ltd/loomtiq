import { z } from 'zod';
import { code, commandId } from './inventory-commands';
import { samplingMethods, samplingPercentageSchema } from './quality-sampling';

/** The numbers of a standard's sampling plan that a tenant sets for itself, in place of the pack's (ADR-0026). */
export const samplingNumbersPaths = {
  list: '/v1/quality/sampling-numbers',
  numbers: '/v1/quality/sampling-numbers/{standardCode}',
  clear: '/v1/quality/sampling-numbers/{standardCode}/clear',
} as const;

export const samplingNumbersMessages = { oneNeeded: 'Set at least one number.' } as const;

const plainDate = z.iso.date();
const version = z.number().int().positive();
const unitCount = z.number().int().min(1);

/** A key left out keeps the pack's value. The method, the basis and the selection cannot be set. */
export const samplingNumbersSchema = z.object({
  percentage: samplingPercentageSchema.optional(),
  minimum: unitCount.optional(),
  maximum: unitCount.optional(),
  fixedCount: unitCount.optional(),
  raisedPercentage: samplingPercentageSchema.optional(),
  flaggedUnitsJoin: z.boolean().optional(),
});
export type SamplingNumbers = z.infer<typeof samplingNumbersSchema>;

/** A standard with a sampling plan, and the numbers the pack's plan has. */
export const standardPackSamplingSchema = z.object({
  standardCode: code,
  label: z.string().min(1),
  method: z.enum(samplingMethods),
  packNumbers: samplingNumbersSchema,
});
export const standardPackSamplingListSchema = z.array(standardPackSamplingSchema);
export type StandardPackSampling = z.infer<typeof standardPackSamplingSchema>;

/** Numbers one tenant set. `validTo` is the first day without them. */
export const tenantSamplingNumbersSchema = z.object({
  numbers: samplingNumbersSchema,
  validFrom: plainDate,
  validTo: plainDate.nullable(),
  version,
});
export type TenantSamplingNumbers = z.infer<typeof tenantSamplingNumbersSchema>;

/** `asOf` is today in UTC, the day a tenant's change starts on when it names no date. */
export const standardSamplingNumbersSchema = standardPackSamplingSchema.extend({
  asOf: plainDate,
  current: tenantSamplingNumbersSchema.nullable(),
  /** The change that starts later. A new one cannot start before it: clear it on its start date first. */
  planned: tenantSamplingNumbersSchema.nullable(),
});
export type StandardSamplingNumbers = z.infer<typeof standardSamplingNumbersSchema>;

/** `version` is the planned change's, else the current numbers', else null. All numbers change together. */
export const setSamplingNumbersSchema = z.object({
  commandId,
  numbers: samplingNumbersSchema.refine(
    (numbers) => Object.values(numbers).some((entry) => entry !== undefined),
    samplingNumbersMessages.oneNeeded,
  ),
  validFrom: plainDate.optional(),
  version: version.nullable(),
});
export type SetSamplingNumbersInput = z.infer<typeof setSamplingNumbersSchema>;

/** Ends the tenant's numbers on `endsOn`, or today. The pack's stand again from that day. */
export const clearSamplingNumbersSchema = z.object({
  commandId,
  endsOn: plainDate.optional(),
  version,
});
export type ClearSamplingNumbersInput = z.infer<typeof clearSamplingNumbersSchema>;
