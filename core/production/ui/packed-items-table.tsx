import { Button, unitSymbol } from '@loomtiq/ui/form';
import { useMessages, type MessageKey } from '@loomtiq/ui/shell';
import { CellInput } from './cell-input';
import { CellProblem } from './cell-problem';
import { ItemCell } from './item-cell';
import { blankPacked, type PackedDraft } from './order-draft';
import { changeOfItem } from './picked-item';
import { TitledTable } from './titled-table';
import type { FindItems } from './use-item-search';

export interface PackedItemsTableProps {
  packed: readonly PackedDraft[];
  findItems: FindItems;
  /** What is wrong, by its place: `packed.0.pieces`. */
  problems: Readonly<Record<string, string>>;
  onChange: (packed: readonly PackedDraft[]) => void;
}

interface PackedRowProps extends Pick<PackedItemsTableProps, 'findItems'> {
  row: PackedDraft;
  number: number;
  problemOf: (part: string) => string | undefined;
  onChange: (change: Partial<PackedDraft>) => void;
  onRemove: () => void;
}

function PackedRow({ row, number, findItems, problemOf, onChange, onRemove }: PackedRowProps) {
  const t = useMessages();
  const labelOf = (column: MessageKey) =>
    t('production.orderForm.ofPacked', { column: t(column), number });
  return (
    <tr>
      <td>
        <ItemCell
          itemLabel={labelOf('production.orderForm.packed.item')}
          variantLabel={labelOf('production.orderForm.variant')}
          item={row.item}
          variantId={row.variantId}
          findItems={findItems}
          itemProblem={problemOf('item')}
          variantProblem={undefined}
          onChange={(chosen) => {
            onChange(changeOfItem(row.item, chosen));
          }}
        />
      </td>
      <td className="lq-qty">
        <CellInput
          label={labelOf('production.orderForm.packed.count')}
          value={row.pieces}
          problem={problemOf('pieces')}
          onChange={(pieces) => {
            onChange({ pieces });
          }}
        />
      </td>
      <td>{row.unit === '' ? null : unitSymbol(row.unit)}</td>
      <td>
        <Button
          kind="link"
          aria-label={t('production.orderForm.packed.remove', { number })}
          onClick={onRemove}
        >
          {t('production.recipeForm.remove')}
        </Button>
      </td>
    </tr>
  );
}

/** The items that are filled from what the order makes, and how many pieces of each. */
export function PackedItemsTable(props: PackedItemsTableProps) {
  const { packed, findItems, problems, onChange } = props;
  const t = useMessages();
  return (
    <TitledTable
      title={t('production.orderForm.packed')}
      headings={
        <>
          <th scope="col">{t('production.orderForm.packed.item')}</th>
          <th scope="col" className="lq-qty">
            {t('production.orderForm.packed.count')}
          </th>
          <th scope="col">{t('production.recipeForm.unit')}</th>
          <th scope="col">
            <span className="lq-sr-only">{t('production.recipeForm.remove')}</span>
          </th>
        </>
      }
      footer={
        <>
          <Button
            onClick={() => {
              onChange([...packed, blankPacked()]);
            }}
          >
            {t('production.orderForm.packed.add')}
          </Button>
          <CellProblem words={problems['packed']} />
        </>
      }
    >
      {packed.map((row, index) => (
        <PackedRow
          key={row.key}
          row={row}
          number={index + 1}
          findItems={findItems}
          problemOf={(part) => problems[`packed.${index}.${part}`]}
          onChange={(change) => {
            onChange(
              packed.map((other) => (other.key === row.key ? { ...other, ...change } : other)),
            );
          }}
          onRemove={() => {
            onChange(packed.filter(({ key }) => key !== row.key));
          }}
        />
      ))}
    </TitledTable>
  );
}
