import { useCallback, useState, type ReactNode } from 'react';
import type { SupplierPortalOrderDetail, SupplierPortalOrderLine } from '@loomtiq/contracts';
import { compareDecimal, parseDecimal, plainString } from '@loomtiq/decimal';
import {
  EmptyState,
  ErrorState,
  FactList,
  formatPlainDate,
  FormSection,
  LoadingState,
  PlanTableCard,
  quantityText,
  StatusChip,
  textOrDash,
  useLoaded,
  type ChipTone,
} from '@loomtiq/ui/form';
import { PageFrame, useMessages, type MessageKey } from '@loomtiq/ui/shell';
import type { SupplierPortalApi } from './supplier-portal-api';
import { portalRead } from './supplier-portal-read';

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
  received: { tone: 'success', key: 'purchasing.orderDetail.progress.fully_received' },
  closed: { tone: 'neutral', key: 'purchasing.supplierPortal.order.lineStatus.closed' },
  cancelled: { tone: 'error', key: 'purchasing.supplierPortal.order.lineStatus.cancelled' },
} as const satisfies Record<
  SupplierPortalOrderLine['status'] | 'received',
  { tone: ChipTone; key: MessageKey }
>;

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

/** The server keeps a fully received line `open`; the supplier has nothing left to send on it. */
function lineStatusOf(line: SupplierPortalOrderLine): keyof typeof lineStatusWords {
  const isReceived = line.status === 'open' && compareDecimal(line.openQuantity.value, '0') === 0;
  return isReceived ? 'received' : line.status;
}

/** Trailing zeros after the last significant decimal are removed; the amount is never rounded. */
function unitPriceText(
  unitPrice: SupplierPortalOrderLine['unitPrice'],
  t: ReturnType<typeof useMessages>,
): string {
  if (unitPrice === null) {
    return '';
  }
  return t('purchasing.supplierPortal.order.price', {
    amount: plainString(parseDecimal(unitPrice.amount)),
    currency: unitPrice.currency,
    unit: unitPrice.unit,
  });
}

function OrderLineRow({ line }: { line: SupplierPortalOrderLine }) {
  const t = useMessages();
  const word = lineStatusWords[lineStatusOf(line)];
  return (
    <tr>
      <td>{line.lineNumber}</td>
      <td>
        {line.item.code} {line.item.name}
      </td>
      <td className="lq-qty">{quantityText(line.orderedQuantity)}</td>
      <td className="lq-qty">{quantityText(line.receivedQuantity)}</td>
      {/* Nothing more is wanted on a closed or cancelled line, whatever was not received. */}
      <td className="lq-qty">{quantityText(line.status === 'open' ? line.openQuantity : null)}</td>
      <td className="lq-qty">{unitPriceText(line.unitPrice, t)}</td>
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
      <div className="lq-field-wide">
        <PlanTableCard label={t('purchasing.supplierPortal.order.linesRegion')}>
          <table className="lq-plan-table" aria-label={t('purchasing.orderDetail.lines')}>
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
                <th scope="col" className="lq-qty">
                  {t('purchasing.supplierPortal.order.unitPrice')}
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
        </PlanTableCard>
      </div>
    </FormSection>
  );
}

/** The page before there is an order to name. */
function UnnumberedPage({ homeHref, children }: { homeHref: string; children: ReactNode }) {
  return (
    <PageFrame
      crumbs={[
        { labelKey: 'purchasing.supplierPortal.crumb', href: homeHref },
        { labelKey: 'purchasing.orderDetail.headingUnnumbered' },
      ]}
      titleKey="purchasing.orderDetail.headingUnnumbered"
    >
      {children}
    </PageFrame>
  );
}

function OrderPage({
  order,
  branchNames,
  homeHref,
}: Pick<SupplierOrderScreenProps, 'branchNames' | 'homeHref'> & {
  order: SupplierPortalOrderDetail;
}) {
  const { number } = order.purchaseOrder;
  return (
    <PageFrame
      crumbs={[{ labelKey: 'purchasing.supplierPortal.crumb', href: homeHref }, { label: number }]}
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

function OrderRead({
  api,
  purchaseOrderId,
  branchNames,
  homeHref,
  onBack,
  onRetry,
}: SupplierOrderScreenProps & { onRetry: () => void }) {
  const load = useCallback(() => portalRead(api.order(purchaseOrderId)), [api, purchaseOrderId]);
  const read = useLoaded(load);

  if (read.kind === 'loading') {
    return (
      <UnnumberedPage homeHref={homeHref}>
        <LoadingState />
      </UnnumberedPage>
    );
  }
  if (read.kind === 'failed') {
    return (
      <UnnumberedPage homeHref={homeHref}>
        <ErrorState titleKey="purchasing.orderDetail.error" onRetry={onRetry} />
      </UnnumberedPage>
    );
  }
  if (read.value.kind === 'limited') {
    return (
      <UnnumberedPage homeHref={homeHref}>
        <ErrorState
          titleKey="purchasing.supplierHome.errorMessage"
          titleVars={{ message: read.value.message }}
          onRetry={onRetry}
        />
      </UnnumberedPage>
    );
  }
  const order = read.value.value;
  if (order === null) {
    return (
      <UnnumberedPage homeHref={homeHref}>
        <EmptyState
          kind="no-match"
          titleKey="purchasing.orderDetail.notFound"
          actionKey="purchasing.supplierPortal.order.back"
          onAction={onBack}
        />
      </UnnumberedPage>
    );
  }
  return <OrderPage order={order} branchNames={branchNames} homeHref={homeHref} />;
}

/** One confirmed order of the signed-in supplier: its lines with ordered, received and open quantities, and each line's unit price. */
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
