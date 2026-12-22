import { useEffect, useState } from 'react';
import { placeRuleLimits, type PutAwayQueueRow, type PutAwaySuggestion } from '@loomtiq/contracts';
import type { PlaceRuleApi } from './http-place-rule-api';

/** What the screen knows of the suggestions: one entry per pallet asked, null when none came back. */
export interface PutAwaySuggestions {
  byUnitId: ReadonlyMap<string, PutAwaySuggestion | null>;
  /** The last read failed; the pallets without an entry stay without one. */
  failed: boolean;
}

/** The pallets of the released rows: only they are put away to a suggested place. */
function unitIdsOf(rows: readonly PutAwayQueueRow[]): string[] {
  return rows.flatMap((row) =>
    row.kind === 'handling_unit' && row.bucket === 'released' ? [row.handlingUnit.id] : [],
  );
}

/**
 * Reads the suggested place of the pallets loaded, once per page and never per row: only the
 * pallets not yet asked are sent, at most the contract's limit in one call. `api` is optional; without
 * it nothing is read and the result is null.
 */
export function usePutAwaySuggestions(
  api: Pick<PlaceRuleApi, 'suggest'> | undefined,
  rows: readonly PutAwayQueueRow[] | null,
): PutAwaySuggestions | null {
  const [byUnitId, setByUnitId] = useState<ReadonlyMap<string, PutAwaySuggestion | null>>(
    new Map(),
  );
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    if (api === undefined || rows === null || failed) {
      return;
    }
    const unasked = unitIdsOf(rows)
      .filter((unitId) => !byUnitId.has(unitId))
      .slice(0, placeRuleLimits.suggestionUnitsMax);
    if (unasked.length === 0) {
      return;
    }
    let isCurrent = true;
    api.suggest({ handlingUnitIds: unasked, without: [] }).then(
      (suggestions) => {
        if (!isCurrent) return;
        setByUnitId((before) => {
          const next = new Map(before);
          for (const unitId of unasked) {
            next.set(unitId, null);
          }
          for (const suggestion of suggestions) {
            next.set(suggestion.handlingUnitId, suggestion);
          }
          return next;
        });
      },
      () => {
        if (isCurrent) setFailed(true);
      },
    );
    return () => {
      isCurrent = false;
    };
  }, [api, rows, byUnitId, failed]);
  return api === undefined ? null : { byUnitId, failed };
}
