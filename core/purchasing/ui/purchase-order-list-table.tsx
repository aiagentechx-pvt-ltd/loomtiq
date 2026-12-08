import type { PurchaseOrderRow } from '@loomtiq/contracts';
import { formatPlainDate, StatusChip, textOrDash } from '@loomtiq/ui/form';
import { useMessages } from '@loomtiq/ui/shell';

export interface PurchaseOrderListTableProps {
  rows: readonly PurchaseOrderRow[];
  onOpenOrder: (row: PurchaseOrderRow) => void;
}

const statusTones = {
  draft: 'neutral',
  confirmed: 'success',
  cancelled: 'error',
  closed: 'neutral',
} as const;

const progressTones = {
  not_received: 'neutral',
  partly_received: 'info',
  fully_received: 'success',
} as const;

function Headers() {
  const t = useMessages();
  return (
    <tr>
      <th scope="col">{t('purchasing.orderList.column.number')}</th>
      <th scope="col">{t('purchasing.orderList.column.supplier')}</th>
      <th scope="col">{t('purchasing.orderList.column.orderDate')}</th>
      <th scope="col">{t('purchasing.orderList.column.status')}</th>
      <th scope="col">{t('purchasing.orderList.column.receiptProgress')}</th>
      <th scope="col" className="lq-qty">
        {t('purchasing.orderList.column.lines')}
      </th>
      <th scope="col">{t('purchasing.orderList.column.source')}</th>
    </tr>
  );
}

function OrderRow({
  row,
  onOpenOrder,
}: {
  row: PurchaseOrderRow;
  onOpenOrder: (row: PurchaseOrderRow) => void;
}) {
  const t = useMessages();
  const source =
    row.source === null
      ? textOrDash(null)
      : t('purchasing.orderList.source', {
          systemKey: row.source.systemKey,
          externalId: row.source.externalId,
        });
  return (
    <tr>
      <td>
        <button
          type="button"
          className="lq-code-link"
          onClick={() => {
            onOpenOrder(row);
          }}
        >
          {row.number ?? t('purchasing.orderList.row.unnumbered')}
        </button>
      </td>
      <td>
        {row.supplier.code} {row.supplier.name}
      </td>
      <td>{formatPlainDate(row.orderDate)}</td>
      <td>
        <StatusChip tone={statusTones[row.status]} dot>
          {t(`purchasing.orderList.status.${row.status}`)}
        </StatusChip>
      </td>
      <td>
        <StatusChip tone={progressTones[row.receiptProgress]} dot>
          {t(`purchasing.orderList.receiptProgress.${row.receiptProgress}`)}
        </StatusChip>
      </td>
      <td className="lq-qty">{row.lineCount}</td>
      <td>{source}</td>
    </tr>
  );
}

export function PurchaseOrderListTable({ rows, onOpenOrder }: PurchaseOrderListTableProps) {
  const t = useMessages();
  return (
    <table className="lq-plan-table" aria-label={t('purchasing.orderList.title')}>
      <thead>
        <Headers />
      </thead>
      <tbody>
        {rows.map((row) => (
          <OrderRow key={row.id} row={row} onOpenOrder={onOpenOrder} />
        ))}
      </tbody>
    </table>
  );
}
