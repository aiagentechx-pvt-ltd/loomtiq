import type { Unloading } from '@loomtiq/contracts';
import type { ReceivingLineState } from './receiving-line';
import { lotsOfOrderLine } from './receiving-lots';

export type ReceivingStepState = 'done' | 'current' | 'waiting';

/** The steps in the order the page shows them. */
export const receivingStepOrder = [
  'gate',
  'dimensions',
  'receive',
  'resolve',
  'confirm',
  'putaway',
] as const;

export type ReceivingStepKey = (typeof receivingStepOrder)[number];

/** The steps this page works through, in the order it works through them. */
const workedSteps = ['receive', 'resolve', 'confirm'] as const;

type WorkedStepKey = (typeof workedSteps)[number];

function currentStep(args: {
  confirmedNumber: string | null;
  lines: readonly ReceivingLineState[];
  unloadingState: Unloading['state'];
}): WorkedStepKey | null {
  if (args.confirmedNumber !== null) return null;
  const waitsForDiscrepancy = args.lines.some(
    (line) =>
      line.toleranceResult !== 'within' &&
      lotsOfOrderLine(args.lines, line.purchaseOrderLineId).every(
        (lot) => lot.discrepancies.length === 0,
      ),
  );
  if (waitsForDiscrepancy) return 'resolve';
  if (args.unloadingState === 'completed') return 'confirm';
  return 'receive';
}

function stateOf(key: WorkedStepKey, currentIndex: number): ReceivingStepState {
  const index = workedSteps.indexOf(key);
  if (index < currentIndex) return 'done';
  return index === currentIndex ? 'current' : 'waiting';
}

/**
 * Where the person is in receiving. Display only: no step gates an action. Gate in is done when
 * the delivery has a gate visit. Dimensions and Putaway happen on other pages, so they only wait.
 * On the review page Confirm is current, and an earlier step the stage has not finished waits.
 */
export function receivingStepStates(args: {
  page?: 'work' | 'review';
  hasGateVisit: boolean;
  confirmedNumber: string | null;
  lines: readonly ReceivingLineState[];
  unloadingState: Unloading['state'];
}): Record<ReceivingStepKey, ReceivingStepState> {
  const current = currentStep(args);
  const currentIndex = current === null ? workedSteps.length : workedSteps.indexOf(current);
  const onReview = args.page === 'review' && args.confirmedNumber === null;
  const shown = (key: WorkedStepKey): ReceivingStepState => {
    const state = stateOf(key, currentIndex);
    if (!onReview) return state;
    if (key === 'confirm') return 'current';
    return state === 'current' ? 'waiting' : state;
  };
  return {
    gate: args.hasGateVisit ? 'done' : 'waiting',
    dimensions: 'waiting',
    receive: shown('receive'),
    resolve: shown('resolve'),
    confirm: shown('confirm'),
    putaway: 'waiting',
  };
}
