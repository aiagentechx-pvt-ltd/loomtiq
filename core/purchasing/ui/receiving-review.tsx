import type { ReactNode } from 'react';
import { Button, InlineAlert, Stack, StatusChip } from '@loomtiq/ui/form';
import { PageFrame, useMessages, type Crumb, type PageFrameProps } from '@loomtiq/ui/shell';
import { ReceivingActionError, SavedStamp } from './receiving-actions';
import type { ReceivingSession } from './receiving-session';
import { reviewFooter } from './review-actions';

/** What the receiving page and the review page share in their heading. */
export type ReceivingHeading = Pick<PageFrameProps, 'crumbs' | 'titleVars' | 'subtitle'>;

const reviewCrumb: Crumb = { labelKey: 'purchasing.receiving.review.crumb' };

/** Tells a clerk without the approve permission why a line beyond tolerance will be refused. */
export function ReceivingApprovalHint(props: { session: ReceivingSession; canApprove: boolean }) {
  const t = useMessages();
  const needed = props.session.lines.some((line) => line.needsApproval);
  return needed && !props.canApprove ? <p>{t('purchasing.receiving.approvalHint')}</p> : null;
}

function ReviewHeaderActions(props: { session: ReceivingSession; startedAt: string | null }) {
  const t = useMessages();
  const { session } = props;
  return (
    <div className="lq-page-actions">
      <SavedStamp savedAt={session.savedAt} startedAt={props.startedAt} />
      {session.lines.some((line) => line.needsApproval) ? (
        <StatusChip tone="warning">{t('purchasing.receiving.needsApproval')}</StatusChip>
      ) : null}
      <Button onClick={session.closeReview} disabled={session.busy}>
        {t('purchasing.receiving.backToReceiving')}
      </Button>
    </div>
  );
}

/**
 * The page that reviews the counts before the receipt is confirmed. It reads the draft the server
 * stored, and after the receipt is confirmed it only shows the number.
 */
export function ReceivingReview(props: {
  session: ReceivingSession;
  heading: ReceivingHeading;
  canApprove: boolean;
  /** When the draft this page opened with was started; null for none. */
  startedAt: string | null;
  /** The step pills, which need the unloading timer the receiving page owns. */
  progress: ReactNode;
}) {
  const t = useMessages();
  const { session } = props;
  return (
    <PageFrame
      titleKey="purchasing.receiving.review.heading"
      {...props.heading}
      crumbs={[...props.heading.crumbs, reviewCrumb]}
      actions={<ReviewHeaderActions session={session} startedAt={props.startedAt} />}
      {...reviewFooter(session)}
    >
      <Stack>
        {session.confirmedNumber === null ? null : (
          <InlineAlert
            tone="success"
            title={t('purchasing.receiving.confirmed', { number: session.confirmedNumber })}
          />
        )}
        <ReceivingActionError session={session} />
        <ReceivingApprovalHint session={session} canApprove={props.canApprove} />
        {props.progress}
      </Stack>
    </PageFrame>
  );
}
