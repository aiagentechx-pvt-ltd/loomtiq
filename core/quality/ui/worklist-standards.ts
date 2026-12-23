import { useCallback } from 'react';
import { useLoaded } from '@loomtiq/ui/form';
import type { QualityInspectionApi } from './quality-inspection-api';

/** One standard the worklist can filter by. */
export interface StandardChoice {
  code: string;
  label: string;
}

/** What the filter row shows: the chips to offer, and whether the setup read failed. */
export interface StandardChoices {
  choices: readonly StandardChoice[];
  failed: boolean;
}

const noStandardChoices: StandardChoices = { choices: [], failed: false };

/**
 * The standards the pack lists, read once, for the filter chips. Without a setup read there are
 * no chips and no request; while it loads there are none yet; when it fails the worklist still
 * works and the filter row says the standards could not be loaded.
 */
export function useStandardChoices(
  api: Pick<QualityInspectionApi, 'setup'> | undefined,
): StandardChoices {
  const load = useCallback(
    async (): Promise<readonly StandardChoice[]> =>
      api === undefined
        ? []
        : (await api.setup()).standards.map(({ code, label }) => ({ code, label })),
    [api],
  );
  const loaded = useLoaded(load);
  if (api === undefined || loaded.kind === 'loading') {
    return noStandardChoices;
  }
  return loaded.kind === 'failed'
    ? { choices: [], failed: true }
    : { choices: loaded.value, failed: false };
}
