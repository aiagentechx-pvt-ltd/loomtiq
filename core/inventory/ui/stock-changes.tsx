import { Button, HeldCommandNotice, InlineAlert } from '@loomtiq/ui/form';
import { useMessages } from '@loomtiq/ui/shell';
import { HoldStockDialog } from './hold-stock-dialog';
import { MoveStockDialog } from './move-stock-dialog';
import type { HoldReasonRead } from './use-hold-reasons';
import type { PlaceFinder } from './use-place-search';
import type { StockChanger } from './use-stock-change';

/** What the last change left to say once its dialog is closed: done, refused, or without an answer. */
function ChangeNotices({ changer }: { changer: StockChanger }) {
  const t = useMessages();
  const { held, offer, outcome, isBusy } = changer;
  // A change found after a reload is offered by its own notice, which draws Send again. One that lost
  // its answer on this page is not, so the alert below offers it and cannot be dismissed.
  const isOffered = offer?.kind === 'sendAgain';
  const isHeldHere = held !== null && !isOffered;
  return (
    <>
      {outcome?.kind === 'done' ? (
        <InlineAlert
          tone="success"
          title={t(`inventory.detail.${outcome.action}.done`, { name: outcome.name })}
          onDismiss={changer.dismissOutcome}
        />
      ) : null}
      {outcome?.kind === 'failed' ? (
        <InlineAlert
          tone="error"
          title={outcome.words}
          description={t(`inventory.detail.${outcome.action}.title`, { name: outcome.name })}
          end={
            isHeldHere ? (
              <Button size="small" busy={isBusy} onClick={() => void changer.sendAgain()}>
                {t('form.held.sendAgain')}
              </Button>
            ) : undefined
          }
          onDismiss={isHeldHere ? undefined : changer.dismissOutcome}
        />
      ) : null}
      <HeldCommandNotice
        offer={offer}
        subject={
          held !== null && isOffered
            ? t(`inventory.detail.${held.action}.title`, { name: held.name })
            : undefined
        }
        isBusy={isBusy}
        onSendAgain={() => void changer.sendAgain()}
        onDrop={changer.drop}
      />
    </>
  );
}

export interface StockChangesProps {
  changer: StockChanger;
  findPlaces: PlaceFinder;
  reasons: HoldReasonRead;
}

/** Changing stock on the page: the open dialog, or what the last change left to say. */
export function StockChanges({ changer, findPlaces, reasons }: StockChangesProps) {
  if (changer.opened === null) return <ChangeNotices changer={changer} />;
  const { action, stock } = changer.opened;
  return action === 'move' ? (
    <MoveStockDialog changer={changer} stock={stock} findPlaces={findPlaces} />
  ) : (
    <HoldStockDialog changer={changer} action={action} stock={stock} reasons={reasons} />
  );
}
