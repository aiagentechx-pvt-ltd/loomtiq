import { useEffect, useState } from 'react';
import type { StockLine } from '@loomtiq/contracts';
import type { PagedState } from '@loomtiq/ui/form';

/**
 * The read contract has no location list, so the location filter offers every location seen in
 * the pages loaded so far. A filtered page never removes an option.
 */
export function useKnownLocations(state: PagedState<StockLine>): { value: string; label: string }[] {
  const [codesById, setCodesById] = useState<ReadonlyMap<string, string>>(new Map());

  useEffect(() => {
    if (state.kind !== 'ready') {
      return;
    }
    setCodesById((previous) => {
      const next = new Map(previous);
      for (const line of state.rows) {
        next.set(line.location.id, line.location.code);
      }
      return next;
    });
  }, [state]);

  return [...codesById]
    .map(([value, label]) => ({ value, label }))
    .sort((left, right) => left.label.localeCompare(right.label));
}
