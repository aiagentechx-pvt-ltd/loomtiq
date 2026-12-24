import { useCallback, useState } from 'react';
import {
  DirectionChip,
  EmptyState,
  ErrorState,
  LoadingState,
  PlanTableCard,
  SectionCard,
  Select,
  StatusChip,
  usePagedLoad,
} from '@loomtiq/ui/form';
import { useBranchClock, useMessages } from '@loomtiq/ui/shell';
import type { IntegrationApi } from './integration-api';
import { countText } from './integration-words';
import {
  isRunPeriod,
  periodStart,
  runKindWords,
  runPeriods,
  runResultLook,
  runTimeText,
  type Run,
  type RunPeriod,
} from './run-words';

function RunRow({ run }: { run: Run }) {
  const t = useMessages();
  const { formatDateTime } = useBranchClock();
  const look = runResultLook(run);
  return (
    <tr>
      <td>{formatDateTime(run.startedAt)}</td>
      <td>{t(runKindWords[run.kind])}</td>
      <td>{run.kind === 'send' ? <DirectionChip direction="out" /> : null}</td>
      <td>{run.connection.name}</td>
      <td className="lq-qty">{runTimeText(run, t)}</td>
      <td className="lq-qty">{countText(run.read)}</td>
      <td className="lq-qty">{countText(run.sent)}</td>
      <td className="lq-qty">{countText(run.failed)}</td>
      <td className="lq-qty">{countText(run.notRouted)}</td>
      <td>
        <StatusChip tone={look.tone}>{t(look.wordKey)}</StatusChip>
      </td>
    </tr>
  );
}

function RunsTable({ runs }: { runs: readonly Run[] }) {
  const t = useMessages();
  return (
    <table className="lq-plan-table" aria-label={t('integration.recentRuns.table')}>
      <thead>
        <tr>
          <th scope="col">{t('integration.recentRuns.column.started')}</th>
          <th scope="col">{t('integration.recentRuns.column.kind')}</th>
          <th scope="col">{t('integration.runs.column.direction')}</th>
          <th scope="col">{t('integration.flows.column.connection')}</th>
          <th scope="col" className="lq-qty">
            {t('integration.recentRuns.column.time')}
          </th>
          <th scope="col" className="lq-qty">
            {t('integration.recentRuns.column.read')}
          </th>
          <th scope="col" className="lq-qty">
            {t('integration.recentRuns.column.sent')}
          </th>
          <th scope="col" className="lq-qty">
            {t('integration.recentRuns.column.failed')}
          </th>
          <th scope="col" className="lq-qty">
            {t('integration.recentRuns.column.notRouted')}
          </th>
          <th scope="col">{t('integration.recentRuns.column.result')}</th>
        </tr>
      </thead>
      <tbody>
        {runs.map((run) => (
          <RunRow key={run.runId} run={run} />
        ))}
      </tbody>
    </table>
  );
}

/** What each pass of the sender and each stock check did in the period chosen. */
export function RecentRunsCard({
  api,
  connectionId,
}: {
  api: Pick<IntegrationApi, 'runs'>;
  connectionId: string | undefined;
}) {
  const t = useMessages();
  const [period, setPeriod] = useState<RunPeriod>('day');
  const readRuns = useCallback(async () => {
    const { rows } = await api.runs({ connectionId, since: periodStart(period, new Date()) });
    return { rows, nextPageToken: null };
  }, [api, connectionId, period]);
  const { state, retry } = usePagedLoad(readRuns);
  const runs = state.kind === 'ready' ? state.rows : [];
  return (
    <SectionCard
      title={t('integration.recentRuns.title')}
      headerEnd={
        <Select
          aria-label={t('integration.recentRuns.period')}
          width="compact"
          value={period}
          options={Object.entries(runPeriods).map(([value, { wordKey }]) => ({
            value,
            label: t(wordKey),
          }))}
          onChange={(chosen) => {
            if (isRunPeriod(chosen)) {
              setPeriod(chosen);
            }
          }}
        />
      }
    >
      {state.kind === 'loading' ? <LoadingState variant="table" /> : null}
      {state.kind === 'failed' ? (
        <ErrorState titleKey="integration.recentRuns.loadFailed" onRetry={retry} />
      ) : null}
      {state.kind === 'ready' && runs.length === 0 ? (
        <EmptyState kind="nothing-yet" titleKey="integration.recentRuns.empty" compact />
      ) : null}
      {runs.length > 0 ? (
        <PlanTableCard label={t('integration.recentRuns.table')}>
          <RunsTable runs={runs} />
        </PlanTableCard>
      ) : null}
    </SectionCard>
  );
}
