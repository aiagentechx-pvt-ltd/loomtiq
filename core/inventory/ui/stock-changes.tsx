import { Button, HeldCommandNotice, InlineAlert } from '@loomtiq/ui/form';
import { useMessages } from '@loomtiq/ui/shell';
import { HoldStockDialog } from './hold-stock-dialog';
import { MoveStockDialog, type MoveWarning } from './move-stock-dialog';
import type { HoldReasonRead } from './use-hold-reasons';
import type { PlaceFinder } from './use-place-search';
import type { StockChanger } from './use-stock-change';

/** What the last change left to say once its dialog is closed: done, refused, or without an answer. */
export function ChangeNotices({ changer }: { changer: StockChanger }) {
  const t = useMessages();
  const { unanswered, offer, outcome, isBusy } = changer;
  // A change found after a reload is offered by its own notice, which draws Send again. One that lost
  // its answer on this page is not, so the alert below offers it and cannot be dismissed.
  const isOffered = offer?.kind === 'sendAgain';
  const isUnansweredHere = unanswered !== null && !isOffered;
  return (
    <>
      {outcome?.kind === 'done' ? (
        <InlineAlert
          tone="success"
          title={t(`inventory.detail.${outcome.about.action}.done`, { name: outcome.about.name })}
          onDismiss={changer.dismissOutcome}
        />
      ) : null}
      {outcome?.kind === 'failed' ? (
        <InlineAlert
          tone="error"
          title={outcome.words}
          description={t(`inventory.detail.${outcome.about.action}.title`, {
            name: outcome.about.name,
          })}
          end={
            isUnansweredHere ? (
              <Button size="small" busy={isBusy} onClick={() => void changer.sendAgain()}>
                {t('form.held.sendAgain')}
              </Button>
            ) : undefined
          }
          onDismiss={isUnansweredHere ? undefined : changer.dismissOutcome}
        />
      ) : null}
      <HeldCommandNotice
        offer={offer}
        subject={
          unanswered !== null && isOffered
            ? t(`inventory.detail.${unanswered.action}.title`, { name: unanswered.name })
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
  holdReasons: HoldReasonRead;
  warning?: MoveWarning;
  /** False while the host is still reading the warning for the line being moved. */
  warningReady?: boolean;
}

/** Changing stock on the page: the open dialog, or what the last change left to say. */
export function StockChanges({
  changer,
  findPlaces,
  holdReasons,
  warning,
  warningReady = true,
}: StockChangesProps) {
  if (changer.opened === null) return <ChangeNotices changer={changer} />;
  const { action, stock } = changer.opened;
  return action === 'move' ? (
    <MoveStockDialog
      changer={changer}
      stock={stock}
      findPlaces={findPlaces}
      warning={warning}
      warningReady={warningReady}
    />
  ) : (
    <HoldStockDialog changer={changer} action={action} stock={stock} holdReasons={holdReasons} />
  );
}
