import { useCallback, useState } from 'react';
import type { SupplierPortalOrderDetail, SupplierPortalOrderLine } from '@loomtiq/contracts';
import {
  EmptyState,
  ErrorState,
  FactList,
  formatPlainDate,
  FormSection,
  LoadingState,
  quantityText,
  StatusChip,
  textOrDash,
  useLoaded,
  type ChipTone,
} from '@loomtiq/ui/form';
import { PageFrame, useMessages, type Crumb, type MessageKey } from '@loomtiq/ui/shell';
import type { SupplierPortalApi } from './supplier-portal-api';

export interface SupplierOrderScreenProps {
  api: Pick<SupplierPortalApi, 'order'>;
  purchaseOrderId: string;
  /** Branch names by id; a branch missing here shows its id. */
  branchNames: Readonly<Record<string, string>>;
  /** Where the portal crumb leads. */
  homeHref: string;
  onBack: () => void;
}

const lineStatusWords = {
  open: { tone: 'info', key: 'purchasing.supplierPortal.order.lineStatus.open' },
  closed: { tone: 'neutral', key: 'purchasing.supplierPortal.order.lineStatus.closed' },
  cancelled: { tone: 'error', key: 'purchasing.supplierPortal.order.lineStatus.cancelled' },
} as const satisfies Record<SupplierPortalOrderLine['status'], { tone: ChipTone; key: MessageKey }>;

function OrderFacts({
  order,
  branchName,
}: {
  order: SupplierPortalOrderDetail;
  branchName: string;
}) {
  const t = useMessages();
  return (
    <FactList
      entries={[
        {
          key: 'number',
          label: t('purchasing.orderDetail.number'),
          value: order.purchaseOrder.number,
        },
        {
          key: 'orderDate',
          label: t('purchasing.orderDetail.orderDate'),
          value: formatPlainDate(order.orderDate),
        },
        {
          key: 'branch',
          label: t('purchasing.supplierPortal.order.branch'),
          value: branchName,
        },
      ]}
    />
  );
}

function OrderLineRow({ line }: { line: SupplierPortalOrderLine }) {
  const t = useMessages();
  const word = lineStatusWords[line.status];
  return (
    <tr>
      <td>{line.lineNumber}</td>
      <td>
        {line.item.code} {line.item.name}
      </td>
      <td className="lq-qty">{quantityText(line.orderedQuantity)}</td>
      <td className="lq-qty">{quantityText(line.receivedQuantity)}</td>
      {/* Nothing more is wanted on a closed or cancelled line, whatever was not received. */}
      <td className="lq-qty">
        {textOrDash(line.status === 'open' ? quantityText(line.openQuantity) : null)}
      </td>
      <td>{textOrDash(line.expectedDate === null ? null : formatPlainDate(line.expectedDate))}</td>
      <td>
        <StatusChip tone={word.tone} dot>
          {t(word.key)}
        </StatusChip>
      </td>
    </tr>
  );
}

function OrderLines({ lines }: { lines: readonly SupplierPortalOrderLine[] }) {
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
            <th scope="col">{t('purchasing.supplierPortal.order.expected')}</th>
            <th scope="col">{t('purchasing.supplierPortal.order.lineStatus')}</th>
          </tr>
        </thead>
        <tbody>
          {lines.map((line) => (
            <OrderLineRow key={line.lineId} line={line} />
          ))}
        </tbody>
      </table>
    </FormSection>
  );
}

function OrderRead({
  api,
  purchaseOrderId,
  branchNames,
  homeHref,
  onBack,
  onRetry,
}: SupplierOrderScreenProps & { onRetry: () => void }) {
  const load = useCallback(() => api.order(purchaseOrderId), [api, purchaseOrderId]);
  const read = useLoaded(load);
  const portalCrumb: Crumb = { labelKey: 'purchasing.supplierPortal.crumb', href: homeHref };

  if (read.kind === 'ready' && read.value !== null) {
    const order = read.value;
    const { number } = order.purchaseOrder;
    return (
      <PageFrame
        crumbs={[portalCrumb, { label: number }]}
        titleKey="purchasing.orderDetail.heading"
        titleVars={{ number }}
      >
        <div className="lq-entity-page">
          <div className="lq-entity-card">
            <OrderFacts order={order} branchName={branchNames[order.branchId] ?? order.branchId} />
            <OrderLines lines={order.lines} />
          </div>
        </div>
      </PageFrame>
    );
  }
  return (
    <PageFrame
      crumbs={[portalCrumb, { labelKey: 'purchasing.orderDetail.headingUnnumbered' }]}
      titleKey="purchasing.orderDetail.headingUnnumbered"
    >
      {read.kind === 'loading' ? <LoadingState /> : null}
      {read.kind === 'failed' ? (
        <ErrorState titleKey="purchasing.orderDetail.error" onRetry={onRetry} />
      ) : null}
      {read.kind === 'ready' ? (
        <EmptyState
          kind="no-match"
          titleKey="purchasing.orderDetail.notFound"
          actionKey="purchasing.supplierPortal.order.back"
          onAction={onBack}
        />
      ) : null}
    </PageFrame>
  );
}

/** One confirmed order of the signed-in supplier: its lines with ordered, received and open quantities, no price. */
export function SupplierOrderScreen(props: SupplierOrderScreenProps) {
  const [attempt, setAttempt] = useState(0);
  return (
    <OrderRead
      key={attempt}
      {...props}
      onRetry={() => {
        setAttempt((previous) => previous + 1);
      }}
    />
  );
}
