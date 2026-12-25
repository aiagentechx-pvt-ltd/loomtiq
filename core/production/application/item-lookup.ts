import { recipeErrors } from '@loomtiq/contracts';
import type { AppDatabase } from '@loomtiq/db';
import type { ItemRecord, ItemVariantRecord, ProductionPorts } from './ports';
import { ProductionRefusal, requirePort } from './refusal';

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
async function lookUpItems(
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

/** The items a command names, by id. Refuses the first that does not exist, is inactive, or has no such active variant. */
export async function requireUsableItems(
  tx: AppDatabase,
  ports: ItemPorts,
  refs: readonly (ItemRef & { readonly field: string })[],
): Promise<ReadonlyMap<string, ItemRecord>> {
  const records = await lookUpItems(tx, ports, refs);
  const refused = refs.find((ref) => !isUsable(ref, records));
  if (refused !== undefined) {
    throw new ProductionRefusal(recipeErrors.itemInactive, refused.field, itemText(refused));
  }
  return records.items;
}
