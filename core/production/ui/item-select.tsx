import type { RequestableItem } from '@loomtiq/contracts';
import { InlineAlert, LookupSelect, type LookupOption } from '@loomtiq/ui/form';
import { useMessages, type MessageKey } from '@loomtiq/ui/shell';
import { itemText } from './item-text';
import { useItemSearch, type FindItems } from './use-item-search';

export interface ItemSelectProps {
  labelKey: MessageKey;
  name: string;
  /** Null while nothing is chosen. */
  chosen: RequestableItem | null;
  findItems: FindItems;
  onChoose: (item: RequestableItem | null) => void;
  /** With it the field filters a list: it is drawn as a filter, and these words choose nothing. */
  allLabel?: string;
}

function optionsOf(items: readonly RequestableItem[]): LookupOption[] {
  return items.map((item) => ({ value: item.itemId, label: itemText(item) }));
}

/** An item found by typing its code or name. The chosen one stays listed whatever is typed next. */
export function ItemSelect({
  labelKey,
  name,
  chosen,
  findItems,
  onChoose,
  allLabel,
}: ItemSelectProps) {
  const t = useMessages();
  const { kind, items, search } = useItemSearch(findItems);
  const isListed = items.some((item) => item.itemId === chosen?.itemId);
  const listed = chosen === null || isListed ? items : [chosen, ...items];
  return (
    <div>
      <LookupSelect
        labelKey={labelKey}
        name={name}
        filter={allLabel !== undefined}
        placeholder={allLabel}
        value={chosen?.itemId ?? ''}
        loading={kind === 'loading'}
        options={[
          ...(allLabel === undefined ? [] : [{ value: '', label: allLabel }]),
          ...optionsOf(listed),
        ]}
        onSearch={search}
        onChange={(itemId) => {
          onChoose(listed.find((item) => item.itemId === itemId) ?? null);
        }}
      />
      {kind === 'failed' ? <InlineAlert tone="error" title={t('production.items.error')} /> : null}
    </div>
  );
}
