import type { RequestableItem, RequestableVariant } from '@loomtiq/contracts';

/** An item chosen in a form. */
export interface PickedItem {
  id: string;
  code: string;
  name: string;
  /** Null for an item read from a saved record, which does not say it. */
  baseUnit: string | null;
  /** The variants to choose from. Null when the item has too many to list. */
  variants: readonly RequestableVariant[] | null;
}

/** An item and its variant. The variant is empty for the item as a whole. */
export interface ChosenItem {
  item: PickedItem;
  variantId: string;
}

export function pickedFromSearch(found: RequestableItem): PickedItem {
  const { itemId, code, name, baseUnit, variants } = found;
  return { id: itemId, code, name, baseUnit, variants: variants ?? null };
}

/** An item of a saved record knows only the variant it was saved with. See `useVariantsOf`. */
export function pickedFromRecord(
  item: { id: string; code: string; name: string },
  variant: RequestableVariant | null,
): PickedItem {
  return { ...item, baseUnit: null, variants: variant === null ? [] : [variant] };
}

/** A row with another item starts in the base unit of that item, and any variant is of that item only. */
export function changeOfItem(before: PickedItem | null, chosen: ChosenItem) {
  const isOtherItem = chosen.item.id !== before?.id;
  return { ...chosen, ...(isOtherItem ? { unit: chosen.item.baseUnit ?? '' } : {}) };
}
