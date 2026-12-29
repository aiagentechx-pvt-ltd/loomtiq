import { z } from 'zod';
import type { AppDatabase } from '@loomtiq/db';
import { defineGroup, resolveSettings, TENANT_LEVEL, type SettingsDeps } from '@loomtiq/settings';
import {
  withScopedTransaction,
  type ScopeResolver,
  type VerifiedAuthContext,
} from '@loomtiq/tenancy';

export const QUALITY_WORKLIST_GROUP = 'quality_worklist';
const WINDOW_ATTRIBUTE = 'turnaround_window_days';
/** Days the median turnaround covers when the tenant has set nothing. */
export const DEFAULT_TURNAROUND_WINDOW_DAYS = 30;
const MIN_TURNAROUND_WINDOW_DAYS = 1;
const MAX_TURNAROUND_WINDOW_DAYS = 365;

/** How many days back the worklist summary takes first decisions for the median turnaround. */
export const qualityWorklistGroup = defineGroup({
  key: QUALITY_WORKLIST_GROUP,
  labelKey: 'settings.qualityWorklist',
  attributes: {
    [WINDOW_ATTRIBUTE]: {
      kind: 'integer',
      default: DEFAULT_TURNAROUND_WINDOW_DAYS,
      min: MIN_TURNAROUND_WINDOW_DAYS,
      max: MAX_TURNAROUND_WINDOW_DAYS,
      labelKey: 'settings.qualityWorklist.turnaroundWindowDays',
      levels: [TENANT_LEVEL],
    },
  },
});

const windowValuesSchema = z.object({
  [WINDOW_ATTRIBUTE]: z.number().int(),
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
