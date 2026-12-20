import type { InboundBoardRow } from '@loomtiq/contracts';
import { textOrDash } from '@loomtiq/ui/form';
import { useMessages } from '@loomtiq/ui/shell';
import {
  ArrivalCell,
  PackagesCell,
  PurchaseOrdersCell,
  ReceiptCell,
  SlotColumnHeader,
  SlotReasons,
} from './inbound-cells';
import { InboundRowAction, type InboundRowHandlers } from './inbound-row-action';
import { StageChip } from './stage-chip';

export type InboundTableProps = InboundRowHandlers & {
  rows: readonly InboundBoardRow[];
};

/** A row always has an expected receipt or a goods receipt (the contract says so). */
function rowKey(row: InboundBoardRow): string {
  return `${row.expectedReceiptId ?? ''}/${row.goodsReceiptId ?? ''}`;
}

function InboundHeaders() {
  const t = useMessages();
  return (
    <tr>
      <th scope="col">{t('purchasing.column.expectedReceipt')}</th>
      <th scope="col">{t('purchasing.column.supplier')}</th>
      <th scope="col">{t('purchasing.column.purchaseOrder')}</th>
      <SlotColumnHeader label={t('purchasing.column.category')} column="category" />
      <th scope="col" className="lq-qty">
        {t('purchasing.column.packages')}
      </th>
      <th scope="col">{t('purchasing.column.arrival')}</th>
      <th scope="col">{t('purchasing.column.stage')}</th>
      <SlotColumnHeader label={t('purchasing.column.inspection')} column="inspection" />
      <SlotColumnHeader label={t('purchasing.column.connectedSystem')} column="connectedSystem" />
      <th scope="col">
        <span className="lq-sr-only">{t('purchasing.labels.rowActions')}</span>
      </th>
    </tr>
  );
}

function InboundRow({ row, handlers }: { row: InboundBoardRow; handlers: InboundRowHandlers }) {
  return (
    <tr>
      <td>
        <ReceiptCell
          row={row}
          onOpen={() => {
            handlers.onOpenRow(row);
          }}
        />
      </td>
      <td>
        {row.supplier.code} {row.supplier.name}
      </td>
      <td>
        <PurchaseOrdersCell
          numbers={row.purchaseOrderNumbers}
          supplierDocumentRef={row.supplierDocumentRef}
        />
      </td>
      <td>{textOrDash(null)}</td>
      <td className="lq-qty">
        <PackagesCell counts={row.packageCounts} />
      </td>
      <td>
        <ArrivalCell row={row} />
      </td>
      <td>
        <StageChip stage={row.stage} discrepancyCount={row.discrepancyCount} />
      </td>
      <td>{textOrDash(null)}</td>
      <td>{textOrDash(null)}</td>
      <td>
        <InboundRowAction row={row} handlers={handlers} />
      </td>
    </tr>
  );
}

export function InboundTable({ rows, ...handlers }: InboundTableProps) {
  const t = useMessages();
  return (
    <>
      <table className="lq-plan-table" aria-label={t('purchasing.title')}>
        <thead>
          <InboundHeaders />
        </thead>
        <tbody>
          {rows.map((row) => (
            <InboundRow key={rowKey(row)} row={row} handlers={handlers} />
          ))}
        </tbody>
      </table>
      <SlotReasons />
    </>
  );
}
