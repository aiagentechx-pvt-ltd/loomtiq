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
  const { unanswered, offer, outcome, isBusy } = returner;
  const titleOf = (name: string) => t('inventory.movementList.returnTitle', { name });
  // A return found after a reload is offered by its own notice, which draws Send again. One that lost
  // its answer on this page is not, so the alert below offers it and cannot be dismissed.
  const isOffered = offer?.kind === 'sendAgain';
  const offered = isOffered ? unanswered : null;
  const unansweredHere = isOffered ? null : unanswered;
  return (
    <>
      {outcome?.kind === 'done' ? (
        <InlineAlert
          tone="success"
          title={t('inventory.movementList.returnDone', { name: outcome.about.name })}
          onDismiss={returner.dismissOutcome}
        />
      ) : null}
      {outcome?.kind === 'failed' && unansweredHere === null ? (
        <InlineAlert
          tone="error"
          title={outcome.words}
          description={titleOf(outcome.about.name)}
          onDismiss={returner.dismissOutcome}
        />
      ) : null}
      {unansweredHere === null ? null : (
        <InlineAlert
          tone="error"
          title={outcome?.kind === 'failed' ? outcome.words : t('inventory.detail.unanswered')}
          description={`${titleOf(unansweredHere.name)}. ${sentWords(unansweredHere)}`}
          end={
            <Button size="small" busy={isBusy} onClick={() => void returner.sendAgain()}>
              {t('form.held.sendAgain')}
            </Button>
          }
        />
      )}
      <HeldCommandNotice
        offer={offer}
        subject={offered === null ? undefined : titleOf(offered.name)}
        note={offered === null ? undefined : sentWords(offered)}
        isBusy={isBusy}
        onSendAgain={() => void returner.sendAgain()}
        onDrop={returner.drop}
      />
    </>
  );
}
