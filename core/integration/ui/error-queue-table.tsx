import type { DeliveryRow, ErrorClass } from '@loomtiq/contracts';
import { Checkbox, DirectionChip, StatusChip, type ChipTone } from '@loomtiq/ui/form';
import { useBranchClock, useMessages, type MessageKey } from '@loomtiq/ui/shell';
import { documentName } from './delivery-actions';
import { countText, flowWords } from './integration-words';

const errorLooks = {
  ['data']: { tone: 'error', wordKey: 'integration.error.data' },
  period_closed: { tone: 'warning', wordKey: 'integration.error.periodClosed' },
  throttled: { tone: 'warning', wordKey: 'integration.error.throttled' },
  system_down: { tone: 'warning', wordKey: 'integration.error.systemDown' },
  unknown_outcome: { tone: 'warning', wordKey: 'integration.error.unknownOutcome' },
} as const satisfies Record<ErrorClass, { tone: ChipTone; wordKey: MessageKey }>;

export function ErrorClassChip({ errorClass }: { errorClass: ErrorClass }) {
  const t = useMessages();
  const look = errorLooks[errorClass];
  return <StatusChip tone={look.tone}>{t(look.wordKey)}</StatusChip>;
}

export interface ErrorQueueTableProps {
  rows: readonly DeliveryRow[];
  /** Null for a user who may only look: there is nothing to pick for. */
  picked: ReadonlySet<string> | null;
  isLocked: boolean;
  /** The document whose details are open. */
  openedId: string | undefined;
  onOpen: (delivery: DeliveryRow) => void;
  onPick: (deliveryId: string, isPicked: boolean) => void;
}

function QueueRow({
  row,
  picked,
  isLocked,
  openedId,
  onOpen,
  onPick,
}: Omit<ErrorQueueTableProps, 'rows'> & { row: DeliveryRow }) {
  const t = useMessages();
  const { formatDateTime } = useBranchClock();
  const name = documentName(row, t);
  return (
    <tr aria-selected={openedId === row.deliveryId ? true : undefined}>
      {picked === null ? null : (
        <td>
          <Checkbox
            aria-label={t('integration.runs.pick', { document: name })}
            checked={picked.has(row.deliveryId)}
            disabled={isLocked}
            onChange={(isPicked) => onPick(row.deliveryId, isPicked)}
          />
        </td>
      )}
      <td>
        <button type="button" className="lq-code-link" onClick={() => onOpen(row)}>
          {name}
        </button>
      </td>
      <td>{t(flowWords[row.flowKey].nameKey)}</td>
      <td>
        <DirectionChip direction="out" />
      </td>
      <td>{row.connection.name}</td>
      <td>{row.errorClass === null ? null : <ErrorClassChip errorClass={row.errorClass} />}</td>
      <td>{row.message}</td>
      <td className="lq-qty">{countText(row.attemptCount)}</td>
      <td>{formatDateTime(row.queuedAt)}</td>
    </tr>
  );
}

/** The documents that need a person, one row for each. */
export function ErrorQueueTable({ rows, ...choices }: ErrorQueueTableProps) {
  const t = useMessages();
  return (
    <table className="lq-plan-table" aria-label={t('integration.runs.queueTable')}>
      <thead>
        <tr>
          {choices.picked === null ? null : (
            <th scope="col">{t('integration.runs.column.pick')}</th>
          )}
          <th scope="col">{t('integration.runs.column.record')}</th>
          <th scope="col">{t('integration.flows.column.flow')}</th>
          <th scope="col">{t('integration.runs.column.direction')}</th>
          <th scope="col">{t('integration.flows.column.connection')}</th>
          <th scope="col">{t('integration.runs.column.errorType')}</th>
          <th scope="col">{t('integration.runs.column.message')}</th>
          <th scope="col" className="lq-qty">
            {t('integration.runs.column.attempts')}
          </th>
          <th scope="col">{t('integration.runs.column.firstSeen')}</th>
        </tr>
      </thead>
      <tbody>
        {rows.map((row) => (
          <QueueRow key={row.deliveryId} row={row} {...choices} />
        ))}
      </tbody>
    </table>
  );
}
