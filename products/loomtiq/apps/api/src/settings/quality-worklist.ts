import { z } from 'zod';
import type { AppDatabase } from '@loomtiq/db';
import {
  defineGroup,
  resolveSettings,
  TENANT_LEVEL,
  type FieldProblem,
  type SettingsDeps,
  type ValueToCheck,
} from '@loomtiq/settings';
import {
  withScopedTransaction,
  type ScopeResolver,
  type VerifiedAuthContext,
} from '@loomtiq/tenancy';

const QUALITY_WORKLIST_GROUP = 'quality_worklist';
const WINDOW_ATTRIBUTE = 'turnaround_window_days';
/** Days the median turnaround covers when the tenant has set nothing. */
export const DEFAULT_TURNAROUND_WINDOW_DAYS = 30;
const MIN_TURNAROUND_WINDOW_DAYS = 1;
const MAX_TURNAROUND_WINDOW_DAYS = 365;

const windowDaysSchema = z.number().int();

/** The group checks the range itself: the settings' own range check would not name the setting. */
function refusalsOf({ value }: ValueToCheck): readonly FieldProblem[] {
  const days = windowDaysSchema.parse(value);
  if (days >= MIN_TURNAROUND_WINDOW_DAYS && days <= MAX_TURNAROUND_WINDOW_DAYS) {
    return [];
  }
  return [
    {
      field: WINDOW_ATTRIBUTE,
      message: `The median turnaround covers ${MIN_TURNAROUND_WINDOW_DAYS} to ${MAX_TURNAROUND_WINDOW_DAYS} days, not ${days}.`,
    },
  ];
}

/** How many days back the worklist summary takes first decisions for the median turnaround. */
export const qualityWorklistGroup = defineGroup({
  key: QUALITY_WORKLIST_GROUP,
  labelKey: 'settings.qualityWorklist',
  attributes: {
    [WINDOW_ATTRIBUTE]: {
      kind: 'integer',
      default: DEFAULT_TURNAROUND_WINDOW_DAYS,
      labelKey: 'settings.qualityWorklist.turnaroundWindowDays',
      levels: [TENANT_LEVEL],
    },
  },
  refuse: refusalsOf,
});

const windowValuesSchema = z.object({
  [WINDOW_ATTRIBUTE]: windowDaysSchema,
});

/**
 * Gives quality the tenant's turnaround window at a branch. The summary asks before its own
 * transaction opens, so this read opens one of its own as the signed-in caller.
 */
export function turnaroundWindowPort(
  env: {
    readonly db: AppDatabase;
    readonly resolver: ScopeResolver;
    readonly settings: SettingsDeps;
  },
  signedInAuth: () => VerifiedAuthContext | null,
): (branchId: string) => Promise<number> {
  return async (branchId) => {
    const auth = signedInAuth();
    if (!auth) {
      throw new Error(
        `No signed-in caller to read the turnaround window of branch ${branchId} as.`,
      );
    }
    return withScopedTransaction(env.db, auth, env.resolver, async (tx) => {
      const values = windowValuesSchema.parse(
        await resolveSettings(tx, env.settings, {
          tenantId: auth.tenantId,
          group: QUALITY_WORKLIST_GROUP,
          unitId: branchId,
          at: new Date(),
        }),
      );
      return values[WINDOW_ATTRIBUTE];
    });
  };
}
