import { EmptyState, ErrorState, LoadingState } from '../components/states';
import { useBranchClock, useMessages } from '../provider/use-ui';
import { LoadMore } from './load-more';
import { textOrDash } from './quantity-text';
import { usePagedLoad } from './use-paged-load';

/** One changed field. It matches the platform audit history row by shape, so no module is imported. */
export interface RecordHistoryRow {
  id: string;
  /** Rows that share it were written by one change and are shown as one group. */
  changeSetId: string;
  occurredAt: string;
  actorLabel: string;
  fieldName: string;
  before: string | null;
  after: string | null;
}

export interface RecordHistoryProps {
  /** Must keep its identity until the record changes (wrap it in `useCallback`). */
  load: (pageToken: string | undefined) => Promise<{
    rows: readonly RecordHistoryRow[];
    nextPageToken: string | null;
  }>;
  /** `hidesValues` is for id fields: the panel then says "Changed" instead of the values. */
  describeField: (fieldName: string) => { label: string; hidesValues: boolean };
}

function HistoryTable({
  rows,
  describeField,
}: {
  rows: readonly RecordHistoryRow[];
  describeField: RecordHistoryProps['describeField'];
}) {
  const t = useMessages();
  const { formatDateTime } = useBranchClock();
  return (
    <table className="lq-plan-table" aria-label={t('audit.history.title')}>
      <thead>
        <tr>
          <th scope="col">{t('audit.history.when')}</th>
          <th scope="col">{t('audit.history.who')}</th>
          <th scope="col">{t('audit.history.field')}</th>
          <th scope="col">{t('audit.history.from')}</th>
          <th scope="col">{t('audit.history.to')}</th>
        </tr>
      </thead>
      <tbody>
        {rows.map((row, index) => {
          const startsChange = rows[index - 1]?.changeSetId !== row.changeSetId;
          const field = describeField(row.fieldName);
          return (
            <tr key={row.id}>
              <td>{startsChange ? formatDateTime(row.occurredAt) : null}</td>
              <td>{startsChange ? row.actorLabel : null}</td>
              <td>{field.label}</td>
              <td>{field.hidesValues ? null : textOrDash(row.before)}</td>
              <td>{field.hidesValues ? t('audit.history.changed') : textOrDash(row.after)}</td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}

/** One record's changes, newest first, as the caller's `load` returns them. */
export function RecordHistory({ load, describeField }: RecordHistoryProps) {
  const t = useMessages();
  const { state, loadMore, retry } = usePagedLoad(load);

  if (state.kind === 'loading') {
    return <LoadingState />;
  }
  if (state.kind === 'failed') {
    return <ErrorState titleKey="audit.history.error" onRetry={retry} />;
  }
  return (
    <section className="lq-detail-section">
      <h3>{t('audit.history.title')}</h3>
      {state.rows.length === 0 ? (
        <EmptyState kind="nothing-yet" titleKey="audit.history.empty" />
      ) : (
        <>
          <HistoryTable rows={state.rows} describeField={describeField} />
          <p>{t('audit.history.retention')}</p>
        </>
      )}
      <LoadMore
        nextPageToken={state.nextPageToken}
        isLoadingMore={state.isLoadingMore}
        hasFailed={state.hasLoadMoreFailed}
        onLoadMore={loadMore}
      />
    </section>
  );
}
