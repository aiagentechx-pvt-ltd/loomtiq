import { Button, HeldCommandNotice, InlineAlert } from '@loomtiq/ui/form';
import { useMessages } from '@loomtiq/ui/shell';
import { MoveStockDialog } from './move-stock-dialog';
import type { StockMover } from './use-move-stock';
import type { PlaceFinder } from './use-place-search';

/** What the last move left to say once its dialog is closed: moved, refused, or without an answer. */
function MoveNotices({ mover }: { mover: StockMover }) {
  const t = useMessages();
  const { held, offer, outcome, isBusy } = mover;
  // A move found after a reload is offered by its own notice, which draws Send again. One that lost
  // its answer on this page is not, so the alert below offers it and cannot be dismissed.
  const isOffered = offer?.kind === 'sendAgain';
  const isHeldHere = held !== null && !isOffered;
  return (
    <>
      {outcome?.kind === 'moved' ? (
        <InlineAlert
          tone="success"
          title={t('inventory.detail.move.done', { name: outcome.name })}
          onDismiss={mover.dismissOutcome}
        />
      ) : null}
      {outcome?.kind === 'failed' ? (
        <InlineAlert
          tone="error"
          title={outcome.words}
          description={t('inventory.detail.move.title', { name: outcome.name })}
          end={
            isHeldHere ? (
              <Button size="small" busy={isBusy} onClick={() => void mover.sendAgain()}>
                {t('form.held.sendAgain')}
              </Button>
            ) : undefined
          }
          onDismiss={isHeldHere ? undefined : mover.dismissOutcome}
        />
      ) : null}
      <HeldCommandNotice
        offer={offer}
        subject={
          held !== null && isOffered
            ? t('inventory.detail.move.title', { name: held.name })
            : undefined
        }
        isBusy={isBusy}
        onSendAgain={() => void mover.sendAgain()}
        onDrop={mover.drop}
      />
    </>
  );
}

/** Moving stock on the page: the open dialog, or what the last move left to say. */
export function StockMoves({ mover, findPlaces }: { mover: StockMover; findPlaces: PlaceFinder }) {
  return mover.stockToMove === null ? (
    <MoveNotices mover={mover} />
  ) : (
    <MoveStockDialog mover={mover} stock={mover.stockToMove} findPlaces={findPlaces} />
  );
}
