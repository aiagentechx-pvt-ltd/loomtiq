import {
  samplingPercentageSchema,
  type InspectionStandard,
  type SamplingNumbers,
  type SamplingPlan,
} from '@loomtiq/contracts';
import { permissionKey } from '@loomtiq/auth';
import { samplingPlanEdit, settableSamplingNumbers, type QualityPorts } from '@loomtiq/quality';
import {
  defineGroup,
  resolveSettings,
  TENANT_LEVEL,
  type FieldProblem,
  type GroupDefinition,
  type SettingsDeps,
  type ValueToCheck,
} from '@loomtiq/settings';
import { z } from 'zod';
import type { ResolvedQualityPack } from '../modules/quality-pack';

export const SAMPLING_NUMBERS_GROUP = 'inspection_sampling_numbers';
/** All numbers of a plan are one value: they are only right together, and change on one date. */
export const NUMBERS_ATTRIBUTE = 'numbers';

const SWITCH_ON = '1';
const SWITCH_OFF = '0';

const storedCount = z
  .string()
  .regex(/^[1-9][0-9]*$/, 'This is a whole number from 1.')
  .transform(Number)
  .pipe(z.number().int());

const storedSwitch = z
  .enum([SWITCH_ON, SWITCH_OFF], { error: 'This is 1 for yes or 0 for no.' })
  .transform((stored) => stored === SWITCH_ON);

/** The setting holds decimal strings only, so a count and the switch are kept as text. */
const storedNumbersSchema = z.strictObject({
  percentage: samplingPercentageSchema.optional(),
  minimum: storedCount.optional(),
  maximum: storedCount.optional(),
  fixed_count: storedCount.optional(),
  raised_percentage: samplingPercentageSchema.optional(),
  flagged_units: storedSwitch.optional(),
});

type StoredNumbers = z.input<typeof storedNumbersSchema>;

function numbersFrom(stored: z.output<typeof storedNumbersSchema>): SamplingNumbers {
  const {
    fixed_count: fixedCount,
    raised_percentage: raisedPercentage,
    flagged_units: flaggedUnitsJoin,
    ...sameName
  } = stored;
  return { ...sameName, fixedCount, raisedPercentage, flaggedUnitsJoin };
}

/** The numbers as the contract writes them, from the value of the setting. */
export function readStoredNumbers(value: unknown): SamplingNumbers {
  return numbersFrom(storedNumbersSchema.parse(value));
}

/** The value of the setting for these numbers. A number left out is not stored. */
export function toStoredNumbers(numbers: SamplingNumbers): StoredNumbers {
  const { percentage, minimum, maximum, fixedCount, raisedPercentage, flaggedUnitsJoin } = numbers;
  return {
    ...(percentage !== undefined && { percentage }),
    ...(minimum !== undefined && { minimum: String(minimum) }),
    ...(maximum !== undefined && { maximum: String(maximum) }),
    ...(fixedCount !== undefined && { fixed_count: String(fixedCount) }),
    ...(raisedPercentage !== undefined && { raised_percentage: raisedPercentage }),
    ...(flaggedUnitsJoin !== undefined && {
      flagged_units: flaggedUnitsJoin ? SWITCH_ON : SWITCH_OFF,
    }),
  };
}

/** A pack standard with a sampling plan, whose numbers a tenant may set. */
export interface StandardWithPlan {
  readonly standard: InspectionStandard;
  readonly plan: SamplingPlan;
}

export function selectStandardsWithPlan(
  standards: ResolvedQualityPack['standards'],
): readonly StandardWithPlan[] {
  return standards.flatMap(({ standard }) =>
    standard.sampling ? [{ standard, plan: standard.sampling }] : [],
  );
}

function refusalsOf(
  standards: readonly StandardWithPlan[],
  { subject: standardCode, value }: ValueToCheck,
): readonly FieldProblem[] {
  const chosen = standards.find(({ standard }) => standard.code === standardCode);
  if (!chosen) {
    return [
      {
        field: 'subject',
        message: `No standard with a sampling plan has the code ${standardCode}.`,
      },
    ];
  }
  const stored = storedNumbersSchema.safeParse(value);
  if (!stored.success) {
    return stored.error.issues.map(({ path, message }) => ({
      field: [NUMBERS_ATTRIBUTE, ...path].join('.'),
      message,
    }));
  }
  // A problem with the plan has the contract's name, which the typed route shows at its own field.
  // The general settings route therefore gets `fixedCount` for a stored `fixed_count`.
  return settableSamplingNumbers
    .problemsWith(chosen.plan, numbersFrom(stored.data))
    .map(({ number, message }) => ({ field: `${NUMBERS_ATTRIBUTE}.${number}`, message }));
}

/** The sampling numbers a tenant sets per standard, for the whole tenant. Unset means the pack's (ADR-0026). */
export function samplingNumbersGroup(standards: readonly StandardWithPlan[]): GroupDefinition {
  return defineGroup({
    key: SAMPLING_NUMBERS_GROUP,
    labelKey: 'settings.samplingNumbers',
    subject: { kind: 'inspection_standard', labelKey: 'settings.subject.inspectionStandard' },
    editPermission: permissionKey(samplingPlanEdit),
    attributes: {
      [NUMBERS_ATTRIBUTE]: {
        kind: 'decimals',
        names: Object.keys(storedNumbersSchema.shape),
        default: {},
        labelKey: 'settings.samplingNumbers.numbers',
        levels: [TENANT_LEVEL],
      },
    },
    refuse: (input) => refusalsOf(standards, input),
  });
}

/** Gives quality the sampling numbers that apply at a branch on its business date. */
export function tenantSamplingPort(
  settings: SettingsDeps,
): NonNullable<QualityPorts['tenantSampling']> {
  return async (tx, { tenantId, branchId, standardCode, at }) => {
    const values = await resolveSettings(tx, settings, {
      tenantId,
      group: SAMPLING_NUMBERS_GROUP,
      unitId: branchId,
      subject: standardCode,
      at,
    });
    return readStoredNumbers(values[NUMBERS_ATTRIBUTE]);
  };
}
