import { useCallback } from 'react';
import { useLoaded } from '@loomtiq/ui/form';
import type { PickedItem } from './picked-item';
import type { FindItems } from './use-item-search';

/**
 * The variants to choose from, null when there are too many to list. A saved record names only the
 * variant it was saved with, so its item is searched by code once.
 */
export function useVariantsOf(item: PickedItem | null, findItems: FindItems) {
  const isFromRecord = item !== null && item.baseUnit === null;
  const savedCode = isFromRecord ? item.code : null;
  const load = useCallback(
    () => (savedCode === null ? Promise.resolve([]) : findItems(savedCode)),
    [savedCode, findItems],
  );
  const state = useLoaded(load);
  const saved = item?.variants ?? null;
  const found =
    state.kind === 'ready' ? state.value.find(({ itemId }) => itemId === item?.id) : undefined;
  if (!isFromRecord || found === undefined) {
    return saved;
  }
  const hasSavedVariant = saved !== null && saved.length > 0;
  return found.variants ?? (hasSavedVariant ? saved : null);
}
