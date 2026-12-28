import type { ProductionOrderRow } from '@loomtiq/contracts';
import { formatPlainDate, quantityText } from '@loomtiq/ui/form';
import { useMessages } from '@loomtiq/ui/shell';
import { itemText } from './item-text';
import { OrderStatusChip } from './order-status-chip';

export interface OrderTableProps {
  rows: readonly ProductionOrderRow[];
  onOpen: (orderId: string) => void;
}

function OrderTableRow({
  row,
  onOpen,
}: Omit<OrderTableProps, 'rows'> & { row: ProductionOrderRow }) {
  const t = useMessages();
  return (
    <tr>
      <td>
        <button
          type="button"
          className="lq-code-link"
          onClick={() => {
            onOpen(row.orderId);
          }}
        >
          {row.number ?? t('production.orders.noNumber')}
        </button>
      </td>
      <td>{itemText(row.item, row.variant)}</td>
      <td className="lq-qty">{quantityText(row.quantity)}</td>
      <td>
        <OrderStatusChip status={row.status} />
      </td>
      <td>{formatPlainDate(row.neededBy)}</td>
    </tr>
  );
}

/** One row per order; its number opens it. */
export function OrderTable({ rows, onOpen }: OrderTableProps) {
  const t = useMessages();
  return (
    <table className="lq-plan-table" aria-label={t('production.orders.title')}>
      <thead>
        <tr>
          <th scope="col">{t('production.orders.column.number')}</th>
          <th scope="col">{t('production.orders.column.item')}</th>
          <th scope="col" className="lq-qty">
            {t('production.orders.column.quantity')}
          </th>
          <th scope="col">{t('production.orders.column.status')}</th>
          <th scope="col">{t('production.orders.column.neededBy')}</th>
        </tr>
      </thead>
      <tbody>
        {rows.map((row) => (
          <OrderTableRow key={row.orderId} row={row} onOpen={onOpen} />
        ))}
      </tbody>
    </table>
  );
}
