import { useCallback, useRef, useState } from 'react';
import {
  inventoryReadLimits,
  type PutAwayBucket,
  type PutAwayQueuePage,
  type PutAwayQueueRow,
} from '@loomtiq/contracts';
import { usePagedLoad, type PagedState } from '@loomtiq/ui/form';
import type { InventoryReadApi } from './inventory-read-api';

/** Pages through the received pallets of one tab; the rows per tab come with every page. */
export function usePutAwayQueue(api: InventoryReadApi): {
  bucket: PutAwayBucket;
  selectBucket: (bucket: PutAwayBucket) => void;
  state: PagedState<PutAwayQueueRow>;
  /** Null until the first page has arrived. */
  counts: PutAwayQueuePage['counts'] | null;
  loadMore: () => void;
  reload: () => void;
} {
  const [bucket, selectBucket] = useState<PutAwayBucket>('released');
  const [counts, setCounts] = useState<PutAwayQueuePage['counts'] | null>(null);
  /** Numbers the first-page reads, so a late reply of an older one never sets the counts. */
  const firstPageTicket = useRef(0);
  const fetchPage = useCallback(
    async (pageToken: string | undefined) => {
      const ticket = pageToken === undefined ? (firstPageTicket.current += 1) : null;
      const page = await api.putAwayQueue({
        bucket,
        pageSize: inventoryReadLimits.pageSizeDefault,
        ...(pageToken === undefined ? {} : { pageToken }),
      });
      if (ticket !== null && ticket === firstPageTicket.current) {
        setCounts(page.counts);
      }
      return page;
    },
    [api, bucket],
  );
  const { state, loadMore, retry } = usePagedLoad(fetchPage);
  return { bucket, selectBucket, state, counts, loadMore, reload: retry };
}
