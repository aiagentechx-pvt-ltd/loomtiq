import { itemText } from './item-text';
import { pickedFromSearch, type PickedItem } from './picked-item';
import { useTypedSearch, type FindItems } from './use-item-search';

/** The options of an item picker: what the search found, and the chosen item whatever was typed. */
export function useItemPicker(findItems: FindItems, chosen: PickedItem | null) {
  const { kind, found: foundItems, searched, search } = useTypedSearch(findItems);
  const found = foundItems.map(pickedFromSearch);
  const isListed = found.some(({ id }) => id === chosen?.id);
  // Last, because Enter takes the first option and must take a match.
  const listed = chosen === null || isListed ? found : [...found, chosen];
  return {
    kind,
    searched,
    search,
    options: listed.map((item) => ({ value: item.id, label: itemText(item) })),
    itemOf: (itemId: string) => listed.find(({ id }) => id === itemId) ?? null,
  };
}
