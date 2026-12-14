import type { StockCountRow, StockCountListQuery } from '@loomtiq/contracts';
import { formatPlainDate, StatusChip } from '@loomtiq/ui/form';
import { useMessages } from '@loomtiq/ui/shell';

type CountState = StockCountListQuery['state'];

const stateLabelKeys = {
  counting: 'inventory.stockCount.list.state.counting',
  review: 'inventory.stockCount.list.state.review',
  posted: 'inventory.stockCount.list.state.posted',
  cancelled: 'inventory.stockCount.list.state.cancelled',
} as const satisfies Record<NonNullable<CountState>, string>;

const stateTone = {
  counting: 'info',
  review: 'warning',
  posted: 'success',
  cancelled: 'neutral',
} as const satisfies Record<NonNullable<CountState>, 'info' | 'warning' | 'success' | 'neutral'>;

function placesLabel(places: StockCountRow['places']): string {
  return places.map((place) => place.code).join(' · ');
}

function openRow(stockCountId: string, onOpenCount: (id: string) => void) {
  onOpenCount(stockCountId);
}

function StockCountListRow({
  row,
  onOpenCount,
}: {
  row: StockCountRow;
  onOpenCount: (stockCountId: string) => void;
}) {
  const t = useMessages();
  return (
    <tr
      tabIndex={0}
      onClick={() => {
        openRow(row.stockCountId, onOpenCount);
      }}
      onKeyDown={(event) => {
        if (event.key === 'Enter' || event.key === ' ') {
          event.preventDefault();
          openRow(row.stockCountId, onOpenCount);
        }
      }}
    >
      <td>
        <button
          type="button"
          className="lq-code-link"
          onClick={(event) => {
            event.stopPropagation();
            openRow(row.stockCountId, onOpenCount);
          }}
        >
          {row.number}
        </button>
      </td>
      <td>{placesLabel(row.places)}</td>
      <td>
        <StatusChip tone={stateTone[row.state]}>{t(stateLabelKeys[row.state])}</StatusChip>
      </td>
      <td>
        {t('inventory.stockCount.progress', {
          counted: row.countedLineCount,
          total: row.lineCount,
        })}
      </td>
      <td>{formatPlainDate(row.openedOn)}</td>
      <td>{row.openedBy.name}</td>
    </tr>
  );
}

export function StockCountListTable({
  rows,
  onOpenCount,
}: {
  rows: readonly StockCountRow[];
  onOpenCount: (stockCountId: string) => void;
}) {
  const t = useMessages();
  return (
    <table className="lq-plan-table" aria-label={t('inventory.stockCount.list.table')}>
      <thead>
        <tr>
          <th scope="col">{t('inventory.stockCount.column.number')}</th>
          <th scope="col">{t('inventory.stockCount.column.places')}</th>
          <th scope="col">{t('inventory.stockCount.column.state')}</th>
          <th scope="col">{t('inventory.stockCount.column.progress')}</th>
          <th scope="col">{t('inventory.stockCount.column.openedOn')}</th>
          <th scope="col">{t('inventory.stockCount.column.openedBy')}</th>
        </tr>
      </thead>
      <tbody>
        {rows.map((row) => (
          <StockCountListRow key={row.stockCountId} row={row} onOpenCount={onOpenCount} />
        ))}
      </tbody>
    </table>
  );
}
