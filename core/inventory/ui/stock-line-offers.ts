import { qualityHoldReasonCode, type StockLine } from '@loomtiq/contracts';
import type { MessageKey } from '@loomtiq/ui/shell';
import type { ChosenStock, StockAction } from './stock-change-commands';

/** What the person may do with the chosen line, and what each button starts. */
export interface StockLineActionSetup {
  canMove: boolean;
  canChangeStatus: boolean;
  /** An earlier change has no answer yet: it is settled before another one starts. */
  isUnanswered: boolean;
  /** Opens the dialog of the action. */
  onOpen: (action: StockAction, stock: ChosenStock) => void;
  /** Opens the inspection that decides a line; absent for a person without access to inspections. */
  onOpenInspection?: (line: StockLine) => void;
}

/** One button of the card: what it starts, or why it is off. */
export type ActionOffer = {
  labelKey: MessageKey;
} & ({ offReasonKey: MessageKey } | { onPress: () => void });

function isAwaitingQuality(line: StockLine): boolean {
  return line.statusReason === qualityHoldReasonCode;
}

/** The line that waits for quality: the chosen one, or one in its handling unit. */
function lineAwaitingQuality({ line, unit }: ChosenStock): StockLine | undefined {
  const lines = unit === null ? [] : [...unit.contents, ...unit.nestedContents];
  return [line, ...lines].find(isAwaitingQuality);
}

/** Whether the chosen line, or a line in its handling unit, still waits for its inspection. */
export function waitsForQuality(stock: ChosenStock): boolean {
  return lineAwaitingQuality(stock) !== undefined;
}

/** An action that opens a dialog, or why the person cannot start it now. */
function dialogOffer(
  action: StockAction,
  {
    stock,
    setup,
    isAllowed,
  }: { stock: ChosenStock; setup: StockLineActionSetup | undefined; isAllowed: boolean },
): ActionOffer {
  const labelKey = `inventory.detail.${action}` as const;
  if (setup === undefined || !isAllowed) {
    return { labelKey, offReasonKey: `inventory.detail.${action}.reason.access` };
  }
  if (setup.isUnanswered) return { labelKey, offReasonKey: 'inventory.detail.unanswered' };
  return { labelKey, onPress: () => setup.onOpen(action, stock) };
}

/**
 * Stock that waits for quality stays where it is, also in a handling unit: its inspection request
 * names the stock line, and a move makes a new line, so the decision would not find the stock.
 */
export function moveOffer(
  stock: ChosenStock,
  setup: StockLineActionSetup | undefined,
): ActionOffer {
  const offer = dialogOffer('move', { stock, setup, isAllowed: setup?.canMove ?? false });
  return 'onPress' in offer && waitsForQuality(stock)
    ? { labelKey: offer.labelKey, offReasonKey: 'inventory.detail.move.reason.quality' }
    : offer;
}

/** Quality alone frees stock that waits for it, so Release opens the inspection instead. */
function inspectionOffer(line: StockLine, setup: StockLineActionSetup | undefined): ActionOffer {
  const labelKey = 'inventory.detail.release';
  const onOpenInspection = setup?.onOpenInspection;
  return onOpenInspection === undefined
    ? { labelKey, offReasonKey: 'inventory.detail.release.reason.quality' }
    : { labelKey, onPress: () => onOpenInspection(line) };
}

/** Put on hold for available stock, Release for held stock, and neither for blocked or damaged stock. */
export function holdOffer(
  stock: ChosenStock,
  setup: StockLineActionSetup | undefined,
): ActionOffer {
  const context = { stock, setup, isAllowed: setup?.canChangeStatus ?? false };
  switch (stock.line.status) {
    case 'available':
      return dialogOffer('hold', context);
    case 'quality_hold': {
      const awaiting = lineAwaitingQuality(stock);
      return awaiting === undefined
        ? dialogOffer('release', context)
        : inspectionOffer(awaiting, setup);
    }
    case 'blocked':
    case 'damaged':
      return {
        labelKey: 'inventory.detail.hold',
        offReasonKey: 'inventory.detail.hold.reason.status',
      };
  }
}
