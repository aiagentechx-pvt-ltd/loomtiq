import type { GateStopSummary, InboundBoardRow } from '@loomtiq/contracts';
import { formatPlainDate, StatusChip, textOrDash } from '@loomtiq/ui/form';
import { useBranchClock, useMessages, type MessageKey } from '@loomtiq/ui/shell';
import { packageCountsText } from './package-counts';
import { StageChip } from './stage-chip';

/** A smaller line under the main value of a cell, shown only when there is something to say. */
function SecondLine({ text }: { text: string | null }) {
  return text === null ? null : <div className="lq-field-hint">{text}</div>;
}

/** The number a row is named by, so every link to it says which receipt it opens. */
export function receiptNumberOf(row: InboundBoardRow, t: ReturnType<typeof useMessages>): string {
  return row.expectedReceiptNumber ?? row.goodsReceiptNumber ?? t('purchasing.row.unnumbered');
}

/** The expected receipt number opens the row; the goods receipt number sits under it. */
export function ReceiptCell({ row, onOpen }: { row: InboundBoardRow; onOpen: () => void }) {
  const t = useMessages();
  const number = receiptNumberOf(row, t);
  const goodsReceiptLine = row.expectedReceiptNumber === null ? null : row.goodsReceiptNumber;
  return (
    <>
      <button type="button" className="lq-code-link" onClick={onOpen}>
        {number}
      </button>
      <SecondLine text={goodsReceiptLine} />
    </>
  );
}

/** Purchase order numbers in the order the server gave, with the supplier document under them. */
export function PurchaseOrdersCell({
  numbers,
  supplierDocumentRef,
}: {
  numbers: readonly string[];
  supplierDocumentRef: string | null;
}) {
  return (
    <>
      <div>{numbers.length === 0 ? textOrDash(null) : numbers.join(', ')}</div>
      <SecondLine text={supplierDocumentRef} />
    </>
  );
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
 * When it was confirmed, when the vehicle arrived (in the branch zone), or the date it is expected,
 * with the server's Late marker. The vehicle is the second line. Never decides lateness.
 */
export function ArrivalCell({ row }: { row: InboundBoardRow }) {
  const t = useMessages();
  const { formatDateTime } = useBranchClock();
  return (
    <>
      <div>
        {arrivalText(row, t, formatDateTime)}
        {row.isLate ? (
          <>
            {' '}
            <StatusChip tone="error">{t('purchasing.row.late')}</StatusChip>
          </>
        ) : null}
      </div>
      <SecondLine text={row.vehicleRef} />
    </>
  );
}

function arrivalText(
  row: InboundBoardRow,
  t: ReturnType<typeof useMessages>,
  formatDateTime: (instant: string) => string,
): string {
  if (row.confirmedAt !== null) {
    return t('purchasing.row.confirmed', { dateTime: formatDateTime(row.confirmedAt) });
  }
  if (row.arrivedAt !== null) {
    return t('purchasing.row.arrived', { dateTime: formatDateTime(row.arrivedAt) });
  }
  if (row.expectedArrivalDate === null) {
    return textOrDash(null);
  }
  return t('purchasing.row.eta', { date: formatPlainDate(row.expectedArrivalDate) });
}

/** The stage, with what is still expected and the newest stop of its vehicle at the gate under it. */
export function StageCell({ row }: { row: InboundBoardRow }) {
  const t = useMessages();
  return (
    <>
      <StageChip stage={row.stage} discrepancyCount={row.discrepancyCount} />
      <SecondLine text={stillExpectedText(row, t)} />
      {row.gateStop ? <GateStopChip stop={row.gateStop} /> : null}
    </>
  );
}

/** The packages and lines of a part received delivery that are still to come, and since when. */
function stillExpectedText(row: InboundBoardRow, t: ReturnType<typeof useMessages>): string | null {
  const { stillExpectedLineCount: lineCount, stillExpectedPackageCount: packageCount } = row;
  if (!lineCount) {
    return null;
  }
  const lines =
    lineCount === 1
      ? t('purchasing.inbound.stillExpected.lines.one')
      : t('purchasing.inbound.stillExpected.lines.many', { count: lineCount });
  const packages =
    packageCount === 1
      ? t('purchasing.inbound.stillExpected.packages.one')
      : t('purchasing.inbound.stillExpected.packages.many', { count: packageCount });
  const rest =
    packageCount === 0
      ? lines
      : t('purchasing.inbound.stillExpected.packagesInLines', { packages, lines });
  // The first part has no date when it was confirmed before its business date was kept.
  return row.stillExpectedSince === null
    ? t('purchasing.inbound.stillExpected.undated', { rest })
    : t('purchasing.inbound.stillExpected', {
        rest,
        since: formatPlainDate(row.stillExpectedSince),
      });
}

/** Why the vehicle did not come in, and when. A vehicle that was let in has nothing to explain. */
function GateStopChip({ stop }: { stop: GateStopSummary }) {
  const t = useMessages();
  const { formatDateTime } = useBranchClock();
  if (stop.status === 'let_in') {
    return null;
  }
  const isHeld = stop.status === 'held';
  return (
    <div>
      <StatusChip tone={isHeld ? 'warning' : 'error'}>
        {t(isHeld ? 'purchasing.inbound.gateStop.held' : 'purchasing.inbound.gateStop.turnedAway', {
          reason: stop.reasonLabel ?? stop.reasonCode,
          dateTime: formatDateTime(stop.decidedAt ?? stop.stoppedAt),
        })}
      </StatusChip>
    </div>
  );
}

/** The columns the board shows before their data exists, each with the one reason it is empty. */
export const slotColumns = {
  category: { reasonId: 'inbound-category-reason', reasonKey: 'purchasing.row.notBuilt.category' },
  inspection: {
    reasonId: 'inbound-inspection-reason',
    reasonKey: 'purchasing.row.notBuilt.inspection',
  },
  connectedSystem: {
    reasonId: 'inbound-connected-system-reason',
    reasonKey: 'purchasing.row.notBuilt.connectedSystem',
  },
} as const satisfies Record<string, { reasonId: string; reasonKey: MessageKey }>;

/** A header whose column is empty for a reason; the reason is said once, in `SlotReasons`. */
export function SlotColumnHeader({
  label,
  column,
}: {
  label: string;
  column: keyof typeof slotColumns;
}) {
  return (
    <th scope="col" aria-describedby={slotColumns[column].reasonId}>
      {label}
    </th>
  );
}

/** The reasons the slot column headers point to, for readers who ask. Cells stay plain dashes. */
export function SlotReasons() {
  const t = useMessages();
  return (
    <>
      {Object.values(slotColumns).map(({ reasonId, reasonKey }) => (
        <span key={reasonId} id={reasonId} className="lq-sr-only">
          {t(reasonKey)}
        </span>
      ))}
    </>
  );
}
