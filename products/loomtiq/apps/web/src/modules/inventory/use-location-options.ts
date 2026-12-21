import { useEffect, useState } from 'react';
import { inventoryReadLimits } from '@loomtiq/contracts';
import type { SelectOption } from '@loomtiq/ui/form';
import { listLocations } from '@loomtiq/inventory/ui';

export type LocationOptions =
  | { kind: 'loading' }
  | { kind: 'failed' }
  | { kind: 'ready'; options: readonly SelectOption<string>[] };

/** The branch's locations of one type, as choices for a select. */
export function useLocationOptions(type: string): LocationOptions {
  const [state, setState] = useState<LocationOptions>({ kind: 'loading' });

  useEffect(() => {
    let cancelled = false;
    listLocations(fetch, { type, pageSize: inventoryReadLimits.pageSizeMax }).then(
      (list) => {
        if (!cancelled) {
          setState({
            kind: 'ready',
            options: list.rows.map((row) => ({ value: row.id, label: row.code })),
          });
        }
      },
      () => {
        if (!cancelled) {
          setState({ kind: 'failed' });
        }
      },
    );
    return () => {
      cancelled = true;
    };
  }, [type]);

  return state;
}
