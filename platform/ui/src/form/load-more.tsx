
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
    </Button>
  );
}
