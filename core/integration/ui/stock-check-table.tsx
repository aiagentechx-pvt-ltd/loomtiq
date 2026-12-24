import { useMemo, useState } from 'react';
import type { StockCheck } from '@loomtiq/contracts';
import { Button, PlanTableCard, quantityText, StatusChip, type ChipTone } from '@loomtiq/ui/form';
import { useMessages, type MessageKey } from '@loomtiq/ui/shell';
import { countText } from './integration-words';
import { largestDifferenceFirst, type StockCheckRow } from './stock-check-rows';

/** A check can list thousands of rows, more than a page can draw at once. */
const ROWS_AT_A_TIME = 100;

const resultLooks = {
  mismatched: { tone: 'error', wordKey: 'integration.reconcile.result.mismatched' },
  in_flight: { tone: 'info', wordKey: 'integration.reconcile.result.inFlight' },
  unit_differs: { tone: 'warning', wordKey: 'integration.reconcile.result.unitDiffers' },
  only_here: { tone: 'error', wordKey: 'integration.reconcile.result.onlyHere' },
  only_there: { tone: 'error', wordKey: 'integration.reconcile.result.onlyThere' },
} as const satisfies Record<StockCheckRow['result'], { tone: ChipTone; wordKey: MessageKey }>;

/** With its sign, so it is plain on which side there is more. */
function differenceText({ difference }: StockCheckRow): string {
  if (difference === null) {
    return quantityText(null);
  }
  const sign = difference.value.startsWith('-') ? '' : '+';
  return quantityText({ ...difference, value: `${sign}${difference.value}` });
}

function CheckRow({ row }: { row: StockCheckRow }) {
  const t = useMessages();
  const look = resultLooks[row.result];
  return (
    <tr>
      <td>{row.itemCode}</td>
      <td>{row.locationCode}</td>
      <td className="lq-qty">{quantityText(row.here)}</td>
      <td className="lq-qty">{quantityText(row.there)}</td>
      <td className="lq-qty">{differenceText(row)}</td>
      <td>
        <StatusChip tone={look.tone}>{t(look.wordKey)}</StatusChip>
      </td>
    </tr>
  );
}

/** What does not match, the largest difference first. */
export function StockCheckTable({ rows }: { rows: StockCheck['rows'] }) {
  const t = useMessages();
  const [shownCount, setShownCount] = useState(ROWS_AT_A_TIME);
  const sortedRows = useMemo(() => largestDifferenceFirst(rows), [rows]);
  const hiddenCount = rows.length - shownCount;
  return (
    <PlanTableCard
      label={t('integration.reconcile.table')}
      footer={
        hiddenCount > 0 ? (
          <Button onClick={() => setShownCount(shownCount + ROWS_AT_A_TIME)}>
            {t('integration.reconcile.showMore', { count: countText(hiddenCount) })}
          </Button>
        ) : undefined
      }
    >
      <table className="lq-plan-table" aria-label={t('integration.reconcile.table')}>
        <thead>
          <tr>
            <th scope="col">{t('integration.reconcile.column.item')}</th>
            <th scope="col">{t('integration.reconcile.column.location')}</th>
            <th scope="col" className="lq-qty">
              {t('integration.reconcile.column.here')}
            </th>
            <th scope="col" className="lq-qty">
              {t('integration.reconcile.column.there')}
            </th>
            <th scope="col" className="lq-qty">
              {t('integration.reconcile.column.difference')}
            </th>
            <th scope="col">{t('integration.reconcile.column.result')}</th>
          </tr>
        </thead>
        <tbody>
          {sortedRows.slice(0, shownCount).map((row) => (
            <CheckRow key={`${row.itemCode}:${row.locationCode}`} row={row} />
          ))}
        </tbody>
      </table>
    </PlanTableCard>
  );
}
