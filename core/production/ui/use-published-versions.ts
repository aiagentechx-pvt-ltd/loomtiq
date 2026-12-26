import { useCallback } from 'react';
import { inventoryReadLimits } from '@loomtiq/contracts';
import { useLoaded } from '@loomtiq/ui/form';
import type { OrderDraft } from './order-draft';
import type { ProductionApi } from './production-api';

/** The published recipe versions an order of the item and variant may use, newest first. */
export function usePublishedVersions(
  api: Pick<ProductionApi, 'recipes' | 'recipe'>,
  { item, variantId }: Pick<OrderDraft, 'item' | 'variantId'>,
) {
  const itemId = item?.id;
  const load = useCallback(async () => {
    if (itemId === undefined) {
      return [];
    }
    // One page is enough: an item has one recipe for itself and one for each of its variants.
    const { rows } = await api.recipes({
      outputItemId: itemId,
      status: 'published',
      pageSize: inventoryReadLimits.pageSizeMax,
    });
    const row = rows.find(({ outputVariant }) => (outputVariant?.id ?? '') === variantId);
    const recipe = row === undefined ? null : await api.recipe(row.recipeId);
    // The list names only the newest one, and an older published version can still be used.
    return (recipe?.versions ?? []).filter(({ status }) => status === 'published');
  }, [api, itemId, variantId]);
  const state = useLoaded(load);
  return { kind: state.kind, versions: state.kind === 'ready' ? state.value : [] };
}
