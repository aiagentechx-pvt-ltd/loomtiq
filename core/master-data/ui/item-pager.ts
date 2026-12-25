import type { ItemListPage } from '@loomtiq/contracts';
import type { ItemApi, ItemListRequest } from './item-api';

export type ItemFilter = Omit<ItemListRequest, 'afterCode'>;

/**
 * The server finds a page by the last code of the page before, and the list asks by page number.
 * This keeps the last code of each page read so far.
 */
export class ItemPager {
  private readonly afterCodes = new Map<string, string>();

  constructor(private readonly api: ItemApi) {}

  /**
   * Reads one page. A fast second click on Next asks for a page before the one ahead of it has
   * answered, so the pages between are read first. A page past the end has no rows.
   */
  async read(filter: ItemFilter, pageNumber: number): Promise<ItemListPage> {
    let current = this.nearestKnownPage(filter, pageNumber);
    let page = await this.readKnownPage(filter, current);
    while (current < pageNumber && page.nextAfterCode !== null) {
      current += 1;
      page = await this.readKnownPage(filter, current);
    }
    return current === pageNumber ? page : { ...page, rows: [] };
  }

  private nearestKnownPage(filter: ItemFilter, pageNumber: number): number {
    let known = pageNumber;
    while (known > 1 && !this.afterCodes.has(pageKey(filter, known))) {
      known -= 1;
    }
    return known;
  }

  private async readKnownPage(filter: ItemFilter, pageNumber: number): Promise<ItemListPage> {
    // Only the first page has no code before it.
    const afterCode = this.afterCodes.get(pageKey(filter, pageNumber)) ?? null;
    const page = await this.api.list({ ...filter, afterCode });
    if (page.nextAfterCode !== null) {
      this.afterCodes.set(pageKey(filter, pageNumber + 1), page.nextAfterCode);
    }
    return page;
  }
}

function pageKey(filter: ItemFilter, pageNumber: number): string {
  return JSON.stringify([filter, pageNumber]);
}
