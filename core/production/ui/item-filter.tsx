import { InlineAlert, LookupSelect } from '@loomtiq/ui/form';
import { useMessages, type MessageKey } from '@loomtiq/ui/shell';
import type { PickedItem } from './picked-item';
import { useItemPicker } from './use-item-picker';
import type { FindItems } from './use-item-search';

export interface ItemFilterProps {
  labelKey: MessageKey;
  name: string;
  /** The words of the option that clears the filter. */
  allLabel: string;
  /** Null while the list shows every item. */
  chosen: PickedItem | null;
  findItems: FindItems;
  onChoose: (item: PickedItem | null) => void;
}

/** Narrows a list to one item, found by typing its code or name. */
export function ItemFilter(props: ItemFilterProps) {
  const { labelKey, name, allLabel, chosen, findItems, onChoose } = props;
  const t = useMessages();
  const { kind, searched, search, options, itemOf } = useItemPicker(findItems, chosen);
  return (
    <div>
      <LookupSelect
        labelKey={labelKey}
        name={name}
        filter
        placeholder={allLabel}
        value={chosen?.id ?? ''}
        loading={kind === 'loading'}
        options={searched === '' ? [{ value: '', label: allLabel }, ...options] : options}
        onSearch={search}
        onChange={(itemId) => {
          onChoose(itemOf(itemId));
        }}
      />
      {kind === 'failed' ? <InlineAlert tone="error" title={t('production.items.error')} /> : null}
    </div>
  );
}
