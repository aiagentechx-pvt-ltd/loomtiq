import { Button, ConfirmDialog, DisabledReason, InlineAlert, TextField } from '@loomtiq/ui/form';
import { useBranchClock, useMessages } from '@loomtiq/ui/shell';
import { savedStampOf } from './receiving-header-facts';
import type { ReceivingSession } from './receiving-session';

/** Saved hh:mm, Draft started hh:mm or Not saved yet, on both pages. */
export function SavedStamp(props: { savedAt: string | null; startedAt: string | null }) {
  const t = useMessages();
  const clock = useBranchClock();
  const stamp = savedStampOf(props.savedAt, props.startedAt);
  return (
    <span role="status" className="lq-section-note">
      {t(stamp.key, { time: stamp.at === null ? '' : clock.formatTime(stamp.at) })}
    </span>
  );
}

/** Asks for the reason before a draft is discarded. Both pages use it. */
export function DiscardDraftDialog({ session }: { session: ReceivingSession }) {
  const t = useMessages();
  return (
    <ConfirmDialog
      open={session.discardOpen}
      danger
      titleKey="purchasing.receiving.discardTitle"
      body={t('purchasing.receiving.discardBody')}
      confirmKey="purchasing.receiving.discard"
      onConfirm={() => void session.discardDraft()}
      onCancel={() => session.setDiscardOpen(false)}
    >
      <TextField
        name="discardReason"
        labelKey="purchasing.receiving.discardReason"
        value={session.discardReason}
        onChange={session.setDiscardReason}
        required
      />
    </ConfirmDialog>
  );
}

/** The refusal of a save or a confirm, with Reload when another clerk's draft is open. */
export function ReceivingActionError({ session }: { session: ReceivingSession }) {
  const t = useMessages();
  if (session.actionError === null) return null;
  return (
    <InlineAlert
      tone="error"
      title={session.actionError}
      action={
        session.draftAlreadyOpen
          ? { label: t('purchasing.receiving.reload'), onClick: session.reload }
          : undefined
      }
    />
  );
}

/** The receiving page's header: the saved stamp, Save draft, Discard and Review & confirm GRN. */
export function ReceivingHeaderActions(props: {
  session: ReceivingSession;
  startedAt: string | null;
  /** A package was flagged and the result is not known: after a confirm it could not be sent again. */
  hasHeldFlag: boolean;
}) {
  const t = useMessages();
  const { session } = props;
  const confirmed = session.confirmedNumber !== null;
  return (
    <div className="lq-page-actions">
      <SavedStamp savedAt={session.savedAt} startedAt={props.startedAt} />
      <Button onClick={() => void session.saveDraft()} disabled={session.busy || confirmed}>
        {t('purchasing.receiving.saveDraft')}
      </Button>
      <Button
        kind="text"
        onClick={() => session.setDiscardOpen(true)}
        disabled={session.busy || confirmed}
      >
        {t('purchasing.receiving.discard')}
      </Button>
      {props.hasHeldFlag ? (
        <DisabledReason reason={t('purchasing.packageIssue.heldBeforeReview')}>
          {t('purchasing.receiving.reviewAndConfirm')}
        </DisabledReason>
      ) : (
        <Button
          primary
          onClick={() => void session.openReview()}
          disabled={session.busy || confirmed}
        >
          {t('purchasing.receiving.reviewAndConfirm')}
        </Button>
      )}
      <DiscardDraftDialog session={session} />
    </div>
  );
}
