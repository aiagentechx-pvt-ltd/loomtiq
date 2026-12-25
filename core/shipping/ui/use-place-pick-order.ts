import { useCallback } from 'react';
import { useLoaded } from '@loomtiq/ui/form';
import { pickFactsOf, type LoadOrderedStock, type PickFactsById } from './pick-order';

const noFacts: PickFactsById = new Map();

/** The pick order of the items with lots at the chosen place, read once for each item. */
export function usePlacePickOrder(
  loadOrderedStock: LoadOrderedStock | undefined,
  placeId: string,
  itemIds: readonly string[],
) {
  // One text, so that the same items in a new array do not start another read.
  const itemList = itemIds.join();
  const hasOrder = loadOrderedStock !== undefined && itemList !== '';
  const load = useCallback(async () => {
    if (loadOrderedStock === undefined || itemList === '') {
      return noFacts;
    }
    const orders = await Promise.all(
      itemList.split(',').map((itemId) => loadOrderedStock(itemId, placeId)),
    );
    return new Map(orders.flatMap((order) => [...pickFactsOf(order)]));
  }, [loadOrderedStock, placeId, itemList]);
  const order = useLoaded(load);
  return {
    facts: order.kind === 'ready' ? order.value : noFacts,
    isLoading: hasOrder && order.kind === 'loading',
    hasFailed: order.kind === 'failed',
  };
}
