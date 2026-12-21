import { EmptyState } from './states';
import { useBranchClock } from '../provider/use-ui';
import { LoadMore } from '../form/load-more';

export interface ActivityListRow {
  key: string;
  text: string;
  actor?: string;
  at: string;
}

export interface ActivityListProps {
  /** Newest first. */
  rows: readonly ActivityListRow[];
  nextPageToken?: string | null;
  isLoadingMore?: boolean;
  hasLoadMoreFailed?: boolean;
  onLoadMore?: () => void;
}

/**
 * Rows of what happened and when, newest first. The caller supplies the text and an optional
 * actor; the kit formats the instant in the branch time zone.
 */
export function ActivityList({
  rows,
  nextPageToken = null,
  isLoadingMore = false,
  hasLoadMoreFailed = false,
  onLoadMore,
}: ActivityListProps) {
  const { formatDateTime } = useBranchClock();

  if (rows.length === 0) {
    return <EmptyState kind="nothing-yet" titleKey="activityList.empty" />;
  }

  return (
    <>
      <ul className="lq-activity-list" role="list">
        {rows.map((row) => (
          <li key={row.key} className="lq-activity-list-item">
            <div className="lq-activity-list-what">
              <span className="lq-activity-list-text">{row.text}</span>
              {row.actor ? <span className="lq-activity-list-actor">{row.actor}</span> : null}
            </div>
            <time className="lq-activity-list-when" dateTime={row.at}>
              {formatDateTime(row.at)}
            </time>
          </li>
        ))}
      </ul>
      {onLoadMore ? (
        <LoadMore
          nextPageToken={nextPageToken}
          isLoadingMore={isLoadingMore}
          hasFailed={hasLoadMoreFailed}
          onLoadMore={onLoadMore}
        />
      ) : null}
    </>
  );
}
