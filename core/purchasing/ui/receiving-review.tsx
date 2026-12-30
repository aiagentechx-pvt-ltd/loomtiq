import { useEffect, useRef, type ReactNode, type Ref } from 'react';
import type { GoodsReceiptDetail } from '@loomtiq/contracts';
import { Button, InlineAlert, Stack, StatusChip } from '@loomtiq/ui/form';
import { PageFrame, useMessages, type Crumb, type PageFrameProps } from '@loomtiq/ui/shell';
import { settlesClaims } from './claim-replacement-logic';
import type { PostingState } from './inbound-tile-ports';
import { ReceivingActionError, SavedStamp } from './receiving-actions';
import type { ReceivingSession } from './receiving-session';
import { ShortLifeStep } from './short-life-step';
import { ReviewConfirmCards } from './review-confirm-cards';
import { ReviewDecisionsCard } from './review-decisions-card';
import { ReviewTiles } from './review-tiles';
import type { ReceivedPackagesView } from './use-received-packages';
import type { WaitingFigures } from './waiting-panel';

/** What the receiving page and the review page share in their heading. */
export type ReceivingHeading = Pick<PageFrameProps, 'crumbs' | 'titleVars' | 'subtitle'>;

const reviewCrumb: Crumb = { labelKey: 'purchasing.receiving.review.crumb' };

/** Tells a clerk without the approve permission why the confirm will be refused: a line beyond tolerance, or a claim it settles. */
export function ReceivingApprovalHint(props: { session: ReceivingSession; canApprove: boolean }) {
  const t = useMessages();
  if (props.canApprove) return null;
  const { lines } = props.session;
  return (
    <>
      {lines.some((line) => line.needsApproval) ? (
        <p>{t('purchasing.receiving.approvalHint')}</p>
      ) : null}
      {settlesClaims(lines) ? <p>{t('purchasing.receiving.claims.approvalHint')}</p> : null}
    </>
  );
}

/**
 * Says on both pages that the receipt is confirmed, with its number once that is read. It takes the
 * focus when that changes, because the button that was pressed is gone.
 */
export function ReceivingConfirmedAlert({ session }: { session: ReceivingSession }) {
  const t = useMessages();
  const alertRef = useRef<HTMLDivElement>(null);
  const { confirmed, confirmedNumber } = session;
  const numberText =
    confirmedNumber === null
      ? null
      : t('purchasing.receiving.confirmed', { number: confirmedNumber });
  const title = confirmed ? (numberText ?? t('purchasing.receiving.confirmedUnread')) : null;
  const titleBefore = useRef(title);
  useEffect(() => {
    if (titleBefore.current === title) return;
    titleBefore.current = title;
    alertRef.current?.focus();
  }, [title]);
  if (title === null) return null;
  return (
    <div ref={alertRef} tabIndex={-1}>
      <InlineAlert
        tone="success"
        title={title}
        action={
          numberText === null
            ? {
                label: t('list.error.retry'),
                onClick: () => void session.readConfirmedNumberAgain(),
              }
            : undefined
        }
      />
    </div>
  );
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
  /** The packages read the receiving page shares, so a weighing keeps its command id across views. */
  packages: ReceivedPackagesView;
  /** The draft as the server saved it, which the tiles read. */
  draft: GoodsReceiptDetail;
  heading: ReceivingHeading;
  canApprove: boolean;
  /** The waiting figures of the delivery's gate visit, which the effects list reads. */
  waiting: WaitingFigures;
  /** How the branch's documents stand with the connected system, for the effects list. */
  postings?: PostingState;
  /** When the draft this page opened with was started; null for none. */
  startedAt: string | null;
  /** The step pills, which need the unloading timer the receiving page owns. */
  progress: ReactNode;
  headingRef: Ref<HTMLHeadingElement>;
}) {
  const { session } = props;
  return (
    <PageFrame
      titleKey="purchasing.receiving.review.heading"
      headingRef={props.headingRef}
      {...props.heading}
      crumbs={[...props.heading.crumbs, reviewCrumb]}
      actions={<ReviewHeaderActions session={session} startedAt={props.startedAt} />}
    >
      <Stack>
        <ReceivingConfirmedAlert session={session} />
        <ReceivingActionError session={session} />
        <ShortLifeStep session={session} />
        <ReceivingApprovalHint session={session} canApprove={props.canApprove} />
        {props.progress}
        <ReviewTiles draft={props.draft} packages={props.packages.state} />
        <ReviewDecisionsCard
          key={props.draft.version}
          session={session}
          draft={props.draft}
          packages={props.packages.state}
        />
        <ReviewConfirmCards
          session={session}
          draft={props.draft}
          waiting={props.waiting}
          postings={props.postings}
        />
      </Stack>
    </PageFrame>
  );
}
