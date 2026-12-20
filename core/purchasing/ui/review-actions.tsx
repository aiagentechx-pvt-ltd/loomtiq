import { Button } from '@loomtiq/ui/form';
import { useMessages } from '@loomtiq/ui/shell';
import { DiscardDraftDialog } from './receiving-actions';
import type { ReceivingSession } from './receiving-session';

function ReviewFooterStart({ session }: { session: ReceivingSession }) {
  const t = useMessages();
  return (
    <Button onClick={() => void session.saveDraft()} disabled={session.busy}>
      {t('purchasing.receiving.saveDraft')}
    </Button>
  );
}

function ReviewFooterEnd({ session }: { session: ReceivingSession }) {
  const t = useMessages();
  return (
    <>
      <Button kind="text" onClick={() => session.setDiscardOpen(true)} disabled={session.busy}>
        {t('purchasing.receiving.discard')}
      </Button>
      <DiscardDraftDialog session={session} />
      <Button primary onClick={() => void session.confirmReceipt()} disabled={session.busy}>
        {t('purchasing.receiving.confirmGrn')}
      </Button>
    </>
  );
}

/**
 * The review page's action bar: Save draft at the start, Discard and Confirm GRN at the end. A
 * confirmed receipt has none, so it cannot be edited again.
 */
export function reviewFooter(session: ReceivingSession) {
  if (session.confirmedNumber !== null) return {};
  return {
    footerStart: <ReviewFooterStart session={session} />,
    footer: <ReviewFooterEnd session={session} />,
  };
}
