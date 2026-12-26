import { z } from 'zod';
import { packCodeSchema } from '../pack/defects-pack';

/** The most defects of one class a lot may have, and the count from which it fails. Strict, so a misspelt number is refused. */
const classNumbersSchema = z.strictObject({
  accept: z.number().int().min(0),
  reject: z.number().int().min(1),
});

/** The parameters of the `acceptance_count` scoring method: the two numbers of each severity class. */
export const acceptanceCountParamsSchema = z.object({
  classes: z.record(packCodeSchema, classNumbersSchema).superRefine((classes, ctx) => {
    if (Object.keys(classes).length === 0) {
      ctx.addIssue({
        code: 'custom',
        message: 'List at least one severity class with its numbers.',
      });
    }
    for (const [classCode, { accept, reject }] of Object.entries(classes)) {
      if (accept >= reject) {
        ctx.addIssue({
          code: 'custom',
          path: [classCode, 'accept'],
          message: `The accept number ${accept} of class "${classCode}" is not below its reject number ${reject}.`,
        });
      }
    }
  }),
});

export type AcceptanceCountParams = z.infer<typeof acceptanceCountParamsSchema>;
export type ClassNumbers = z.infer<typeof classNumbersSchema>;
