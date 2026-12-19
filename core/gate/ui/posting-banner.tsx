import { InlineAlert, Stack } from '@loomtiq/ui/form';
import { useBranchClock, useMessages } from '@loomtiq/ui/shell';

/** A gate-in the connected system refused or could not take. UI only: the host builds it. */
export interface PostingIssue {
  vehicleRef: string;
  reason: string;
  /** The instant the posting failed, an ISO string. */
  failedAt: string;
}

export interface PostingBannerProps {
  /** Gate-ins that did not post; an empty list draws nothing. */
  postingIssues: readonly PostingIssue[];
  onRetryPosting?: (issue: PostingIssue) => void;
}

/** The slot under the page title for gate-ins that did not post to the connected system. */
export function PostingBanner({ postingIssues, onRetryPosting }: PostingBannerProps) {
  const t = useMessages();
  const clock = useBranchClock();

  if (postingIssues.length === 0) {
    return null;
  }
  return (
    <Stack gap="small">
      {postingIssues.map((issue) => (
        <InlineAlert
          key={`${issue.vehicleRef}-${issue.failedAt}`}
          tone="error"
          title={t('gate.posting.failed', { vehicle: issue.vehicleRef })}
          description={t('gate.posting.failedDetail', {
            reason: issue.reason,
            time: clock.formatTime(issue.failedAt),
          })}
          action={
            onRetryPosting
              ? {
                  label: t('gate.posting.retryNow'),
                  button: true,
                  onClick: () => {
                    onRetryPosting(issue);
                  },
                }
              : undefined
          }
        />
      ))}
    </Stack>
  );
}
