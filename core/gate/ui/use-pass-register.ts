import { useCallback, useEffect, useState } from 'react';
import { inventoryReadLimits } from '@loomtiq/contracts';
import { usePagedLoad } from '@loomtiq/ui/form';
import type { GateApi } from './gate-api';
import { directionOfTab, type PassRegisterFilter } from './pass-register-filter';

export type PassRegisterApi = Pick<GateApi, 'passRegister'>;

/** How long typing in the search field must pause before the register is asked for. */
const SEARCH_PAUSE_MS = 300;

/** The text as the server takes it: without the spaces around it, and no longer than it allows. */
function searchToSend(search: string): string {
  return search.trim().slice(0, inventoryReadLimits.searchLengthMax);
}

/** The search text once typing has paused. */
function useSettledSearch(search: string): string {
  const [settled, setSettled] = useState(searchToSend(search));
  useEffect(() => {
    const timer = setTimeout(() => {
      setSettled(searchToSend(search));
    }, SEARCH_PAUSE_MS);
    return () => {
      clearTimeout(timer);
    };
  }, [search]);
  return settled;
}

/**
 * The two reads of the screen. The list is the tab's own, searched on the server. The tiles count
 * today's passes on the newest page of both directions, whatever the tab and the search are.
 */
export function usePassRegister(api: PassRegisterApi, { tab, search }: PassRegisterFilter) {
  const settledSearch = useSettledSearch(search);
  const readList = useCallback(
    (pageToken: string | undefined) =>
      api.passRegister({
        direction: directionOfTab(tab),
        search: settledSearch === '' ? undefined : settledSearch,
        pageToken,
      }),
    [api, tab, settledSearch],
  );
  const readNewest = useCallback(
    () => api.passRegister({ pageSize: inventoryReadLimits.pageSizeMax }),
    [api],
  );
  const list = usePagedLoad(readList);
  const newest = usePagedLoad(readNewest);
  return { list, newest };
}
