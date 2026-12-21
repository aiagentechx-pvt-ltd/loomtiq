import { Button, DisabledReason } from '@loomtiq/ui/form';
import { useMessages } from '@loomtiq/ui/shell';
import { DiscardDraftDialog } from './receiving-actions';
import type { ReceivingSession } from './receiving-session';

/**
 * The review's buttons: Save draft, Discard, Reject GRN (turned off, with its reason) and Confirm
 * GRN. A confirmed receipt has none, so it cannot be edited again.
 */
export function ReviewActionButtons({ session }: { session: ReceivingSession }) {
  const t = useMessages();
  if (session.confirmedNumber !== null) return null;
  return (
    <div className="lq-page-actions">
      <Button onClick={() => void session.saveDraft()} disabled={session.busy}>
        {t('purchasing.receiving.saveDraft')}
      </Button>
      <Button kind="text" onClick={() => session.setDiscardOpen(true)} disabled={session.busy}>
        {t('purchasing.receiving.discard')}
      </Button>
      <DiscardDraftDialog session={session} />
      <DisabledReason danger reason={t('purchasing.review.rejectReason')}>
        {t('purchasing.review.reject')}
      </DisabledReason>
      <Button primary onClick={() => void session.confirmReceipt()} disabled={session.busy}>
        {t('purchasing.receiving.confirmGrn')}
      </Button>
    </div>
  );
}
