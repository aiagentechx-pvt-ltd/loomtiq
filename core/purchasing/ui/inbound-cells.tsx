import type { InboundBoardRow } from '@loomtiq/contracts';
import { formatPlainDate, StatusChip, textOrDash } from '@loomtiq/ui/form';
import { useBranchClock, useMessages } from '@loomtiq/ui/shell';
import { packageCountsText } from './package-counts';

/** Purchase order numbers joined in the order the server gave, or a dash when none. */
export function PurchaseOrdersCell({ numbers }: { numbers: readonly string[] }) {
  return <>{numbers.length === 0 ? textOrDash(null) : numbers.join(', ')}</>;
}

/** Declared package counts by type key, or a dash when none are declared. */
export function PackagesCell({ counts }: { counts: InboundBoardRow['packageCounts'] }) {
  const t = useMessages();
  return (
    <>
      {packageCountsText(counts, (count, typeKey) =>
        t('purchasing.row.packageCount', { count, type: typeKey }),
      )}
    </>
  );
}

/**
 * Expected arrival date, the server's Late marker, and when receiving started in the branch zone.
 * Never compares dates or decides lateness.
 */
export function ArrivalCell({ row }: { row: InboundBoardRow }) {
  const t = useMessages();
  const { formatDateTime } = useBranchClock();
  return (
    <>
      <div>
        {row.expectedArrivalDate === null
          ? textOrDash(null)
          : formatPlainDate(row.expectedArrivalDate)}
        {row.isLate ? (
          <>
            {' '}
            <StatusChip tone="error">{t('purchasing.row.late')}</StatusChip>
          </>
        ) : null}
      </div>
      {row.receivingStartedAt !== null ? (
        <div>
          {t('purchasing.row.receivingStarted', {
            dateTime: formatDateTime(row.receivingStartedAt),
          })}
        </div>
      ) : null}
    </>
  );
}
