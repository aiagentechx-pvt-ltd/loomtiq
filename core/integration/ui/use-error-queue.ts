import { useCallback, useRef, useState } from 'react';
import { usePagedLoad } from '@loomtiq/ui/form';
import type { IntegrationApi } from './integration-api';

const NOTHING_PICKED: ReadonlySet<string> = new Set();

/** The error queue of one connection, or of all, with the documents a person picked in it. */
export function useErrorQueue(
  api: Pick<IntegrationApi, 'deliveries'>,
  connectionId: string | undefined,
) {
  const [openCount, setOpenCount] = useState(0);
  const latestRead = useRef(0);
  const [pickedIds, setPickedIds] = useState(NOTHING_PICKED);
  const fetchPage = useCallback(
    async (pageToken: string | undefined) => {
      latestRead.current += 1;
      const thisRead = latestRead.current;
      const page = await api.deliveries({ connectionId, pageToken });
      if (thisRead === latestRead.current) {
        setOpenCount(page.openCount);
      }
      return page;
    },
    [api, connectionId],
  );
  const { state, loadMore, retry } = usePagedLoad(fetchPage);
  const rows = state.kind === 'ready' ? state.rows : [];

  return {
    state,
    loadMore,
    reload: retry,
    /** Null while the queue is not shown. */
    openCount: state.kind === 'ready' ? openCount : null,
    /** Only rows on screen: what a person cannot see is never sent. */
    picked: rows.filter(({ deliveryId }) => pickedIds.has(deliveryId)),
    pick: (deliveryId: string, isPicked: boolean) => {
      setPickedIds((now) => {
        const others = [...now].filter((picked) => picked !== deliveryId);
        return new Set(isPicked ? [...others, deliveryId] : others);
      });
    },
    clearPicked: () => setPickedIds(NOTHING_PICKED),
  };
}

export type ErrorQueueState = ReturnType<typeof useErrorQueue>;
