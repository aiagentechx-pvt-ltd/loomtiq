import { Button, HeldCommandNotice, InlineAlert } from '@loomtiq/ui/form';
import { useMessages } from '@loomtiq/ui/shell';
import { MoveStockDialog } from './move-stock-dialog';
import type { StockMover } from './use-move-stock';
import type { PlaceFinder } from './use-place-search';

/** What the last move left to say once its dialog is closed: moved, refused, or without an answer. */
function MoveNotices({ mover }: { mover: StockMover }) {
  const t = useMessages();
  const { held, offer, outcome, isBusy } = mover;
  if (outcome?.kind === 'moved') {
    return (
      <InlineAlert
        tone="success"
        title={t('inventory.detail.move.done', { name: outcome.name })}
        onDismiss={mover.dismissOutcome}
      />
    );
  }
  const isHeldHere = held !== null && offer === null;
  return (
    <>
      <HeldCommandNotice
        offer={offer}
        subject={held === null ? undefined : t('inventory.detail.move.title', { name: held.name })}
        isBusy={isBusy}
        onSendAgain={() => void mover.sendAgain()}
        onDrop={mover.drop}
      />
      {outcome === null ? null : (
        <InlineAlert
          tone="error"
          title={outcome.words}
          description={
            isHeldHere ? t('inventory.detail.move.title', { name: held.name }) : undefined
          }
          end={
            isHeldHere ? (
              <Button size="small" busy={isBusy} onClick={() => void mover.sendAgain()}>
                {t('form.held.sendAgain')}
              </Button>
            ) : undefined
          }
          onDismiss={isHeldHere ? undefined : mover.dismissOutcome}
        />
      )}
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
