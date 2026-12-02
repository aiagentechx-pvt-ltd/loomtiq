import type { StockLine } from '@loomtiq/contracts';
import { useBranchClock, useMessages } from '@loomtiq/ui/shell';
import { quantityText, textOrDash } from '@loomtiq/ui/form';
import { StateChip, type StateLabels } from './state-chip';

export interface StockTableProps {
  rows: readonly StockLine[];
  labels: StateLabels;
  onOpen: (stockKeyId: string) => void;
}

export function StockTable({ rows, labels, onOpen }: StockTableProps) {
  const t = useMessages();
  const { formatDateTime } = useBranchClock();
  return (
    <table className="lq-plan-table" aria-label={t('inventory.title')}>
      <thead>
        <tr>
          <th scope="col">{t('inventory.column.item')}</th>
          <th scope="col">{t('inventory.column.variant')}</th>
          <th scope="col">{t('inventory.column.location')}</th>
          <th scope="col">{t('inventory.column.state')}</th>
          <th scope="col" className="lq-qty">
            {t('inventory.column.onHand')}
          </th>
          <th scope="col">{t('inventory.column.lot')}</th>
          <th scope="col">{t('inventory.column.handlingUnit')}</th>
          <th scope="col">{t('inventory.column.lastMovement')}</th>
        </tr>
      </thead>
      <tbody>
        {rows.map((line) => (
          <tr key={line.stockKeyId}>
            <td>
              <button
                type="button"
                className="lq-code-link"
                onClick={() => {
                  onOpen(line.stockKeyId);
                }}
              >
                {line.item.code}
              </button>{' '}
              {line.item.name}
            </td>
            <td>{textOrDash(line.variant?.code)}</td>
            <td>{line.location.code}</td>
            <td>
              <StateChip stateKey={line.stateKey} labels={labels} />
            </td>
            <td className="lq-qty">{quantityText(line.onHand)}</td>
            <td>{textOrDash(line.lot?.code)}</td>
            <td>{textOrDash(line.handlingUnit?.code)}</td>
            <td>{formatDateTime(line.lastMovementAt)}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}
