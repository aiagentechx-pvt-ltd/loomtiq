import type {
  CreateItemVariantInput,
  ItemDefinitions,
  ItemDetail,
  ItemVariantDetail,
  UpdateItemVariantInput,
} from '@loomtiq/contracts';
import { requiredOfVariant } from './variant-draft';
import { attributesOf } from './attribute-draft';
import type { WriteResult } from './item-api';
import { SAMPLE_USER } from './item-sample';
import { lateSave, missingRefusal, withSent } from './memory-writes';

/** The variants of a `MemoryItemApi`, each kept with its own values only. */
export class MemoryVariants {
  constructor(
    private variants: readonly ItemVariantDetail[],
    private readonly definitions: ItemDefinitions,
  ) {}

  of(item: ItemDetail): ItemVariantDetail[] {
    const shared = attributesOf(this.definitions, 'variant').map(({ code }) => code);
    return this.variants
      .filter(({ itemId }) => itemId === item.id)
      .map((variant) => {
        const own = variant.attributes.map(({ code }) => code);
        const fromItem = item.attributes.filter(
          ({ code }) => shared.includes(code) && !own.includes(code),
        );
        return { ...variant, attributes: [...variant.attributes, ...fromItem] };
      });
  }

  create(
    item: ItemDetail,
    { attributes = [], ...input }: CreateItemVariantInput,
  ): WriteResult<ItemVariantDetail> {
    const now = new Date().toISOString();
    return this.save(item, {
      ...input,
      id: crypto.randomUUID(),
      active: true,
      version: 1,
      createdAt: now,
      createdBy: SAMPLE_USER,
      updatedAt: now,
      updatedBy: SAMPLE_USER,
      attributes: withSent([], attributes, { definitions: this.definitions, from: 'variant' }),
    });
  }

  update(
    item: ItemDetail,
    variantId: string,
    { attributes = [], ...input }: UpdateItemVariantInput,
  ): WriteResult<ItemVariantDetail> {
    const stored = this.variants.find(({ id }) => id === variantId);
    if (!stored) {
      throw new Error(`There is no variant ${variantId}.`);
    }
    if (stored.version !== input.version) {
      return { ok: false, failure: lateSave(stored) };
    }
    const owner = { definitions: this.definitions, from: 'variant' } as const;
    const changed = {
      ...stored,
      ...input,
      version: stored.version + 1,
      attributes: withSent(stored.attributes, attributes, owner),
    };
    // As on the server: only a new value or a reactivation checks what the class requires.
    const isChecked = changed.active && (!stored.active || attributes.length > 0);
    return isChecked ? this.save(item, changed) : this.store(changed);
  }

  private save(item: ItemDetail, variant: ItemVariantDetail): WriteResult<ItemVariantDetail> {
    const missing = requiredOfVariant(this.definitions, item)
      .map(({ code }) => code)
      .filter((code) => !variant.attributes.some((attribute) => attribute.code === code));
    return missing.length > 0
      ? { ok: false, failure: missingRefusal(item.itemClass, missing) }
      : this.store(variant);
  }

  private store(variant: ItemVariantDetail): WriteResult<ItemVariantDetail> {
    const others = this.variants.filter(({ id }) => id !== variant.id);
    this.variants = [...others, variant].sort((left, right) => left.code.localeCompare(right.code));
    return { ok: true, record: variant };
  }
}
