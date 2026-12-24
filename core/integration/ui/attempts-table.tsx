import type { Attempt } from '@loomtiq/contracts';
import { PlanTableCard, StatusChip, type ChipTone } from '@loomtiq/ui/form';
import { useBranchClock, useMessages, type MessageKey } from '@loomtiq/ui/shell';
import { ErrorClassChip } from './error-queue-table';

const outcomeLooks = {
  delivered: { tone: 'success', wordKey: 'integration.attempt.outcome.delivered' },
  found_by_reference: { tone: 'success', wordKey: 'integration.attempt.outcome.found' },
  failed: { tone: 'error', wordKey: 'integration.attempt.outcome.failed' },
  unknown_outcome: { tone: 'warning', wordKey: 'integration.attempt.outcome.unknown' },
} as const satisfies Record<Attempt['outcome'], { tone: ChipTone; wordKey: MessageKey }>;

function AttemptRow({ attempt }: { attempt: Attempt }) {
  const t = useMessages();
  const { formatDateTime } = useBranchClock();
  const look = outcomeLooks[attempt.outcome];
  return (
    <tr>
      <td>{attempt.attemptNumber}</td>
      <td>{formatDateTime(attempt.startedAt)}</td>
      <td>
        <StatusChip tone={look.tone}>{t(look.wordKey)}</StatusChip>
        {attempt.sandbox ? (
          <StatusChip tone="neutral">{t('integration.attempt.sandbox')}</StatusChip>
        ) : null}
      </td>
      <td>
        {attempt.errorClass === null ? null : <ErrorClassChip errorClass={attempt.errorClass} />}
      </td>
      <td>{attempt.message}</td>
    </tr>
  );
}

/** Every try to send one document: when, how it ended and why. */
export function AttemptsTable({ attempts }: { attempts: readonly Attempt[] }) {
  const t = useMessages();
  return (
    <PlanTableCard label={t('integration.attempt.table')}>
      <table className="lq-plan-table" aria-label={t('integration.attempt.table')}>
        <thead>
          <tr>
            <th scope="col">{t('integration.attempt.column.number')}</th>
            <th scope="col">{t('integration.recentRuns.column.started')}</th>
            <th scope="col">{t('integration.attempt.column.outcome')}</th>
            <th scope="col">{t('integration.runs.column.errorType')}</th>
            <th scope="col">{t('integration.runs.column.message')}</th>
          </tr>
        </thead>
        <tbody>
          {attempts.map((attempt) => (
            <AttemptRow key={attempt.attemptNumber} attempt={attempt} />
          ))}
        </tbody>
      </table>
    </PlanTableCard>
  );
}
