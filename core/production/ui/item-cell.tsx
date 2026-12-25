import { useMessages } from '@loomtiq/ui/shell';
import { CellProblem } from './cell-problem';
import { CellSelect } from './cell-select';
import type { ChosenItem, PickedItem } from './picked-item';
import { useItemPicker } from './use-item-picker';
import type { FindItems } from './use-item-search';
import { useVariantsOf } from './use-variants-of';

export interface ItemCellProps {
  /** Names the two pickers for a screen reader, such as "Item, material 1". */
  itemLabel: string;
  variantLabel: string;
  item: PickedItem | null;
  /** Empty for the item as a whole. */
  variantId: string;
  findItems: FindItems;
  itemProblem: string | undefined;
  variantProblem: string | undefined;
  onChange: (chosen: ChosenItem) => void;
}

function VariantPicker(props: ItemCellProps & { item: PickedItem }) {
  const { variantLabel, item, variantId, findItems, variantProblem, onChange } = props;
  const t = useMessages();
  const variants = useVariantsOf(item, findItems);
  if (variants === null) {
    return <p className="lq-field-hint">{t('production.items.tooManyVariants')}</p>;
  }
  if (variants.length === 0) {
    return null;
  }
  return (
    <CellSelect
      label={variantLabel}
      value={variantId}
      options={[
        { value: '', label: t('production.items.noVariant') },
        ...variants.map(({ id, label }) => ({ value: id, label })),
      ]}
      problem={variantProblem}
      onChange={(chosen) => {
        onChange({ item, variantId: chosen });
      }}
    />
  );
}

/** An item found by typing its code or name, and one of its variants when it has any. */
export function ItemCell(props: ItemCellProps) {
  const { itemLabel, item, findItems, itemProblem, onChange } = props;
  const t = useMessages();
  const { kind, search, options, itemOf } = useItemPicker(findItems, item);
  return (
    <>
      <CellSelect
        label={itemLabel}
        value={item?.id}
        placeholder={t('production.items.choose')}
        loading={kind === 'loading'}
        options={options}
        problem={itemProblem}
        onSearch={search}
        onChange={(itemId) => {
          const chosen = itemOf(itemId);
          if (chosen !== null) {
            onChange({ item: chosen, variantId: '' });
          }
        }}
      />
      {kind === 'failed' ? <CellProblem words={t('production.items.error')} /> : null}
      {item === null ? null : <VariantPicker {...props} item={item} />}
    </>
  );
}
