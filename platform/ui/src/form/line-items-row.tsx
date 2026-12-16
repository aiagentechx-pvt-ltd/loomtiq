import { useMessages } from '../provider/use-ui';
import { Button } from '../components/controls';
import type { LineItemsColumn } from './line-items-types';
import { LineItemsCell } from './line-items-cell';

export function LineItemsRow<Row extends Record<string, string | boolean>>({
  columns,
  row,
  index,
  tableId,
  rowId,
  errors,
  onUpdateCell,
  onRemoveRow,
}: {
  columns: readonly LineItemsColumn[];
  row: Row;
  index: number;
  tableId: string;
  rowId: string;
  errors?: Readonly<Record<string, string>>;
  onUpdateCell: (colKey: string, value: string | boolean) => void;
  onRemoveRow: () => void;
}) {
  const t = useMessages();
  return (
    <tr>
      {columns.map((column) => (
        <LineItemsCell
          key={column.key}
          column={column}
          row={row}
          rowIndex={index}
          tableId={tableId}
          rowId={rowId}
          message={errors?.[`${rowId}/${column.key}`]}
          onCellChange={onUpdateCell}
        />
      ))}
      <td className="lq-line-items-actions-cell">
        <Button
          kind="link"
          aria-label={t('form.lineItems.removeRow', { index: index + 1 })}
          onClick={onRemoveRow}
        >
          {t('form.lineItems.remove')}
        </Button>
      </td>
    </tr>
  );
}
