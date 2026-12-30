import { quantitySchema, samplingPlanSchema } from '@loomtiq/contracts';
import { z } from 'zod';
import { canonicalParams } from '../scoring/canonical-params';
import { convertsTo } from '../scoring/characteristic-figure';
import {
  characteristicLimitsKey,
  characteristicLimitsLotMeasures,
} from '../scoring/characteristic-limits-method';
import {
  characteristicLimitsParamsSchema,
  type CharacteristicLimitsParams,
} from '../scoring/characteristic-limits-params';
import type { JsonValue } from '../scoring/method';
import { packCodeSchema, packMessageKeySchema } from './defects-pack';
import { addRepeatedCodeIssues } from './repeated-codes';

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
  /** The inventory attribute this characteristic's measurement is written to. */
  attributeCode: packCodeSchema.optional(),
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
  /** The measure of a lot that suppliers are compared by. Without it they are compared by lots alone. */
  headlineMeasureCode: packCodeSchema.exactOptional(),
  scoringMethodKey: packCodeSchema,
  parameters: z.record(z.string(), jsonValueSchema),
  /** How many units of a lot are inspected, and which. Without it an inspector may inspect all. */
  sampling: samplingPlanSchema.optional(),
});

type PackStandard = z.infer<typeof standardSchema>;

/** Inventory refuses a command that names an attribute twice, so two links to one would stop every decision. */
function addRepeatedAttributeIssues(
  standard: PackStandard,
  index: number,
  ctx: z.RefinementCtx,
): void {
  const linkedCodes = new Set<string>();
  standard.characteristics.forEach(({ attributeCode }, characteristicIndex) => {
    if (attributeCode === undefined) {
      return;
    }
    if (linkedCodes.has(attributeCode)) {
      ctx.addIssue({
        code: 'custom',
        path: ['standards', index, 'characteristics', characteristicIndex, 'attributeCode'],
        message: `Standard "${standard.code}" links attribute "${attributeCode}" to more than one characteristic.`,
      });
    }
    linkedCodes.add(attributeCode);
  });
}

function addParameterIssue(standard: PackStandard, index: number, ctx: z.RefinementCtx): void {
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

/** A problem inside one standard; its path starts at the standard. */
interface StandardProblem {
  readonly path: string[];
  readonly message: string;
}

function unfitLimitProblems(
  standard: PackStandard,
  limits: CharacteristicLimitsParams['characteristics'],
): StandardProblem[] {
  const listedUnits = new Map(standard.characteristics.map(({ code, unit }) => [code, unit]));
  return Object.entries(limits).flatMap(([code, { unit: limitUnit }]) => {
    const path = ['parameters', 'characteristics', code];
    const listedUnit = listedUnits.get(code);
    if (listedUnit === undefined) {
      const message = `Standard "${standard.code}" sets limits for characteristic "${code}", which it does not list.`;
      return [{ path, message }];
    }
    if (!convertsTo(listedUnit, limitUnit)) {
      const message = `Standard "${standard.code}" measures "${code}" in ${listedUnit}, which does not convert to ${limitUnit}, the unit of its limits.`;
      return [{ path: [...path, 'unit'], message }];
    }
    return [];
  });
}

function addHeadlineMeasureIssue(
  { code, measures, headlineMeasureCode, characteristics, scoringMethodKey }: PackStandard,
  index: number,
  ctx: z.RefinementCtx,
): void {
  if (
    headlineMeasureCode !== undefined &&
    !measures.some((measure) => measure.code === headlineMeasureCode)
  ) {
    ctx.addIssue({
      code: 'custom',
      path: ['standards', index, 'headlineMeasureCode'],
      message: `Standard "${code}" names "${headlineMeasureCode}" as its headline measure, which it does not list.`,
    });
  }
  if (
    scoringMethodKey === characteristicLimitsKey &&
    characteristics.some((characteristic) => characteristic.code === headlineMeasureCode)
  ) {
    ctx.addIssue({
      code: 'custom',
      path: ['standards', index, 'headlineMeasureCode'],
      message: `Standard "${code}" names the characteristic "${headlineMeasureCode}" as its headline measure. Its method gives a lot that figure only when a unit is outside the limits, so the mean would leave out the good lots.`,
    });
  }
}

function missingMeasureProblems(
  standard: PackStandard,
  returnedCodes: readonly string[],
): StandardProblem[] {
  const listedCodes = new Set(standard.measures.map((measure) => measure.code));
  return returnedCodes
    .filter((code) => !listedCodes.has(code))
    .map((code) => ({
      path: ['measures'],
      message: `Standard "${standard.code}" does not list measure "${code}", which ${characteristicLimitsKey} returns.`,
    }));
}

/** Parameters that fail the method's own schema are left to the host, which reports them. */
function addCharacteristicLimitsIssues(
  standard: PackStandard,
  index: number,
  ctx: z.RefinementCtx,
): void {
  if (standard.scoringMethodKey !== characteristicLimitsKey) {
    return;
  }
  const parameters = characteristicLimitsParamsSchema.safeParse(standard.parameters);
  if (!parameters.success) {
    return;
  }
  const limits = parameters.data.characteristics;
  const returnedCodes = [...Object.keys(limits), ...Object.values(characteristicLimitsLotMeasures)];
  const problems = [
    ...unfitLimitProblems(standard, limits),
    ...missingMeasureProblems(standard, returnedCodes),
  ];
  problems.forEach(({ path, message }) => {
    ctx.addIssue({ code: 'custom', path: ['standards', index, ...path], message });
  });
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
      addRepeatedAttributeIssues(standard, index, ctx);
      addHeadlineMeasureIssue(standard, index, ctx);
      addParameterIssue(standard, index, ctx);
      addCharacteristicLimitsIssues(standard, index, ctx);
    });
  });

export type StandardsPack = z.infer<typeof standardsPackSchema>;
