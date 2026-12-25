import { useMemo, useState } from 'react';
import type { ItemDefinitions, ItemListPage, ItemListRow } from '@loomtiq/contracts';
import type { ListRequest, ListResponse } from '@loomtiq/ui/grid';
import type { ItemApi, ItemListRequest } from './item-api';
import { ItemPager } from './item-pager';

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
  const pager = useMemo(() => new ItemPager(api), [api]);

  async function load(request: ListRequest): Promise<ListResponse<ItemListRow>> {
    // Read with the list, so that Try again reads both.
    if (!definitions) {
      setDefinitions(await api.definitions());
    }
    const { status, search, pageSize } = request;
    const filter = { status, search, itemClass, incomplete, pageSize };
    const page = await pager.read(filter, request.page);
    return {
      rows: page.rows,
      total: incomplete ? itemsSeen(page, request) : page.counts[status],
      activeCount: page.counts.active,
      inactiveCount: page.counts.inactive,
    };
  }

  return { definitions, load };
}

/**
 * The page has no count of incomplete items, so the total is the items seen so far. One is added
 * when more follow, because the pager disables Next once the total is reached.
 */
function itemsSeen(page: ItemListPage, { page: pageNumber, pageSize }: ListRequest): number {
  const seen = (pageNumber - 1) * pageSize + page.rows.length;
  return page.nextAfterCode === null ? seen : seen + 1;
}
