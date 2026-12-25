import type { MappingScreenProps } from '@loomtiq/integration/ui';
import { useUnitCatalogue } from '../unit-lookup';

/** The units to choose from on the mapping page. Until they are read there are none. */
export function useUnits(): Pick<MappingScreenProps, 'units' | 'unitsFailed'> {
  const { state, retry } = useUnitCatalogue();
  return {
    units:
      state.kind === 'ready'
        ? state.rows.map(({ code, name }) => ({ value: code, label: name }))
        : [],
    unitsFailed: state.kind === 'failed' ? { onRetry: retry } : undefined,
  };
}
