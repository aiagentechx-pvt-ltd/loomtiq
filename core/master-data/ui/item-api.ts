import type {
  CreateItemInput,
  CreateItemVariantInput,
  ItemData,
  ItemDefinitions,
  ItemDetail,
  ItemListPage,
  ItemVariantData,
  ItemVariantDetail,
  UpdateItemInput,
  UpdateItemVariantInput,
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

export type WriteResult<Saved> =
  { ok: true; record: Saved } | { ok: false; failure: WriteFailureBody };

/** The item screens talk to this port. HTTP and the sample store both fit. */
export interface ItemApi {
  /** The pack's classes and attributes with their words. */
  definitions(): Promise<ItemDefinitions>;
  list(request: ItemListRequest): Promise<ItemListPage>;
  /** Null when there is no such item. */
  get(itemId: string): Promise<ItemDetail | null>;
  create(input: CreateItemInput): Promise<WriteResult<ItemData>>;
  update(itemId: string, input: UpdateItemInput): Promise<WriteResult<ItemData>>;
  /** Every variant of the item, active or not. A value says whether it is the variant's own. */
  variants(itemId: string): Promise<ItemVariantDetail[]>;
  createVariant(input: CreateItemVariantInput): Promise<WriteResult<ItemVariantData>>;
  updateVariant(
    variant: { itemId: string; variantId: string },
    input: UpdateItemVariantInput,
  ): Promise<WriteResult<ItemVariantData>>;
}
