import { useMessages } from '../provider/use-ui';
import { Button } from '../components/controls';
import { InlineAlert } from '../components/feedback';
import type { PagedState } from './use-paged-load';

/**
 * Hidden once the API has no next page. After a failed request it says so and offers to try the
 * same page again; the rows already shown stay.
 */
export function LoadMore({
  nextPageToken,
  isLoadingMore,
  hasFailed,
  onLoadMore,
}: {
  nextPageToken: string | null;
  isLoadingMore: boolean;
  /** The last request for the next page failed. */
  hasFailed: boolean;
  onLoadMore: () => void;
}) {
  const t = useMessages();
  if (nextPageToken === null) {
    return null;
  }
  if (hasFailed) {
    return (
      <InlineAlert
        tone="error"
        title={t('list.error.loadMore')}
        action={{ label: t('list.error.retry'), onClick: onLoadMore, button: true }}
      />
    );
  }
  return (
    <Button disabled={isLoadingMore} onClick={onLoadMore}>
      {t('list.loadMore')}
    </Button>
  );
}

/** `LoadMore` for a `usePagedLoad` list: nothing until the first page is shown. */
export function PagedLoadMore<Row>({
  state,
  onLoadMore,
}: {
  state: PagedState<Row>;
  onLoadMore: () => void;
}) {
  if (state.kind !== 'ready') {
    return null;
  }
  return (
    <LoadMore
      nextPageToken={state.nextPageToken}
      isLoadingMore={state.isLoadingMore}
      hasFailed={state.hasLoadMoreFailed}
      onLoadMore={onLoadMore}
    />
  );
}
