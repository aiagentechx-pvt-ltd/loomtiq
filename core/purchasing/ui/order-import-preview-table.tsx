import type {
  OrderImportOrder,
  OrderImportRow,
  PurchaseOrderImportPreview,
} from '@loomtiq/contracts';
import { PlanTableCard, quantityText, Stack, StatusChip, textOrDash } from '@loomtiq/ui/form';
import { useMessages } from '@loomtiq/ui/shell';
import { MissingValuesNotice } from './missing-values-notice';
import { ImportIssueList } from './packing-list-preview-table';
import { UnusedHeadingsNotice } from './unused-headings-notice';

function orderTone(outcome: OrderImportOrder['outcome']): 'success' | 'warning' | 'error' {
  if (outcome === 'new') return 'success';
  if (outcome === 'already_arrived') return 'warning';
  return 'error';
}

function PreviewRows({ rows }: { rows: readonly OrderImportRow[] }) {
  const t = useMessages();
  return (
    <PlanTableCard label={t('purchasing.orderImport.rows')}>
      <table className="lq-plan-table" aria-label={t('purchasing.orderImport.rows')}>
        <thead>
          <tr>
            <th scope="col" className="lq-qty">
              {t('purchasing.orderImport.column.row')}
            </th>
            <th scope="col">{t('purchasing.orderImport.column.order')}</th>
            <th scope="col">{t('purchasing.orderImport.column.item')}</th>
            <th scope="col" className="lq-qty">
              {t('purchasing.orderImport.column.quantity')}
            </th>
            <th scope="col">{t('purchasing.orderImport.column.outcome')}</th>
            <th scope="col">{t('purchasing.orderImport.column.reason')}</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row.rowNumber}>
              <td className="lq-qty">{row.rowNumber}</td>
              <td>{textOrDash(row.orderNumber)}</td>
              <td>{textOrDash(row.itemCode)}</td>
              <td className="lq-qty">{quantityText(row.quantity)}</td>
              <td>
                <StatusChip tone={row.outcome === 'ready' ? 'success' : 'error'}>
                  {t(`purchasing.orderImport.rowOutcome.${row.outcome}`)}
                </StatusChip>
              </td>
              <td>
                <ImportIssueList issues={row.issues} />
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </PlanTableCard>
  );
}

function PreviewOrders({ orders }: { orders: readonly OrderImportOrder[] }) {
  const t = useMessages();
  return (
    <PlanTableCard label={t('purchasing.orderImport.orders')}>
      <table className="lq-plan-table" aria-label={t('purchasing.orderImport.orders')}>
        <thead>
          <tr>
            <th scope="col">{t('purchasing.orderImport.column.order')}</th>
            <th scope="col">{t('purchasing.orderImport.column.supplier')}</th>
            <th scope="col">{t('purchasing.orderImport.column.orderDate')}</th>
            <th scope="col" className="lq-qty">
              {t('purchasing.orderImport.column.lines')}
            </th>
            <th scope="col">{t('purchasing.orderImport.column.outcome')}</th>
          </tr>
        </thead>
        <tbody>
          {orders.map((order) => (
            <tr key={order.orderNumber}>
              <td>{order.orderNumber}</td>
              <td>
                {order.supplier === null
                  ? textOrDash(null)
                  : `${order.supplier.code} ${order.supplier.name}`}
              </td>
              <td>{textOrDash(order.orderDate)}</td>
              <td className="lq-qty">{order.lineCount}</td>
              <td>
                <StatusChip tone={orderTone(order.outcome)}>
                  {t(`purchasing.orderImport.orderOutcome.${order.outcome}`)}
                </StatusChip>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </PlanTableCard>
  );
}

/** File rows and grouped orders from a purchase-order import preview. */
export function OrderImportPreviewTable({ preview }: { preview: PurchaseOrderImportPreview }) {
  return (
    <Stack>
      <UnusedHeadingsNotice unusedHeadings={preview.unusedHeadings} />
      <MissingValuesNotice missingValues={preview.missingValues} />
      <PreviewRows rows={preview.rows} />
      <PreviewOrders orders={preview.orders} />
    </Stack>
  );
}
