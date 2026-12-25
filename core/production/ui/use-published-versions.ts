import { useCallback } from 'react';
import { inventoryReadLimits } from '@loomtiq/contracts';
import { useLoaded } from '@loomtiq/ui/form';
import type { OrderDraft } from './order-draft';
import type { ProductionApi } from './production-api';

/** The published recipe versions an order of the item may use, each with the variant it makes. */
export function usePublishedVersions(
  api: Pick<ProductionApi, 'recipes'>,
  { item, variantId }: Pick<OrderDraft, 'item' | 'variantId'>,
) {
  const itemId = item?.id;
  const load = useCallback(async () => {
    if (itemId === undefined) {
      return [];
    }
    const { rows } = await api.recipes({
      outputItemId: itemId,
      status: 'published',
      pageSize: inventoryReadLimits.pageSizeMax,
    });
    return rows.flatMap(({ outputVariant, publishedVersion }) =>
      publishedVersion === null
        ? []
        : [{ ...publishedVersion, madeVariantId: outputVariant?.id ?? '' }],
    );
  }, [api, itemId]);
  const state = useLoaded(load);
  return {
    kind: state.kind,
    versions:
      state.kind === 'ready'
        ? state.value.filter(({ madeVariantId }) => madeVariantId === variantId)
        : [],
  };
}
