import type { ItemDefinitions, ItemListPage } from '@loomtiq/contracts';

export interface ItemListRequest {
  status: 'active' | 'inactive';
  search: string;
  itemClass: string | null;
  incomplete: boolean;
  /** The code of the last row of the page before. Null on the first page. */
  afterCode: string | null;
  pageSize: number;
}

/** The item screens talk to this port. HTTP and the sample store both fit. */
export interface ItemApi {
  /** The pack's classes and attributes with their words. */
  definitions(): Promise<ItemDefinitions>;
  list(request: ItemListRequest): Promise<ItemListPage>;
}
