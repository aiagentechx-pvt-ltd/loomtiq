import type { IntegrationBacklog } from '@loomtiq/contracts';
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

/**
 * How the documents of the branch stand with the connected system. The host reads it, so it gives
 * the state and not a source.
 */
export type GatePostings =
  | { kind: 'not_connected' }
  | { kind: 'no_access' }
  | { kind: 'loading' }
  | { kind: 'failed'; onRetry: () => void }
  | { kind: 'ready'; backlog: Pick<IntegrationBacklog, 'failed' | 'pending'> };

export interface BranchPostingsBannerProps {
  postings: GatePostings;
  /** Opens the runs of the connected system; without it the banner has no action. */
  onOpenPostings?: () => void;
}

/**
 * What failed and what waits at the branch, of every kind of document. It is a warning, not a
 * status line: a guard with nothing to do, or no access, sees no banner.
 */
export function BranchPostingsBanner({ postings, onOpenPostings }: BranchPostingsBannerProps) {
  const t = useMessages();
  if (postings.kind === 'failed') {
    return (
      <InlineAlert
        tone="info"
        title={t('gate.posting.loadFailed')}
        action={{ label: t('list.error.retry'), button: true, onClick: postings.onRetry }}
      />
    );
  }
  if (postings.kind !== 'ready') {
    return null;
  }
  const { failed, pending } = postings.backlog;
  if (failed === 0 && pending === 0) {
    return null;
  }
  return (
    <InlineAlert
      tone={failed > 0 ? 'error' : 'info'}
      title={t('gate.posting.branchFigures', { failed, pending })}
      description={t('gate.posting.notBlocked')}
      action={
        onOpenPostings && {
          label: t('gate.posting.openRuns'),
          button: true,
          onClick: onOpenPostings,
        }
      }
    />
  );
}
