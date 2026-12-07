import type { Unloading } from '@loomtiq/contracts';
import type { ReceivingLineState } from './receiving-line';

export type ReceivingStepState = 'done' | 'current' | 'waiting';

/** The steps in the order the page shows them. */
export const receivingStepOrder = ['receive', 'resolve', 'confirm'] as const;

export type ReceivingStepKey = (typeof receivingStepOrder)[number];

function currentStep(args: {
  confirmedNumber: string | null;
  lines: readonly ReceivingLineState[];
  unloadingState: Unloading['state'];
}): ReceivingStepKey | null {
  if (args.confirmedNumber !== null) return null;
  const waitsForDiscrepancy = args.lines.some(
    (line) => line.toleranceResult !== 'within' && line.discrepancies.length === 0,
  );
  if (waitsForDiscrepancy) return 'resolve';
  if (args.unloadingState === 'completed') return 'confirm';
  return 'receive';
}

function stateOf(key: ReceivingStepKey, currentIndex: number): ReceivingStepState {
  const index = receivingStepOrder.indexOf(key);
  if (index < currentIndex) return 'done';
  return index === currentIndex ? 'current' : 'waiting';
}

/** Where the person is in receiving. Display only: no step gates an action. */
export function receivingStepStates(args: {
  confirmedNumber: string | null;
  lines: readonly ReceivingLineState[];
  unloadingState: Unloading['state'];
}): Record<ReceivingStepKey, ReceivingStepState> {
  const current = currentStep(args);
  const currentIndex =
    current === null ? receivingStepOrder.length : receivingStepOrder.indexOf(current);
  return {
    receive: stateOf('receive', currentIndex),
    resolve: stateOf('resolve', currentIndex),
    confirm: stateOf('confirm', currentIndex),
  };
}
