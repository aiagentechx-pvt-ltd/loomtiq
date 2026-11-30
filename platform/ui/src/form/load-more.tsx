import { useMessages } from '../provider/use-ui';
import { Button } from '../components/controls';

/** Hidden once the API has no next page. */
export function LoadMore({
  nextPageToken,
  isLoadingMore,
  onLoadMore,
}: {
  nextPageToken: string | null;
  isLoadingMore: boolean;
  onLoadMore: () => void;
}) {
  const t = useMessages();
  if (nextPageToken === null) {
    return null;
  }
  return (
    <Button disabled={isLoadingMore} onClick={onLoadMore}>
      {t('list.loadMore')}
    </Button>
  );
}
