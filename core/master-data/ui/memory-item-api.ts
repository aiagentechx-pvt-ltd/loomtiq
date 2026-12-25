import type { ItemDefinitions, ItemListPage, ItemListRow } from '@loomtiq/contracts';
import type { ItemApi, ItemListRequest } from './item-api';

/** Items kept in memory, for stories and screen tests. */
export class MemoryItemApi implements ItemApi {
  constructor(
    private readonly items: readonly ItemListRow[],
    private readonly itemDefinitions: ItemDefinitions,
  ) {}

  definitions(): Promise<ItemDefinitions> {
    return Promise.resolve(this.itemDefinitions);
  }

  list(request: ItemListRequest): Promise<ItemListPage> {
    const matched = this.items.filter((item) => matches(item, request));
    const following = matched
      .filter((item) => item.active === (request.status === 'active'))
      .filter((item) => !request.incomplete || item.missingAttributes.length > 0)
      .sort((left, right) => compareCodes(left.code, right.code))
      .filter(
        ({ code }) => request.afterCode === null || compareCodes(code, request.afterCode) > 0,
      );
    const rows = following.slice(0, request.pageSize);
    const active = matched.filter((item) => item.active).length;
    return Promise.resolve({
      rows,
      nextAfterCode: following.length > rows.length ? (rows.at(-1)?.code ?? null) : null,
      counts: { active, inactive: matched.length - active },
    });
  }
}

function matches(item: ItemListRow, { search, itemClass }: ItemListRequest): boolean {
  const text = search.trim().toLowerCase();
  return (
    `${item.code} ${item.name}`.toLowerCase().includes(text) &&
    (itemClass === null || item.itemClass === itemClass)
  );
}

function compareCodes(left: string, right: string): number {
  return left.toLowerCase().localeCompare(right.toLowerCase());
}
