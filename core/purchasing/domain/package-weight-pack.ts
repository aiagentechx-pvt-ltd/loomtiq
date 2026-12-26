import { inventoryReadLimits } from '@loomtiq/contracts';
import { z } from 'zod';
import { packReasonsSchema, type WordedReason } from './pack-reasons';

const percentMessage = `Enter a percent from 0 to 100 with up to ${inventoryReadLimits.decimalDigits} decimals.`;

/** 0 to 100, no leading zeros, at most six decimals; 100 only with zero decimals. */
const percentSchema = z
  .string()
  .regex(
    new RegExp(
      `^(100(\\.0{1,${inventoryReadLimits.decimalDigits}})?|(0|[1-9][0-9]?)(\\.[0-9]{1,${inventoryReadLimits.decimalDigits}})?)$`,
    ),
    percentMessage,
  );

/** The pack topic `package-weight`: the gross weight tolerance and the reasons for a weight beyond it. */
export const packageWeightPackSchema = z.object({
  grossWeightTolerance: z.object({ overPercent: percentSchema, underPercent: percentSchema }),
  reasons: packReasonsSchema,
});

export type PackageWeightPack = z.infer<typeof packageWeightPackSchema>;

/** The pack's rules with the reason words resolved by the host. */
export interface PackageWeightRules {
  readonly grossWeightTolerance: PackageWeightPack['grossWeightTolerance'];
  readonly reasons: readonly WordedReason[];
}
