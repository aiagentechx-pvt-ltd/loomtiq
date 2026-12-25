import { InlineAlert, LookupSelect } from '@loomtiq/ui/form';
import { useMessages, type MessageKey } from '@loomtiq/ui/shell';
import type { ChosenItem, PickedItem } from './picked-item';
import { useItemPicker } from './use-item-picker';
import type { FindItems } from './use-item-search';
import { useVariantsOf } from './use-variants-of';

export interface ItemFieldProps {
  itemLabelKey: MessageKey;
  variantLabelKey: MessageKey;
  item: PickedItem | null;
  /** Empty for the item as a whole. */
  variantId: string;
  findItems: FindItems;
  itemProblem: string | undefined;
  variantProblem: string | undefined;
  onChange: (chosen: ChosenItem) => void;
}

/** The item a record is about, found by typing its code or name, and its variant when it has any. */
export function ItemField(props: ItemFieldProps) {
  const { itemLabelKey, variantLabelKey, item, variantId, findItems, onChange } = props;
  const t = useMessages();
  const { kind, search, options, itemOf } = useItemPicker(findItems, item);
  const variants = useVariantsOf(item, findItems);
  return (
    <>
      <LookupSelect
        labelKey={itemLabelKey}
        name="itemId"
        required
        value={item?.id}
        loading={kind === 'loading'}
        options={options}
        error={props.itemProblem}
        hint={
          item !== null && variants === null ? t('production.items.tooManyVariants') : undefined
        }
        onSearch={search}
        onChange={(itemId) => {
          const chosen = itemOf(itemId);
          if (chosen !== null) {
            onChange({ item: chosen, variantId: '' });
          }
        }}
      />
      {kind === 'failed' ? <InlineAlert tone="error" title={t('production.items.error')} /> : null}
      {item === null || variants === null || variants.length === 0 ? null : (
        <LookupSelect
          labelKey={variantLabelKey}
          name="variantId"
          optional
          value={variantId}
          placeholder={t('production.items.noVariant')}
          options={[
            { value: '', label: t('production.items.noVariant') },
            ...variants.map(({ id, label }) => ({ value: id, label })),
          ]}
          error={props.variantProblem}
          onChange={(chosen) => {
            onChange({ item, variantId: chosen });
          }}
        />
      )}
    </>
  );
}
