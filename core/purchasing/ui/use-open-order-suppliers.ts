import { useCallback } from 'react';
import { usePagedLoad } from '@loomtiq/ui/form';
import type { PurchasingEntryApi } from './purchasing-read-api';

/** The suppliers with open order lines at the active branch. */
export function useOpenOrderSuppliers(api: Pick<PurchasingEntryApi, 'openOrderSuppliers'>) {
  const loadSuppliers = useCallback(
    async () => ({ rows: (await api.openOrderSuppliers()).rows, nextPageToken: null }),
    [api],
  );
  return usePagedLoad(loadSuppliers);
}
