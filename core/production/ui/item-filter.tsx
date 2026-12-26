import type { RequestableItem } from '@loomtiq/contracts';
import { InlineAlert, LookupSelect } from '@loomtiq/ui/form';
import { useMessages, type MessageKey } from '@loomtiq/ui/shell';
import { itemText } from './item-text';
import { useItemSearch, type FindItems } from './use-item-search';

export interface ItemFilterProps {
  labelKey: MessageKey;
  name: string;
  /** The words of the option that clears the filter. */
  allLabel: string;
  /** Null while the list shows every item. */
  chosen: RequestableItem | null;
  findItems: FindItems;
  onChoose: (item: RequestableItem | null) => void;
}

/** Narrows a list to one item, found by typing its code or name. */
export function ItemFilter(props: ItemFilterProps) {
  const { labelKey, name, allLabel, chosen, findItems, onChoose } = props;
  const t = useMessages();
  const { kind, items, searched, search } = useItemSearch(findItems);
  const isListed = items.some((item) => item.itemId === chosen?.itemId);
  // Last, because Enter takes the first option and must take a match.
  const listed = chosen === null || isListed ? items : [...items, chosen];
  const options = listed.map((item) => ({ value: item.itemId, label: itemText(item) }));
  return (
    <div>
      <LookupSelect
        labelKey={labelKey}
        name={name}
        filter
        placeholder={allLabel}
        value={chosen?.itemId ?? ''}
        loading={kind === 'loading'}
        options={searched === '' ? [{ value: '', label: allLabel }, ...options] : options}
        onSearch={search}
        onChange={(itemId) => {
          onChoose(listed.find((item) => item.itemId === itemId) ?? null);
        }}
      />
      {kind === 'failed' ? <InlineAlert tone="error" title={t('production.items.error')} /> : null}
    </div>
  );
}
