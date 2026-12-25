import { quantitySchema } from '@loomtiq/contracts';
import { z } from 'zod';
import { canonicalParams } from '../scoring/canonical-params';
import type { JsonValue } from '../scoring/method';
import { packCodeSchema, packMessageKeySchema } from './defects-pack';

const jsonValueSchema: z.ZodType<JsonValue> = z.lazy(() =>
  z.union([
    z.string(),
    z.number(),
    z.boolean(),
    z.null(),
    z.array(jsonValueSchema),
    z.record(z.string(), jsonValueSchema),
  ]),
);

const characteristicSchema = z.object({
  code: packCodeSchema,
  labelKey: packMessageKeySchema,
  /** A unit code of the unit table, as the contract's characteristic has it (`MTR`, `INH`). */
  unit: quantitySchema.shape.unit,
  required: z.boolean(),
});

const measureSchema = z.object({
  code: packCodeSchema,
  labelKey: packMessageKeySchema,
  decimals: z.number().int().min(0).max(6),
});

const standardSchema = z.object({
  code: packCodeSchema,
  version: z.number().int().min(1),
  labelKey: packMessageKeySchema,
  unitLabelKey: packMessageKeySchema,
  isDefault: z.boolean(),
  minimumUnits: z.number().int().min(1, 'Minimum units is at least 1.'),
  characteristics: z.array(characteristicSchema).min(1),
  measures: z.array(measureSchema),
  scoringMethodKey: packCodeSchema,
  parameters: z.record(z.string(), jsonValueSchema),
});

/** Adds an issue at the `code` of each entry whose code an earlier entry has. `path` leads to the list. */
export function addRepeatedCodeIssues(
  codes: readonly string[],
  path: (string | number)[],
  ctx: z.RefinementCtx,
): void {
  const seenCodes = new Set<string>();
  codes.forEach((repeatCode, index) => {
    if (seenCodes.has(repeatCode)) {
      ctx.addIssue({
        code: 'custom',
        path: [...path, index, 'code'],
        message: `Code "${repeatCode}" is listed more than once.`,
      });
    }
    seenCodes.add(repeatCode);
  });
}

function addParameterIssue(
  standard: z.infer<typeof standardSchema>,
  index: number,
  ctx: z.RefinementCtx,
): void {
  try {
    canonicalParams(standard.parameters);
  } catch (error) {
    ctx.addIssue({
      code: 'custom',
      path: ['standards', index, 'parameters'],
      message: error instanceof Error ? error.message : String(error),
    });
  }
}

/** The pack topic `standards`: each standard with its scoring method and the method's parameters. */
export const standardsPackSchema = z
  .object({ standards: z.array(standardSchema).min(1, 'List at least one standard.') })
  .superRefine((pack, ctx) => {
    const defaultCount = pack.standards.filter((standard) => standard.isDefault).length;
    if (defaultCount !== 1) {
      ctx.addIssue({
        code: 'custom',
        path: ['standards'],
        message: `Exactly one standard must be the default; found ${defaultCount}.`,
      });
    }
    addRepeatedCodeIssues(
      pack.standards.map((standard) => standard.code),
      ['standards'],
      ctx,
    );
    pack.standards.forEach((standard, index) => {
      addRepeatedCodeIssues(
        standard.characteristics.map((characteristic) => characteristic.code),
        ['standards', index, 'characteristics'],
        ctx,
      );
      addRepeatedCodeIssues(
        standard.measures.map((measure) => measure.code),
        ['standards', index, 'measures'],
        ctx,
      );
      addParameterIssue(standard, index, ctx);
    });
  });

export type StandardsPack = z.infer<typeof standardsPackSchema>;
