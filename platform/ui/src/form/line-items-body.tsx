import type { MessageKey } from '../i18n/en';
import { useMessages } from '../provider/use-ui';
import { Button } from '../components/controls';
import type { LineItemsColumn } from './line-items-types';
import { LineItemsRow } from './line-items-row';

export function LineItemsBody<Row extends Record<string, string | boolean>>({
  columns,
  rows,
  tableId,
  errors,
  rowKey,
  onUpdateCell,
  onRemoveRow,
}: {
  columns: readonly LineItemsColumn[];
  rows: readonly Row[];
  tableId: string;
  errors?: Readonly<Record<string, string>>;
  rowKey: (row: Row) => string;
  onUpdateCell: (rowIndex: number, colKey: string, value: string | boolean) => void;
  onRemoveRow: (rowIndex: number) => void;
}) {
  const t = useMessages();
  const actionsHeadId = `${tableId}-actions`;

  return (
    <>
      <thead>
        <tr>
          {columns.map((column) => (
            <th
              key={column.key}
              scope="col"
              style={column.width ? { width: column.width } : undefined}
            >
              {column.label}
            </th>
          ))}
          <th id={actionsHeadId} scope="col">
            <span className="lq-sr-only">{t('form.lineItems.actions')}</span>
          </th>
        </tr>
      </thead>
      <tbody>
        {rows.map((row, index) => {
          const id = rowKey(row);
          return (
            <LineItemsRow
              key={id}
              columns={columns}
              row={row}
              index={index}
              tableId={tableId}
              rowId={id}
              errors={errors}
              onUpdateCell={(colKey, value) => onUpdateCell(index, colKey, value)}
              onRemoveRow={() => onRemoveRow(index)}
            />
          );
        })}
      </tbody>
    </>
  );
}

export function LineItemsAddBar({
  addLabelKey,
  onAdd,
}: {
  addLabelKey: MessageKey;
  onAdd: () => void;
}) {
  const t = useMessages();
  return (
    <div className="lq-actions lq-line-items-bar">
      <Button onClick={onAdd}>{t(addLabelKey)}</Button>
    </div>
  );
}
