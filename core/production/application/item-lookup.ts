import type { AppDatabase } from '@loomtiq/db';
import type { ItemRecord, ItemVariantRecord, ProductionPorts } from './ports';
import { ProductionRefusal, requirePort, type ProductionError } from './refusal';

type ItemPorts = Pick<ProductionPorts, 'lookupItems' | 'lookupVariants'>;

interface ItemRef {
  readonly itemId: string;
  readonly variantId: string | null;
}

interface ItemRecords {
  readonly items: ReadonlyMap<string, ItemRecord>;
  readonly variants: ReadonlyMap<string, ItemVariantRecord>;
}

/** An item, with its variant when it has one, as a refusal names it. */
export const itemText = ({ itemId, variantId }: ItemRef) =>
  variantId === null ? itemId : `${itemId}, ${variantId}`;

/** The items and variants named, in one call each. A port is needed only when there is something to look up. */
export async function lookUpItems(
  tx: AppDatabase,
  ports: ItemPorts,
  refs: readonly ItemRef[],
): Promise<ItemRecords> {
  const itemIds = [...new Set(refs.map(({ itemId }) => itemId))];
  const variantIds = [...new Set(refs.flatMap(({ variantId }) => variantId ?? []))];
  return {
    items:
      itemIds.length === 0
        ? new Map()
        : await requirePort(ports.lookupItems, 'lookupItems')(tx, itemIds),
    variants:
      variantIds.length === 0
        ? new Map()
        : await requirePort(ports.lookupVariants, 'lookupVariants')(tx, variantIds),
  };
}

/** The code and name of each item and variant looked up. The lookups give inactive ones too, so a missing one is a fault. */
export function namesIn({ items, variants }: ItemRecords) {
  return ({ itemId, variantId }: ItemRef) => {
    const item = items.get(itemId);
    if (item === undefined) {
      throw new Error(`The host's lookup does not know item ${itemId}.`);
    }
    const variant = variantId === null ? null : variants.get(variantId);
    if (variant === undefined) {
      throw new Error(`The host's lookup does not know variant ${variantId}.`);
    }
    return {
      item: { id: itemId, code: item.code, name: item.name },
      variant: variant && { id: variant.id, code: variant.code, label: variant.label },
    };
  };
}

export type NamesIn = ReturnType<typeof namesIn>;

function isUsable({ itemId, variantId }: ItemRef, { items, variants }: ItemRecords): boolean {
  if (items.get(itemId)?.active !== true) {
    return false;
  }
  if (variantId === null) {
    return true;
  }
  const variant = variants.get(variantId);
  return variant?.active === true && variant.itemId === itemId;
}

interface ItemsToCheck {
  readonly refs: readonly (ItemRef & { readonly field: string })[];
  readonly refusal: ProductionError;
}

/** The items a command names, by id. Refuses the first that does not exist, is inactive, or has no such active variant. */
export async function requireUsableItems(
  tx: AppDatabase,
  ports: ItemPorts,
  { refs, refusal }: ItemsToCheck,
): Promise<ReadonlyMap<string, ItemRecord>> {
  const records = await lookUpItems(tx, ports, refs);
  const refused = refs.find((ref) => !isUsable(ref, records));
  if (refused !== undefined) {
    throw new ProductionRefusal(refusal, refused.field, itemText(refused));
  }
  return records.items;
}
