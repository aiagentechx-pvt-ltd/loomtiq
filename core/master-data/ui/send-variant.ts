import {
  createItemVariantSchema,
  updateItemVariantSchema,
  type AttributeInput,
  type ItemVariantData,
} from '@loomtiq/contracts';
import type { ItemApi, WriteResult } from './item-api';
import { refusedByContract } from './record-refusal';
import type { VariantDraft } from './variant-draft';

interface VariantChange {
  itemId: string;
  existing: ItemVariantData | null;
  attributes: readonly AttributeInput[];
}

/** Creates the variant, or updates `existing`. A draft that breaks the contract is refused unsent. */
export async function sendVariant(
  api: ItemApi,
  draft: VariantDraft,
  { itemId, existing, attributes }: VariantChange,
): Promise<WriteResult<ItemVariantData>> {
  const { code, label, active } = draft;
  const common = {
    label,
    sku: textOrNull(draft.sku),
    gtin: textOrNull(draft.gtin),
    ...(attributes.length === 0 ? {} : { attributes }),
  };
  if (existing) {
    const checked = updateItemVariantSchema.safeParse({
      ...common,
      active,
      version: existing.version,
    });
    return checked.success
      ? api.updateVariant({ itemId, variantId: existing.id }, checked.data)
      : refusedByContract(checked.error);
  }
  const checked = createItemVariantSchema.safeParse({ ...common, itemId, code });
  return checked.success ? api.createVariant(checked.data) : refusedByContract(checked.error);
}

function textOrNull(text: string): string | null {
  return text.trim() === '' ? null : text.trim();
}
