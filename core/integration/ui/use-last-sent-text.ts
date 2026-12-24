import { useBranchClock, useMessages } from '@loomtiq/ui/shell';

/** The words for the last document sent: its time at the branch, or that nothing was sent yet. */
export function useLastSentText() {
  const t = useMessages();
  const { formatDateTime } = useBranchClock();
  return (lastSentAt: string | null): string =>
    lastSentAt === null ? t('integration.hub.neverSent') : formatDateTime(lastSentAt);
}
