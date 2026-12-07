import type { InboundBoardRow } from '@loomtiq/contracts';
import { textOrDash } from '@loomtiq/ui/form';
import { useMessages } from '@loomtiq/ui/shell';
import { ArrivalCell, PackagesCell, PurchaseOrdersCell } from './inbound-cells';
import { StageChip } from './stage-chip';

export interface InboundTableProps {
  rows: readonly InboundBoardRow[];
  onOpenRow: (row: InboundBoardRow) => void;
}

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
      <th scope="col">{t('purchasing.column.supplierDocument')}</th>
      <th scope="col" className="lq-qty">
        {t('purchasing.column.packages')}
      </th>
      <th scope="col">{t('purchasing.column.expectedArrival')}</th>
      <th scope="col">{t('purchasing.column.stage')}</th>
      <th scope="col">{t('purchasing.column.goodsReceipt')}</th>
      <th scope="col">{t('purchasing.column.vehicle')}</th>
      <th scope="col" className="lq-qty">
        {t('purchasing.column.lines')}
      </th>
    </tr>
  );
}

function InboundRow({
  row,
  onOpenRow,
}: {
  row: InboundBoardRow;
  onOpenRow: (row: InboundBoardRow) => void;
}) {
  const t = useMessages();
  return (
    <tr>
      <td>
        <button
          type="button"
          className="lq-code-link"
          onClick={() => {
            onOpenRow(row);
          }}
        >
          {row.expectedReceiptNumber ?? row.goodsReceiptNumber ?? t('purchasing.row.unnumbered')}
        </button>
      </td>
      <td>
        {row.supplier.code} {row.supplier.name}
      </td>
      <td>
        <PurchaseOrdersCell numbers={row.purchaseOrderNumbers} />
      </td>
      <td>{textOrDash(row.supplierDocumentRef)}</td>
      <td className="lq-qty">
        <PackagesCell counts={row.packageCounts} />
      </td>
      <td>
        <ArrivalCell row={row} />
      </td>
      <td>
        <StageChip stage={row.stage} />
      </td>
      <td>{textOrDash(row.goodsReceiptNumber)}</td>
      <td>{textOrDash(row.vehicleRef)}</td>
      <td className="lq-qty">{row.lineCount}</td>
    </tr>
  );
}

export function InboundTable({ rows, onOpenRow }: InboundTableProps) {
  const t = useMessages();
  return (
    <table className="lq-plan-table" aria-label={t('purchasing.title')}>
      <thead>
        <InboundHeaders />
      </thead>
      <tbody>
        {rows.map((row) => (
          <InboundRow key={rowKey(row)} row={row} onOpenRow={onOpenRow} />
        ))}
      </tbody>
    </table>
  );
}
