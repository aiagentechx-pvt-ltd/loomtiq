import type {
  CreateItemInput,
  ItemData,
  ItemDefinitions,
  ItemDetail,
  ItemListPage,
  UpdateItemInput,
} from '@loomtiq/contracts';
import type { WriteFailureBody } from '@loomtiq/write/envelope';

export interface ItemListRequest {
  status: 'active' | 'inactive';
  search: string;
  itemClass: string | null;
  incomplete: boolean;
  /** The code of the last row of the page before. Null on the first page. */
  afterCode: string | null;
  pageSize: number;
}

export type ItemWriteResult =
  { ok: true; item: ItemData } | { ok: false; failure: WriteFailureBody };

/** The item screens talk to this port. HTTP and the sample store both fit. */
export interface ItemApi {
  /** The pack's classes and attributes with their words. */
  definitions(): Promise<ItemDefinitions>;
  list(request: ItemListRequest): Promise<ItemListPage>;
  /** Null when there is no such item. */
  get(itemId: string): Promise<ItemDetail | null>;
  create(input: CreateItemInput): Promise<ItemWriteResult>;
  update(itemId: string, input: UpdateItemInput): Promise<ItemWriteResult>;
}
