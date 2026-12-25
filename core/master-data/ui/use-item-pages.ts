import { useState } from 'react';
import type { ItemDefinitions, ItemListPage, ItemListRow } from '@loomtiq/contracts';
import type { ListRequest, ListResponse } from '@loomtiq/ui/grid';
import type { ItemApi, ItemListRequest } from './item-api';
import { PageCursors } from './page-cursors';

interface ItemPages {
  /** Null until the first read answers. */
  definitions: ItemDefinitions | null;
  load: (request: ListRequest) => Promise<ListResponse<ItemListRow>>;
}

/** Answers the kit's list, which asks by page number, from an api that pages by the last code. */
export function useItemPages(
  api: ItemApi,
  { itemClass, incomplete }: Pick<ItemListRequest, 'itemClass' | 'incomplete'>,
): ItemPages {
  const [definitions, setDefinitions] = useState<ItemDefinitions | null>(null);
  const [cursors] = useState(() => new PageCursors());

  async function load(request: ListRequest): Promise<ListResponse<ItemListRow>> {
    // Read with the list, so that Try again reads both.
    if (!definitions) {
      setDefinitions(await api.definitions());
    }
    const { status, search, pageSize } = request;
    const filter = { status, search, itemClass, incomplete, pageSize };
    const filterKey = JSON.stringify(filter);
    const afterCode = cursors.cursorOf(filterKey, request.page);
    const page = await api.list({ ...filter, afterCode });
    cursors.remember(filterKey, request.page, page.nextAfterCode);
    return {
      rows: page.rows,
      total: incomplete ? itemsSeen(page, request) : page.counts[status],
      activeCount: page.counts.active,
      inactiveCount: page.counts.inactive,
    };
  }

  return { definitions, load };
}

/** The counts do not tell how many items are incomplete: the ones seen, and one if more follow. */
function itemsSeen(page: ItemListPage, { page: pageNumber, pageSize }: ListRequest): number {
  const seen = (pageNumber - 1) * pageSize + page.rows.length;
  return page.nextAfterCode === null ? seen : seen + 1;
}
