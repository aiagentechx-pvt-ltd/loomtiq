import { useCallback } from 'react';
import {
  purchaseOrderStatuses,
  receiptProgressStates,
  type PurchaseOrderDetail,
} from '@loomtiq/contracts';
import {
  EmptyState,
  ErrorState,
  FactList,
  formatPlainDate,
  FormSection,
  LoadingState,
  quantityText,
  StatusChip,
  useLoaded,
  type ChipTone,
  type FactListEntry,
} from '@loomtiq/ui/form';
import { PageFrame, useMessages, type Crumb } from '@loomtiq/ui/shell';
import type { DocumentHistoryApi } from './document-history-api';
import { DocumentHistorySection } from './document-history-section';
import type { PurchasingReceivingApi } from './purchasing-read-api';

export interface PurchaseOrderDetailScreenProps {
  api: Pick<PurchasingReceivingApi, 'purchaseOrder'>;
  purchaseOrderId: string;
  /** Without it the screen shows no history. */
  historyApi?: DocumentHistoryApi;
}

const detailCrumbs: Crumb[] = [
  { labelKey: 'nav.purchasing' },
  { labelKey: 'nav.purchasing.orders' },
];

const statusTones = {
  draft: 'neutral',
  confirmed: 'success',
  cancelled: 'error',
  closed: 'neutral',
} as const satisfies Record<(typeof purchaseOrderStatuses)[number], ChipTone>;

const progressTones = {
  not_received: 'neutral',
  partly_received: 'info',
  fully_received: 'success',
} as const satisfies Record<(typeof receiptProgressStates)[number], ChipTone>;

function orderNumberLabel(order: PurchaseOrderDetail, t: ReturnType<typeof useMessages>): string {
  return order.number === null || order.number === ''
    ? t('purchasing.row.unnumbered')
    : order.number;
}

function orderFactEntries(
  order: PurchaseOrderDetail,
  t: ReturnType<typeof useMessages>,
): FactListEntry[] {
  const sourceValue =
    order.source === null
      ? null
      : t('purchasing.orderDetail.sourceValue', {
          system: order.source.systemKey,
          externalId: order.source.externalId,
        });
  return [
    { key: 'number', label: t('purchasing.orderDetail.number'), value: orderNumberLabel(order, t) },
    {
      key: 'supplier',
      label: t('purchasing.orderDetail.supplier'),
      value: `${order.supplier.code} ${order.supplier.name}`,
    },
    {
      key: 'orderDate',
      label: t('purchasing.orderDetail.orderDate'),
      value: formatPlainDate(order.orderDate),
    },
    {
      key: 'status',
      label: t('purchasing.orderDetail.status'),
      value: (
        <StatusChip tone={statusTones[order.status]} dot>
          {t(`purchasing.orderDetail.status.${order.status}`)}
        </StatusChip>
      ),
    },
    {
      key: 'receiptProgress',
      label: t('purchasing.orderDetail.receiptProgress'),
      value: (
        <StatusChip tone={progressTones[order.receiptProgress]} dot>
          {t(`purchasing.orderDetail.progress.${order.receiptProgress}`)}
        </StatusChip>
      ),
    },
    { key: 'source', label: t('purchasing.orderDetail.source'), value: sourceValue },
    {
      key: 'revision',
      label: t('purchasing.orderDetail.revision'),
      value: String(order.revision),
    },
    { key: 'note', label: t('purchasing.orderDetail.note'), value: order.note, wide: true },
  ];
}

function OrderFacts({ order }: { order: PurchaseOrderDetail }) {
  const t = useMessages();
  return <FactList entries={orderFactEntries(order, t)} />;
}

function OrderLines({ order }: { order: PurchaseOrderDetail }) {
  const t = useMessages();
  return (
    <FormSection titleKey="purchasing.orderDetail.lines">
      <table className="lq-plan-table lq-field-wide" aria-label={t('purchasing.orderDetail.lines')}>
        <thead>
          <tr>
            <th scope="col">{t('purchasing.orderDetail.column.line')}</th>
            <th scope="col">{t('purchasing.orderDetail.column.item')}</th>
            <th scope="col" className="lq-qty">
              {t('purchasing.orderDetail.column.ordered')}
            </th>
            <th scope="col" className="lq-qty">
              {t('purchasing.orderDetail.column.received')}
            </th>
            <th scope="col" className="lq-qty">
              {t('purchasing.orderDetail.column.open')}
            </th>
          </tr>
        </thead>
        <tbody>
          {order.lines.map((line) => (
            <tr key={line.lineId}>
              <td>{line.lineNumber}</td>
              <td>
                {line.item.code} {line.item.name}
              </td>
              <td className="lq-qty">{quantityText(line.orderedQuantity)}</td>
              <td className="lq-qty">{quantityText(line.receivedQuantity)}</td>
              <td className="lq-qty">{quantityText(line.openQuantity)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </FormSection>
  );
}

function OrderBody({
  order,
  historyApi,
}: {
  order: PurchaseOrderDetail;
  historyApi: DocumentHistoryApi | undefined;
}) {
  const numberLabel = order.number === null || order.number === '' ? undefined : order.number;
  return (
    <PageFrame
      crumbs={[...detailCrumbs, ...(numberLabel ? [{ label: numberLabel }] : [])]}
      titleKey={
        numberLabel ? 'purchasing.orderDetail.heading' : 'purchasing.orderDetail.headingUnnumbered'
      }
      titleVars={numberLabel ? { number: numberLabel } : undefined}
    >
      <div className="lq-entity-page">
        <div className="lq-entity-card">
          <OrderFacts order={order} />
          <OrderLines order={order} />
          {historyApi === undefined ? null : (
            <DocumentHistorySection
              api={historyApi}
              target={{ kind: 'purchaseOrder', id: order.id }}
            />
          )}
        </div>
      </div>
    </PageFrame>
  );
}

/**
 * One purchase order: header facts (including source), and lines with ordered,
 * received and open quantities as the decimal strings the server sent. Branch and
 * events stay off the screen even when the payload carries them.
 */
export function PurchaseOrderDetailScreen({
  api,
  purchaseOrderId,
  historyApi,
}: PurchaseOrderDetailScreenProps) {
  const load = useCallback(() => api.purchaseOrder(purchaseOrderId), [api, purchaseOrderId]);
  const loaded = useLoaded(load);

  if (loaded.kind === 'loading') {
    return (
      <PageFrame crumbs={detailCrumbs} titleKey="purchasing.orderDetail.headingUnnumbered">
        <LoadingState />
      </PageFrame>
    );
  }
  if (loaded.kind === 'failed') {
    return (
      <PageFrame crumbs={detailCrumbs} titleKey="purchasing.orderDetail.headingUnnumbered">
        <ErrorState titleKey="purchasing.orderDetail.error" />
      </PageFrame>
    );
  }
  if (loaded.value === null) {
    return (
      <PageFrame crumbs={detailCrumbs} titleKey="purchasing.orderDetail.headingUnnumbered">
        <EmptyState kind="no-match" titleKey="purchasing.orderDetail.notFound" />
      </PageFrame>
    );
  }
  return <OrderBody order={loaded.value} historyApi={historyApi} />;
}
