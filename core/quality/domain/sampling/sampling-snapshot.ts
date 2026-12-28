import { samplingPlanSchema, samplingTableSchema } from '@loomtiq/contracts';
import { z } from 'zod';
import { canonicalParams } from '../scoring/canonical-params';
import type { JsonValue } from '../scoring/method';

const count = z.number().int().min(0);

/** What an inspection keeps of the plan it was started with, so a later change of the pack or the tenant's numbers changes nothing. */
const samplingSnapshotSchema = z.object({
  /** With the tenant's numbers in place. Null for a further round of an inspection that had no plan. */
  plan: samplingPlanSchema.nullable(),
  round: z.number().int().min(1),
  /** The units a further round was asked for; null in the first round. */
  furtherUnits: z.number().int().min(1).nullable(),
  /** The plan was not used, because the request has no handling units. */
  skipped: z.boolean(),
  /**
   * What is asked of each lot. A further round has one entry for the whole request, with no lot code,
   * although its units keep the codes of their lots.
   */
  lots: z.array(z.object({ lotCode: z.string().nullable(), lotSize: count, targetSize: count })),
  /** The row the table gave for the lot size; null for any other method. */
  tableRow: samplingTableSchema.shape.bands.element.nullable(),
});

export type SamplingSnapshot = z.infer<typeof samplingSnapshotSchema>;

/** The text the inspection stores: keys sorted, and no key for a number the plan does not have. */
export function samplingSnapshotText(snapshot: SamplingSnapshot): string {
  const stored: JsonValue = JSON.parse(JSON.stringify(snapshot));
  return canonicalParams(stored);
}

export function readSamplingSnapshot(text: string): SamplingSnapshot {
  return samplingSnapshotSchema.parse(JSON.parse(text));
}
