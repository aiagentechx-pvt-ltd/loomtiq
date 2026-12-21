import { useId } from 'react';
import type { MessageKey } from '../i18n/en';
import { LineItemsAddBar, LineItemsBody } from './line-items-body';
import type { LineItemsColumn } from './line-items-types';

export type { LineItemsColumn, LineItemsColumnKind } from './line-items-types';

export interface LineItemsProps<Row extends Record<string, string | boolean>> {
  columns: readonly LineItemsColumn[];
  rows: readonly Row[];
  onChange: (rows: Row[]) => void;
  errors?: Readonly<Record<string, string>>;
  addLabelKey: MessageKey;
  createRow: () => Row;
  rowKey: (row: Row) => string;
}

export function LineItems<Row extends Record<string, string | boolean>>({
  columns,
  rows,
  onChange,
  errors,
  addLabelKey,
  createRow,
  rowKey,
}: LineItemsProps<Row>) {
  const tableId = useId();

  const updateCell = (index: number, colKey: string, value: string | boolean) => {
    const next = rows.map((row, rowIndex) =>
      rowIndex === index ? ({ ...row, [colKey]: value } as Row) : row,
    );
    onChange([...next]);
  };

  return (
    <div>
      <table className="lq-line-items" id={tableId}>
        <LineItemsBody
          columns={columns}
          rows={rows}
          tableId={tableId}
          errors={errors}
          rowKey={rowKey}
          onUpdateCell={updateCell}
          onRemoveRow={(index) => onChange(rows.filter((_, rowIndex) => rowIndex !== index))}
        />
      </table>
      <LineItemsAddBar addLabelKey={addLabelKey} onAdd={() => onChange([...rows, createRow()])} />
    </div>
  );
}
