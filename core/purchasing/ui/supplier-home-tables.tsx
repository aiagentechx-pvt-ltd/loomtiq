import type { SupplierPortalHome } from '@loomtiq/contracts';
import {
  Button,
  EmptyState,
  formatPlainDate,
  PlanTableCard,
  StatusChip,
  textOrDash,
  type ChipTone,
} from '@loomtiq/ui/form';
import { useMessages, type MessageKey } from '@loomtiq/ui/shell';

type Order = SupplierPortalHome['orders'][number];
type Shipment = SupplierPortalHome['shipments'][number];

export interface SupplierHomeTablesProps {
  home: SupplierPortalHome;
  /** Branch names by id; a branch missing here shows its id. */
  branchNames: Readonly<Record<string, string>>;
  onOpenGatePass: (expectedReceiptId: string) => void;
  /** Opens one order; without it the order number is plain text. */
  onOpenOrder?: (purchaseOrderId: string) => void;
}

const statusWords = {
  draft: { tone: 'neutral', key: 'purchasing.supplierHome.status.draft' },
  submitted: { tone: 'info', key: 'purchasing.supplierHome.status.submitted' },
  voided: { tone: 'error', key: 'purchasing.supplierHome.status.voided' },
  received: { tone: 'success', key: 'purchasing.supplierHome.status.received' },
} as const satisfies Record<
  Shipment['expectedReceipt']['status'],
  { tone: ChipTone; key: MessageKey }
>;

function OrderRow({
  order,
  branchName,
  onOpenOrder,
}: Pick<SupplierHomeTablesProps, 'onOpenOrder'> & { order: Order; branchName: string }) {
  const { id, number } = order.purchaseOrder;
  return (
    <tr>
      <td>
        {onOpenOrder ? (
          <button type="button" className="lq-code-link" onClick={() => onOpenOrder(id)}>
            {number}
          </button>
        ) : (
          number
        )}
      </td>
      <td>{branchName}</td>
      <td>{formatPlainDate(order.orderDate)}</td>
      <td className="lq-qty">{order.lineCount}</td>
      <td className="lq-qty">{order.openLineCount}</td>
      <td>
        {textOrDash(
          order.nextExpectedDate === null ? null : formatPlainDate(order.nextExpectedDate),
        )}
      </td>
    </tr>
  );
}

function OrdersTable({
  orders,
  branchNames,
  onOpenOrder,
}: Pick<SupplierHomeTablesProps, 'branchNames' | 'onOpenOrder'> & { orders: readonly Order[] }) {
  const t = useMessages();
  return (
    <PlanTableCard label={t('purchasing.supplierHome.orders.region')}>
      {orders.length === 0 ? (
        <EmptyState kind="nothing-yet" titleKey="purchasing.supplierHome.orders.empty" compact />
      ) : (
        <table className="lq-plan-table" aria-label={t('purchasing.supplierHome.orders.title')}>
          <thead>
            <tr>
              <th scope="col">{t('purchasing.supplierHome.orders.order')}</th>
              <th scope="col">{t('purchasing.supplierHome.orders.branch')}</th>
              <th scope="col">{t('purchasing.supplierHome.orders.orderDate')}</th>
              <th scope="col" className="lq-qty">
                {t('purchasing.supplierHome.orders.lines')}
              </th>
              <th scope="col" className="lq-qty">
                {t('purchasing.supplierHome.orders.openLines')}
              </th>
              <th scope="col">{t('purchasing.supplierHome.orders.nextExpected')}</th>
            </tr>
          </thead>
          <tbody>
            {orders.map((order) => (
              <OrderRow
                key={order.purchaseOrder.id}
                order={order}
                branchName={branchNames[order.branchId] ?? order.branchId}
                onOpenOrder={onOpenOrder}
              />
            ))}
          </tbody>
        </table>
      )}
    </PlanTableCard>
  );
}

function ShipmentRow({
  shipment,
  onOpenGatePass,
}: {
  shipment: Shipment;
  onOpenGatePass: (id: string) => void;
}) {
  const t = useMessages();
  const { expectedReceipt } = shipment;
  const name = expectedReceipt.number ?? shipment.supplierDocumentRef;
  const word = statusWords[expectedReceipt.status];
  // A submitted shipment opens the sheet to issue its pass; any shipment with a pass opens it to print.
  const canOpenGatePass = expectedReceipt.status === 'submitted' || shipment.gatePass !== null;
  return (
    <tr>
      <td>{textOrDash(name)}</td>
      <td>{textOrDash(shipment.purchaseOrderNumbers.join(', '))}</td>
      <td className="lq-qty">{shipment.packageCount}</td>
      <td>{textOrDash(shipment.vehicleRef)}</td>
      <td>
        <StatusChip tone={word.tone} dot>
          {t(word.key)}
        </StatusChip>
      </td>
      <td>
        {canOpenGatePass ? (
          <Button
            size="small"
            aria-label={t('purchasing.supplierHome.shipments.gatePassFor', {
              shipment: textOrDash(name),
            })}
            onClick={() => {
              onOpenGatePass(expectedReceipt.id);
            }}
          >
            {t('purchasing.supplierHome.shipments.gatePass')}
          </Button>
        ) : null}
      </td>
    </tr>
  );
}

function ShipmentsTable({
  shipments,
  onOpenGatePass,
}: Pick<SupplierHomeTablesProps, 'onOpenGatePass'> & { shipments: readonly Shipment[] }) {
  const t = useMessages();
  return (
    <PlanTableCard label={t('purchasing.supplierHome.shipments.region')}>
      {shipments.length === 0 ? (
        <EmptyState kind="nothing-yet" titleKey="purchasing.supplierHome.shipments.empty" compact />
      ) : (
        <table className="lq-plan-table" aria-label={t('purchasing.supplierHome.shipments.title')}>
          <thead>
            <tr>
              <th scope="col">{t('purchasing.supplierHome.shipments.packingList')}</th>
              <th scope="col">{t('purchasing.supplierHome.shipments.orders')}</th>
              <th scope="col" className="lq-qty">
                {t('purchasing.supplierHome.shipments.packages')}
              </th>
              <th scope="col">{t('purchasing.supplierHome.shipments.vehicle')}</th>
              <th scope="col">{t('purchasing.supplierHome.shipments.status')}</th>
              <th scope="col">{t('purchasing.supplierHome.shipments.gatePass')}</th>
            </tr>
          </thead>
          <tbody>
            {shipments.map((shipment) => (
              <ShipmentRow
                key={shipment.expectedReceipt.id}
                shipment={shipment}
                onOpenGatePass={onOpenGatePass}
              />
            ))}
          </tbody>
        </table>
      )}
    </PlanTableCard>
  );
}

/** The two tables of the supplier home: its purchase orders and its shipments. */
export function SupplierHomeTables({
  home,
  branchNames,
  onOpenGatePass,
  onOpenOrder,
}: SupplierHomeTablesProps) {
  const t = useMessages();
  return (
    <>
      <h2>{t('purchasing.supplierHome.orders.title')}</h2>
      <OrdersTable orders={home.orders} branchNames={branchNames} onOpenOrder={onOpenOrder} />
      <h2>{t('purchasing.supplierHome.shipments.title')}</h2>
      <ShipmentsTable shipments={home.shipments} onOpenGatePass={onOpenGatePass} />
    </>
  );
}
