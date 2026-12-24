import type { UnitOption } from '@loomtiq/contracts';
import type { MappingScreenProps } from '@loomtiq/integration/ui';
import { usePagedLoad } from '@loomtiq/ui/form';
import { readUnitPage } from '../unit-lookup';

/** Every active unit of the catalogue, of all its pages, by name: the list shows no codes. */
async function readAllUnits() {
  const rows: UnitOption[] = [];
  let page = 1;
  let hasMore = true;
  while (hasMore) {
    const units = await readUnitPage({ page });
    rows.push(...units.rows);
    // An empty page ends the read, also when units were closed meanwhile and the total is not reached.
    hasMore = units.rows.length > 0 && rows.length < units.total;
    page += 1;
  }
  rows.sort((first, second) => first.name.localeCompare(second.name));
  return { rows, nextPageToken: null };
}

/** The units to choose from on the mapping page. Until they are read there are none. */
export function useUnits(): Pick<MappingScreenProps, 'units' | 'unitsFailed'> {
  const { state, retry } = usePagedLoad(readAllUnits);
  return {
    units:
      state.kind === 'ready'
        ? state.rows.map(({ code, name }) => ({ value: code, label: name }))
        : [],
    unitsFailed: state.kind === 'failed' ? { onRetry: retry } : undefined,
  };
}
