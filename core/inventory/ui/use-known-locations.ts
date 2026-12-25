import { useEffect, useState } from 'react';
import type { StockLine } from '@loomtiq/contracts';
import type { PagedState } from '@loomtiq/ui/form';

export interface KnownLocation {
  id: string;
  /** The code, or the full path where only that is known. */
  name: string;
}

/**
 * The read contract has no location list, so the location filter offers every location seen in
 * the pages loaded so far, after the one the page opened on. A filtered page never removes an option.
 */
export function useKnownLocations(
  state: PagedState<StockLine>,
  openedOn: KnownLocation | undefined,
): { value: string; label: string }[] {
  const [namesById, setNamesById] = useState<ReadonlyMap<string, string>>(
    () => new Map(openedOn ? [[openedOn.id, openedOn.name]] : []),
  );

  useEffect(() => {
    if (state.kind !== 'ready') {
      return;
    }
    setNamesById((previous) => {
      const next = new Map(previous);
      for (const line of state.rows) {
        next.set(line.location.id, line.location.code);
      }
      return next;
    });
  }, [state]);

  return [...namesById]
    .map(([value, label]) => ({ value, label }))
    .sort((left, right) => left.label.localeCompare(right.label));
}
