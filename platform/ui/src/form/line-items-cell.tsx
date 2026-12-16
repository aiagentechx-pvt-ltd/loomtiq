import { Checkbox, Input, Select } from '../components/controls';
import { useMessages } from '../provider/use-ui';
import type { LineItemsColumn, LineItemsColumnKind } from './line-items-types';

export function LineItemsCell<Row extends Record<string, string | boolean>>({
  column,
  row,
  rowIndex,
  tableId,
  rowId,
  message,
  onCellChange,
}: {
  column: LineItemsColumn;
  row: Row;
  rowIndex: number;
  tableId: string;
  rowId: string;
  message?: string;
  onCellChange: (colKey: string, value: string | boolean) => void;
}) {
  const t = useMessages();
  const cellId = `${tableId}-${rowId}-${column.key}`;
  const errorId = `${cellId}-error`;
  const cellLabel = t('form.lineItems.cellLabel', { label: column.label, index: rowIndex + 1 });
  const describedBy = message ? errorId : undefined;
  const invalid = Boolean(message);
  const value = row[column.key];

  return (
    <td key={column.key} className={invalid ? 'lq-line-items-cell-invalid' : undefined}>
      <LineItemsControl
        kind={column.kind}
        column={column}
        cellLabel={cellLabel}
        describedBy={describedBy}
        invalid={invalid}
        value={value}
        onCellChange={(next) => onCellChange(column.key, next)}
      />
      {message ? (
        <p id={errorId} className="lq-line-items-cell-error" role="alert">
          {message}
        </p>
      ) : null}
    </td>
  );
}

function LineItemsControl({
  kind,
  column,
  cellLabel,
  describedBy,
  invalid,
  value,
  onCellChange,
}: {
  kind: LineItemsColumnKind;
  column: LineItemsColumn;
  cellLabel: string;
  describedBy?: string;
  invalid: boolean;
  value: string | boolean | undefined;
  onCellChange: (value: string | boolean) => void;
}) {
  if (kind === 'checkbox') {
    return (
      <Checkbox
        aria-label={cellLabel}
        aria-describedby={describedBy}
        aria-invalid={invalid}
        checked={Boolean(value)}
        onChange={(checked) => onCellChange(checked)}
      />
    );
  }
  if (kind === 'select') {
    return (
      <Select
        aria-label={cellLabel}
        aria-describedby={describedBy}
        aria-invalid={invalid}
        status={invalid ? 'error' : ''}
        value={typeof value === 'string' ? value : undefined}
        options={column.options ?? []}
        onChange={(next) => onCellChange(next)}
      />
    );
  }
  return (
    <Input
      aria-label={cellLabel}
      aria-describedby={describedBy}
      aria-invalid={invalid}
      status={invalid ? 'error' : ''}
      value={typeof value === 'string' ? value : ''}
      onChange={(next) => onCellChange(next)}
    />
  );
}
