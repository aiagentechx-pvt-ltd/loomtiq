import { useId } from 'react';
import { Select } from '@loomtiq/ui/form';
import { useMessages } from '@loomtiq/ui/shell';
import { CellProblem } from './cell-problem';
import type { PickedItem } from './picked-item';
import { useItemPicker } from './use-item-picker';
import type { FindItems } from './use-item-search';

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
  onChange: (chosen: { item: PickedItem; variantId: string }) => void;
}

function VariantPicker(props: ItemCellProps & { item: PickedItem }) {
  const { variantLabel, item, variantId, variantProblem, onChange } = props;
  const t = useMessages();
  if (item.variants === null) {
    return <p className="lq-field-hint">{t('production.items.tooManyVariants')}</p>;
  }
  if (item.variants.length === 0) {
    return null;
  }
  return (
    <>
      <Select
        aria-label={variantLabel}
        value={variantId}
        options={[
          { value: '', label: t('production.items.noVariant') },
          ...item.variants.map(({ id, label }) => ({ value: id, label })),
        ]}
        onChange={(chosen) => {
          onChange({ item, variantId: chosen });
        }}
      />
      <CellProblem words={variantProblem} />
    </>
  );
}

/** An item found by typing its code or name, and one of its variants when it has any. */
export function ItemCell(props: ItemCellProps) {
  const { itemLabel, item, findItems, itemProblem, onChange } = props;
  const t = useMessages();
  const problemId = useId();
  const { kind, search, options, itemOf } = useItemPicker(findItems, item);
  return (
    <>
      <Select
        aria-label={itemLabel}
        aria-describedby={itemProblem === undefined ? undefined : problemId}
        aria-invalid={itemProblem !== undefined}
        status={itemProblem === undefined ? '' : 'error'}
        value={item?.id}
        placeholder={t('production.items.choose')}
        loading={kind === 'loading'}
        options={options}
        onSearch={search}
        onChange={(itemId) => {
          const chosen = itemOf(itemId);
          if (chosen !== null) {
            onChange({ item: chosen, variantId: '' });
          }
        }}
      />
      <CellProblem id={problemId} words={itemProblem} />
      {kind === 'failed' ? <CellProblem words={t('production.items.error')} /> : null}
      {item === null ? null : <VariantPicker {...props} item={item} />}
    </>
  );
}
