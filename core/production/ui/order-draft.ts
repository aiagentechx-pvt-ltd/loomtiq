import type { ProductionOrder } from '@loomtiq/contracts';
import { pickedFromRecord, type PickedItem } from './picked-item';

/** A production place of the branch. */
export type PlaceRef = ProductionOrder['productionPlace'];

/** An item that is filled from what the order makes. */
export interface PackedDraft {
  key: string;
  item: PickedItem | null;
  variantId: string;
  pieces: string;
  /** The item's own unit: pieces are counted in no other. */
  unit: string;
}

/** An order as typed. The text of a number is checked when the draft is saved. */
export interface OrderDraft {
  item: PickedItem | null;
  /** Empty for the item as a whole. */
  variantId: string;
  quantity: string;
  unit: string;
  place: PlaceRef | null;
  neededBy: string;
  recipeVersionId: string;
  packed: readonly PackedDraft[];
}

export function blankPacked(): PackedDraft {
  return { key: crypto.randomUUID(), item: null, variantId: '', pieces: '', unit: '' };
}

export const blankOrder: OrderDraft = {
  item: null,
  variantId: '',
  quantity: '',
  unit: '',
  place: null,
  neededBy: '',
  recipeVersionId: '',
  packed: [],
};

/** What a saved draft holds, to be changed. */
export function draftOfOrder(order: ProductionOrder): OrderDraft {
  const { item, variant, quantity, productionPlace, neededBy, recipeVersion, outputs } = order;
  return {
    item: pickedFromRecord(item, variant),
    variantId: variant?.id ?? '',
    quantity: quantity.value,
    unit: quantity.unit,
    place: productionPlace,
    neededBy,
    recipeVersionId: recipeVersion.recipeVersionId,
    packed: outputs
      .filter(({ role }) => role === 'packed')
      .map((output) => ({
        ...blankPacked(),
        item: pickedFromRecord(output.item, output.variant),
        variantId: output.variant?.id ?? '',
        pieces: output.expected.value,
        unit: output.expected.unit,
      })),
  };
}

const orNull = (id: string) => (id === '' ? null : id);

/** The body of the save, before the contract has checked it. */
export function orderBody(draft: OrderDraft, saved: ProductionOrder | null) {
  return {
    draft: saved === null ? null : { orderId: saved.orderId, expectedVersion: saved.version },
    itemId: draft.item?.id ?? '',
    variantId: orNull(draft.variantId),
    quantity: { value: draft.quantity.trim(), unit: draft.unit },
    productionPlaceId: draft.place?.id ?? '',
    neededBy: draft.neededBy,
    recipeVersionId: draft.recipeVersionId,
    packedOutputs: draft.packed.map(({ item, variantId, pieces, unit }) => ({
      itemId: item?.id ?? '',
      variantId: orNull(variantId),
      quantity: { value: pieces.trim(), unit },
    })),
  };
}
