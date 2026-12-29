import type { SamplingTable } from '@loomtiq/contracts';
import { z } from 'zod';
import { packCodeSchema } from '../pack/defects-pack';
import type { ScoringParameters } from './method';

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

/** The parameters of a standard that is judged by a sampling table: a class may leave its numbers to the table. */
const tableParamsSchema = z.object({
  classes: z.record(packCodeSchema, classNumbersSchema.partial()),
});

type TableRow = SamplingTable['bands'][number];

/** The row of a sampling table counts a severity class that the parameters do not list. */
export class UnlistedClassError extends Error {
  constructor(readonly classCode: string) {
    super(
      `The parameters do not list severity class "${classCode}", which the sampling table counts.`,
    );
    this.name = 'UnlistedClassError';
  }
}

/**
 * The parameters with the accept and reject numbers of a table's row in place. A class the row does
 * not name keeps its own.
 */
export function withTableRow(
  parameters: ScoringParameters,
  { accept, reject }: Pick<TableRow, 'accept' | 'reject'>,
): ScoringParameters {
  const { classes } = tableParamsSchema.parse(parameters);
  const rowNumbers = Object.entries(accept).map(([classCode, acceptNumber]) => {
    if (!Object.hasOwn(classes, classCode)) {
      throw new UnlistedClassError(classCode);
    }
    return [classCode, { accept: acceptNumber, reject: reject[classCode] }];
  });
  const filled = acceptanceCountParamsSchema.parse({
    classes: { ...classes, ...Object.fromEntries(rowNumbers) },
  });
  return { ...parameters, ...filled };
}
