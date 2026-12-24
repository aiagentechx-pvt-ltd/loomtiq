import { z } from 'zod';
import type { InspectionStandard } from '@loomtiq/contracts';
import { permissionKey } from '@loomtiq/auth';
import {
  standardLimitEdit,
  type QualityPorts,
  type ScoringLimits,
  type ScoringParameters,
  type ScoringRegistry,
  type SettableLimits,
} from '@loomtiq/quality';
import {
  defineGroup,
  resolveSettings,
  TENANT_LEVEL,
  type FieldProblem,
  type GroupDefinition,
  type SettingsDeps,
  type ValueToCheck,
} from '@loomtiq/settings';
import type { ResolvedQualityPack } from '../modules/pack-source';

export const STANDARD_LIMITS_GROUP = 'inspection_standard_limits';
/** All limits of a standard are one value: they are only right together. */
export const LIMITS_ATTRIBUTE = 'limits';

const settingValueSchema: z.ZodType<ScoringLimits> = z.record(z.string(), z.string());

/** A pack standard whose scoring method lets a tenant set limits. */
export interface StandardWithLimits {
  readonly standard: InspectionStandard;
  readonly parameters: ScoringParameters;
  readonly settableLimits: SettableLimits;
}

export function selectStandardsWithLimits(
  standards: ResolvedQualityPack['standards'],
  scoringMethods: ScoringRegistry,
): readonly StandardWithLimits[] {
  return standards.flatMap(({ standard, parameters }) => {
    const { settableLimits } = scoringMethods.get(standard.scoringMethodKey);
    return settableLimits ? [{ standard, parameters, settableLimits }] : [];
  });
}

/** What is wrong with these limits for the standard, each at the field of its limit. */
export function limitProblemsOf(
  { parameters, settableLimits }: StandardWithLimits,
  limits: ScoringLimits,
): readonly FieldProblem[] {
  return settableLimits
    .problemsWith(parameters, limits)
    .map(({ limitCode, message }) => ({ field: `limits.${limitCode}`, message }));
}

function refusalsOf(
  standards: readonly StandardWithLimits[],
  { subject: standardCode, value }: ValueToCheck,
): readonly FieldProblem[] {
  const chosen = standards.find(({ standard }) => standard.code === standardCode);
  return chosen
    ? limitProblemsOf(chosen, settingValueSchema.parse(value))
    : [{ field: 'subject', message: `No standard with limits has the code ${standardCode}.` }];
}

/** The point limits a tenant sets per standard, for the whole tenant. Unset means the pack's (ADR-0026). */
export function standardLimitsGroup(standards: readonly StandardWithLimits[]): GroupDefinition {
  const limitCodes = standards.flatMap(({ parameters, settableLimits }) =>
    Object.keys(settableLimits.read(parameters)),
  );
  return defineGroup({
    key: STANDARD_LIMITS_GROUP,
    labelKey: 'settings.standardLimits',
    subject: { kind: 'inspection_standard', labelKey: 'settings.subject.inspectionStandard' },
    editPermission: permissionKey(standardLimitEdit),
    attributes: {
      [LIMITS_ATTRIBUTE]: {
        kind: 'decimals',
        names: [...new Set(limitCodes)],
        default: {},
        labelKey: 'settings.standardLimits.limits',
        levels: [TENANT_LEVEL],
      },
    },
    refuse: (input) => refusalsOf(standards, input),
  });
}

/** Gives quality the limits that apply at a branch on its business date. */
export function tenantLimitsPort(
  settings: SettingsDeps,
): NonNullable<QualityPorts['tenantLimits']> {
  return async (tx, { tenantId, branchId, standardCode, at }) => {
    const values = await resolveSettings(tx, settings, {
      tenantId,
      group: STANDARD_LIMITS_GROUP,
      unitId: branchId,
      subject: standardCode,
      at,
    });
    return settingValueSchema.parse(values[LIMITS_ATTRIBUTE]);
  };
}
