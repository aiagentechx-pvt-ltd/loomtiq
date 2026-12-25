import type {
  CreateItemInput,
  CreateItemVariantInput,
  ItemData,
  ItemDefinitions,
  ItemDetail,
  ItemImportCommitResult,
  ItemImportPreview,
  itemImportUploadSchema,
  ItemListPage,
  ItemVariantData,
  ItemVariantDetail,
  UpdateItemInput,
  UpdateItemVariantInput,
} from '@loomtiq/contracts';
import type { WriteFailureBody } from '@loomtiq/write/envelope';
import type { z } from 'zod';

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

type ItemFileDescription = z.infer<typeof itemImportUploadSchema>;

/** How a file writes its numbers and dates. */
export type ItemFileFormats = Omit<ItemFileDescription, 'fileFormat'>;

export interface ItemImportFile extends ItemFileDescription {
  file: File;
}

/** The same `commandId` with the same file is answered with the stored result. */
export interface ItemImportCommand extends ItemImportFile {
  commandId: string;
}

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
  /** Where the browser downloads the empty file for the signed-in pack. */
  readonly importTemplateHref: string;
  /** Every row of the file as it would be saved or refused. Nothing is saved. */
  previewImport(upload: ItemImportFile): Promise<WriteResult<ItemImportPreview>>;
  /** Creates every item of the file, or none. */
  commitImport(command: ItemImportCommand): Promise<WriteResult<ItemImportCommitResult>>;
}
