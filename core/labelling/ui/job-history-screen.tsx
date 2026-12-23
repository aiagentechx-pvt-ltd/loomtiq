import { useCallback } from 'react';
import type { PrintJobRow } from '@loomtiq/contracts';
import {
  EmptyState,
  ErrorState,
  LoadingState,
  PagedLoadMore,
  PlanTableCard,
  StatusChip,
  textOrDash,
  usePagedLoad,
  type ChipTone,
} from '@loomtiq/ui/form';
import { PageFrame, useBranchClock, useMessages, type Crumb } from '@loomtiq/ui/shell';
import type { LabellingApi } from './labelling-api';

const JOB_CRUMBS: Crumb[] = [
  { labelKey: 'nav.administration' },
  { labelKey: 'labelling.jobs.title' },
];

const OUTCOME_TONES: Record<PrintJobRow['outcome'], ChipTone> = {
  sent: 'success',
  failed: 'error',
  unknown: 'warning',
};

function JobRow({ row }: { row: PrintJobRow }) {
  const t = useMessages();
  const clock = useBranchClock();
  return (
    <tr>
      <td>{clock.formatDateTime(row.printedAt)}</td>
      <th scope="row">{row.subjectCode}</th>
      <td>{t(`labelling.kind.${row.kind}`)}</td>
      <td>{row.printerName}</td>
      <td>{row.printedBy.name}</td>
      <td>{textOrDash(row.reprintReasonLabel)}</td>
      <td>
        <StatusChip tone={OUTCOME_TONES[row.outcome]} dot>
          {t(`labelling.outcome.${row.outcome}`)}
        </StatusChip>
      </td>
    </tr>
  );
}

function JobTable({ rows }: { rows: readonly PrintJobRow[] }) {
  const t = useMessages();
  return (
    <table className="lq-plan-table" aria-label={t('labelling.jobs.list')}>
      <thead>
        <tr>
          <th scope="col">{t('labelling.jobs.column.printedAt')}</th>
          <th scope="col">{t('labelling.jobs.column.label')}</th>
          <th scope="col">{t('labelling.jobs.column.kind')}</th>
          <th scope="col">{t('labelling.jobs.column.printer')}</th>
          <th scope="col">{t('labelling.jobs.column.printedBy')}</th>
          <th scope="col">{t('labelling.jobs.column.reason')}</th>
          <th scope="col">{t('labelling.jobs.column.outcome')}</th>
        </tr>
      </thead>
      <tbody>
        {rows.map((row, index) => (
          <JobRow key={`${row.jobId}:${row.subjectCode}:${String(index)}`} row={row} />
        ))}
      </tbody>
    </table>
  );
}

export interface JobHistoryScreenProps {
  api: Pick<LabellingApi, 'listJobs'>;
}

/** The print log, newest first, one row per label, with a Load more for older ones. */
export function JobHistoryScreen({ api }: JobHistoryScreenProps) {
  const t = useMessages();
  const fetchPage = useCallback(
    (pageToken: string | undefined) => api.listJobs({ pageToken }),
    [api],
  );
  const { state, loadMore, retry } = usePagedLoad(fetchPage);
  return (
    <PageFrame
      crumbs={JOB_CRUMBS}
      titleKey="labelling.jobs.title"
      subtitle={t('labelling.jobs.subtitle')}
    >
      {state.kind === 'loading' ? <LoadingState /> : null}
      {state.kind === 'failed' ? (
        <ErrorState
          titleKey="list.error.load"
          titleVars={{ Entity: t('labelling.jobs.title') }}
          onRetry={retry}
        />
      ) : null}
      {state.kind === 'ready' && state.rows.length === 0 ? (
        <EmptyState kind="nothing-yet" titleKey="labelling.jobs.empty" />
      ) : null}
      {state.kind === 'ready' && state.rows.length > 0 ? (
        <PlanTableCard
          label={t('labelling.jobs.list')}
          footer={<PagedLoadMore state={state} onLoadMore={loadMore} />}
        >
          <JobTable rows={state.rows} />
        </PlanTableCard>
      ) : null}
    </PageFrame>
  );
}
