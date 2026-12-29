import { Button, HeldCommandNotice, InlineAlert, quantityText } from '@loomtiq/ui/form';
import { useMessages } from '@loomtiq/ui/shell';
import type { ReturnAttempt, Returner } from './use-return-from-production';

/** What a return without an answer sends again: how much, and to which bin. */
function useSentWords(): (attempt: ReturnAttempt) => string {
  const t = useMessages();
  return ({ placeName: place, ...attempt }) => {
    const [line] = attempt.kind === 'line' ? attempt.command.lines : [];
    return line === undefined
      ? t('inventory.movementList.return.sentUnit', { place })
      : t('inventory.movementList.return.sent', { quantity: quantityText(line.quantity), place });
  };
}

/** What the last return left to say once its dialog is closed: done, refused, or without an answer. */
export function ReturnNotices({ returner }: { returner: Returner }) {
  const t = useMessages();
  const sentWords = useSentWords();
  const { unanswered, offer, outcome } = returner;
  const title =
    unanswered === null
      ? undefined
      : t('inventory.movementList.returnTitle', { name: unanswered.name });
  if (outcome?.kind === 'done') {
    return (
      <InlineAlert
        tone="success"
        title={t('inventory.movementList.returnDone', { name: outcome.name })}
        onDismiss={returner.dismissOutcome}
      />
    );
  }
  if (unanswered !== null && offer === null) {
    return (
      <InlineAlert
        tone="error"
        title={outcome?.words ?? t('inventory.detail.unanswered')}
        description={`${title}. ${sentWords(unanswered)}`}
        end={
          <Button size="small" busy={returner.isBusy} onClick={() => void returner.sendAgain()}>
            {t('form.held.sendAgain')}
          </Button>
        }
      />
    );
  }
  return (
    <>
      {outcome === null ? null : (
        <InlineAlert
          tone="error"
          title={outcome.words}
          description={t('inventory.movementList.returnTitle', { name: outcome.name })}
          onDismiss={returner.dismissOutcome}
        />
      )}
      <HeldCommandNotice
        offer={offer}
        subject={title}
        note={unanswered === null ? undefined : sentWords(unanswered)}
        isBusy={returner.isBusy}
        onSendAgain={() => void returner.sendAgain()}
        onDrop={returner.drop}
      />
    </>
  );
}
