import type {
  CreateItemInput,
  CreateItemVariantInput,
  ItemDefinitions,
  ItemDetail,
  ItemListPage,
  ItemVariantDetail,
  UpdateItemInput,
  UpdateItemVariantInput,
} from '@loomtiq/contracts';
import type { ItemApi, ItemListRequest, WriteResult } from './item-api';
import { SAMPLE_USER } from './item-sample';
import { MemoryVariants } from './memory-variants';
import { lateSave, missingRefusal, withSent } from './memory-writes';

const FIRST_VERSION = 1;

/** Items kept in memory, for stories and screen tests. */
export class MemoryItemApi implements ItemApi {
  private items: readonly ItemDetail[];
  private readonly itemVariants: MemoryVariants;
  private readonly owner: { definitions: ItemDefinitions; from: 'item' };

  constructor(
    items: readonly ItemDetail[],
    private readonly itemDefinitions: ItemDefinitions,
    variants: readonly ItemVariantDetail[] = [],
  ) {
    this.items = items;
    this.itemVariants = new MemoryVariants(variants, itemDefinitions);
    this.owner = { definitions: itemDefinitions, from: 'item' };
  }

  definitions(): Promise<ItemDefinitions> {
    return Promise.resolve(this.itemDefinitions);
  }

  list(request: ItemListRequest): Promise<ItemListPage> {
    const matched = this.items
      .filter((item) => matches(item, request))
      .map((item) => ({ ...item, missingAttributes: this.missingOf(item) }));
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

  get(itemId: string): Promise<ItemDetail | null> {
    return Promise.resolve(this.items.find(({ id }) => id === itemId) ?? null);
  }

  create({
    itemClass = null,
    attributes = [],
    ...input
  }: CreateItemInput): Promise<WriteResult<ItemDetail>> {
    const now = new Date().toISOString();
    return this.save({
      ...input,
      id: crypto.randomUUID(),
      itemClass,
      active: true,
      version: FIRST_VERSION,
      createdAt: now,
      createdBy: SAMPLE_USER,
      updatedAt: now,
      updatedBy: SAMPLE_USER,
      attributes: withSent([], attributes, this.owner),
    });
  }

  update(
    itemId: string,
    { attributes = [], ...input }: UpdateItemInput,
  ): Promise<WriteResult<ItemDetail>> {
    const stored = this.itemOf(itemId);
    if (stored.version !== input.version) {
      return Promise.resolve({ ok: false, failure: lateSave(stored) });
    }
    const { itemClass = stored.itemClass } = input;
    const changed = {
      ...stored,
      ...input,
      itemClass,
      version: stored.version + 1,
      attributes: withSent(stored.attributes, attributes, this.owner),
    };
    // As on the server: an incomplete item can still be renamed or deactivated.
    return itemClass === stored.itemClass && attributes.length === 0
      ? this.store(changed)
      : this.save(changed);
  }

  async variants(itemId: string): Promise<ItemVariantDetail[]> {
    const item = await this.get(itemId);
    return item ? this.itemVariants.of(item) : [];
  }

  createVariant(input: CreateItemVariantInput): Promise<WriteResult<ItemVariantDetail>> {
    return Promise.resolve(this.itemVariants.create(this.itemOf(input.itemId), input));
  }

  updateVariant(
    { itemId, variantId }: { itemId: string; variantId: string },
    input: UpdateItemVariantInput,
  ): Promise<WriteResult<ItemVariantDetail>> {
    return Promise.resolve(this.itemVariants.update(this.itemOf(itemId), variantId, input));
  }

  private itemOf(itemId: string): ItemDetail {
    const item = this.items.find(({ id }) => id === itemId);
    if (!item) {
      throw new Error(`There is no item ${itemId}.`);
    }
    return item;
  }

  private save(item: ItemDetail): Promise<WriteResult<ItemDetail>> {
    const missing = this.missingOf(item);
    if (missing.length > 0) {
      return Promise.resolve({ ok: false, failure: missingRefusal(item.itemClass, missing) });
    }
    return this.store(item);
  }

  private store(item: ItemDetail): Promise<WriteResult<ItemDetail>> {
    this.items = [...this.items.filter(({ id }) => id !== item.id), item];
    return Promise.resolve({ ok: true, record: item });
  }

  private missingOf({ itemClass, attributes }: ItemDetail): string[] {
    const required =
      this.itemDefinitions.classes.find(({ code }) => code === itemClass)?.required ?? [];
    return required.filter((code) => !attributes.some((attribute) => attribute.code === code));
  }
}

function matches(item: ItemDetail, { search, itemClass }: ItemListRequest): boolean {
  const text = search.trim().toLowerCase();
  return (
    `${item.code} ${item.name}`.toLowerCase().includes(text) &&
    (itemClass === null || item.itemClass === itemClass)
  );
}

function compareCodes(left: string, right: string): number {
  return left.toLowerCase().localeCompare(right.toLowerCase());
}
