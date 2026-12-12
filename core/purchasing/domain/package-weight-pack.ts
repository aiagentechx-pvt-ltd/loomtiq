import { inventoryCommandLimits, inventoryReadLimits } from '@loomtiq/contracts';
import { z } from 'zod';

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

const reasonSchema = z.object({
  code: z.string().regex(new RegExp(`^[a-z0-9_]{1,${inventoryCommandLimits.codeLength}}$`)),
  messageKey: z
    .string()
    .regex(/^[A-Za-z][A-Za-z0-9_]*(\.[A-Za-z][A-Za-z0-9_]*)+$/, 'Message key is dotted words.'),
});

/** The pack topic `package-weight`: the gross weight tolerance and the reasons for a weight beyond it. */
export const packageWeightPackSchema = z
  .object({
    grossWeightTolerance: z.object({ overPercent: percentSchema, underPercent: percentSchema }),
    reasons: z.array(reasonSchema).min(1, 'Reasons must list at least one reason.'),
  })
  .superRefine((pack, ctx) => {
    const reasonCodes = new Set<string>();
    pack.reasons.forEach((reason, index) => {
      if (reasonCodes.has(reason.code)) {
        ctx.addIssue({
          code: 'custom',
          path: ['reasons', index, 'code'],
          message: `Reason "${reason.code}" is listed more than once.`,
        });
      }
      reasonCodes.add(reason.code);
    });
  });

export type PackageWeightPack = z.infer<typeof packageWeightPackSchema>;

/** The pack's rules with the reason words resolved by the host. */
export interface PackageWeightRules {
  readonly grossWeightTolerance: PackageWeightPack['grossWeightTolerance'];
  readonly reasons: readonly { readonly code: string; readonly label: string }[];
}

/** Every pack topic this module reads, by the topic's file name in a pack. */
export const purchasingPackTopics = {
  'package-weight': packageWeightPackSchema,
};
