import type { InboundBoardRow } from '@loomtiq/contracts';
import { formatPlainDate, textOrDash } from '@loomtiq/ui/form';
import { useMessages } from '@loomtiq/ui/shell';
import { StageChip } from './stage-chip';

export interface InboundTableProps {
  rows: readonly InboundBoardRow[];
  onOpenRow: (row: InboundBoardRow) => void;
}

/** A row always has an expected receipt or a goods receipt (the contract says so). */
function rowKey(row: InboundBoardRow): string {
  return `${row.expectedReceiptId ?? ''}/${row.goodsReceiptId ?? ''}`;
}

export function InboundTable({ rows, onOpenRow }: InboundTableProps) {
  const t = useMessages();
  return (
    <table className="lq-plan-table" aria-label={t('purchasing.title')}>
      <thead>
        <tr>
          <th scope="col">{t('purchasing.column.expectedReceipt')}</th>
          <th scope="col">{t('purchasing.column.supplier')}</th>
          <th scope="col">{t('purchasing.column.supplierDocument')}</th>
          <th scope="col" className="lq-qty">
            {t('purchasing.column.declaredUnits')}
          </th>
          <th scope="col">{t('purchasing.column.expectedArrival')}</th>
          <th scope="col">{t('purchasing.column.stage')}</th>
          <th scope="col">{t('purchasing.column.goodsReceipt')}</th>
          <th scope="col">{t('purchasing.column.vehicle')}</th>
          <th scope="col" className="lq-qty">
            {t('purchasing.column.lines')}
          </th>
        </tr>
      </thead>
      <tbody>
        {rows.map((row) => (
          <tr key={rowKey(row)}>
            <td>
              <button
                type="button"
                className="lq-code-link"
                onClick={() => {
                  onOpenRow(row);
                }}
              >
                {row.expectedReceiptNumber ??
                  row.goodsReceiptNumber ??
                  t('purchasing.row.unnumbered')}
              </button>
            </td>
            <td>
              {row.supplier.code} {row.supplier.name}
            </td>
            <td>{textOrDash(row.supplierDocumentRef)}</td>
            <td className="lq-qty">{row.declaredUnitCount}</td>
            <td>
              {row.expectedArrivalDate === null
                ? textOrDash(null)
                : formatPlainDate(row.expectedArrivalDate)}
            </td>
            <td>
              <StageChip stage={row.stage} />
            </td>
            <td>{textOrDash(row.goodsReceiptNumber)}</td>
            <td>{textOrDash(row.vehicleRef)}</td>
            <td className="lq-qty">{row.lineCount}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}
