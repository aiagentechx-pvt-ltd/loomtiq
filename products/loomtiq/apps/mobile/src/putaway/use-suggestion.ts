import { useCallback, useEffect, useState } from 'react';
import {
  placeRuleLimits,
  placeRulePaths,
  putAwaySuggestionSchema,
  type PutAwaySuggestion,
} from '@loomtiq/contracts';
import type { Reachability } from '@loomtiq/mobile-kit';
import { z } from 'zod';
import { useFieldApi } from '../api/field-api-context';

type SuggestedPlace = NonNullable<PutAwaySuggestion['place']>;
type NoPlaceReason = NonNullable<PutAwaySuggestion['noPlace']>;

/** The suggestion for one unit: being read, a place, none to offer (and why), or not readable. */
export type SuggestionLoad =
  | { kind: 'loading' }
  | { kind: 'place'; place: SuggestedPlace }
  | { kind: 'noPlace'; reason: NoPlaceReason }
  | { kind: 'failed' };

const suggestionListSchema = z.array(putAwaySuggestionSchema);

function suggestionPath(unitId: string, without: readonly string[]): string {
  const skipped = without.length === 0 ? '' : `&without=${without.join(',')}`;
  return `${placeRulePaths.suggestions}?handlingUnitIds=${unitId}${skipped}`;
}

/**
 * The place the server suggests for a unit. It is not read offline, and read again when the
 * connection returns. `another` asks again without the places already turned down; an older
 * read's late answer is dropped.
 */
export function useSuggestion(unitId: string, connection: Reachability) {
  const api = useFieldApi();
  const [load, setLoad] = useState<SuggestionLoad>({ kind: 'loading' });
  const [without, setWithout] = useState<readonly string[]>([]);
  const offline = connection === 'offline';
  useEffect(() => {
    if (offline) return undefined;
    let current = true;
    api.read(suggestionPath(unitId, without), suggestionListSchema).then(
      (suggestions) => {
        if (!current) return;
        const mine = suggestions.find((suggestion) => suggestion.handlingUnitId === unitId);
        if (mine?.place) setLoad({ kind: 'place', place: mine.place });
        else if (mine?.noPlace) setLoad({ kind: 'noPlace', reason: mine.noPlace });
        else setLoad({ kind: 'failed' });
      },
      () => {
        if (current) setLoad({ kind: 'failed' });
      },
    );
    return () => {
      current = false;
    };
  }, [api, unitId, without, offline]);

  const another = useCallback((turnedDown: string) => {
    setLoad({ kind: 'loading' });
    setWithout((before) => [...before, turnedDown].slice(-placeRuleLimits.withoutMax));
  }, []);
  return { load, offline, another };
}

export type SuggestionState = ReturnType<typeof useSuggestion>;
