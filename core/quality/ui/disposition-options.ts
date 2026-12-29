import type { DecideDispositionInput, InspectionRun } from '@loomtiq/contracts';
import type { MessageKey } from '@loomtiq/ui/shell';
import { isFailedUnit } from './decision-header-facts';

/** The five ways the mockup offers to close an inspection, in the order they are shown. */
export const dispositionChoices = ['release', 'partial', 'hold', 'reject', 'concession'] as const;
export type DispositionChoice = (typeof dispositionChoices)[number];

/** The choices a decision can carry; a concession waits for approvals. */
export type DecidableChoice = Exclude<DispositionChoice, 'concession'>;

/** A choice that moves stock, or says of each unit where it goes. */
export type StockChoice = Exclude<DecidableChoice, 'hold'>;

/** The command's action for a choice: a partial release is a release that lists the units it rejects. */
export function actionOf(choice: StockChoice): DecideDispositionInput['action'] {
  return choice === 'partial' ? 'release' : choice;
}

export interface DispositionOption {
  choice: DispositionChoice;
  titleKey: MessageKey;
  /** What the choice does, or, for a choice that cannot be made yet, why not. */
  descriptionKey: MessageKey;
}

export const dispositionOptions: readonly DispositionOption[] = [
  {
    choice: 'release',
    titleKey: 'quality.disposition.option.release',
    descriptionKey: 'quality.disposition.option.release.effect',
  },
  {
    choice: 'partial',
    titleKey: 'quality.disposition.option.partial',
    descriptionKey: 'quality.disposition.option.partial.effect',
  },
  {
    choice: 'hold',
    titleKey: 'quality.disposition.option.hold',
    descriptionKey: 'quality.disposition.option.hold.effect',
  },
  {
    choice: 'reject',
    titleKey: 'quality.disposition.option.reject',
    descriptionKey: 'quality.disposition.option.reject.effect',
  },
  {
    choice: 'concession',
    titleKey: 'quality.disposition.option.concession',
    descriptionKey: 'quality.disposition.option.concession.reason',
  },
];

/** Whether the inspector can decide with this choice today. */
export function isDecidable(choice: DispositionChoice): choice is DecidableChoice {
  return choice !== 'concession';
}

/** Why a finished run forbids releasing the lot: the server's `lot_result_failed` or `unit_result_failed`. */
export type ReleaseBlock = 'lot_failed' | 'unit_failed';

/** The reason Release is turned off, or null. The server stays the final word. */
export function releaseBlock(run: InspectionRun | null): ReleaseBlock | null {
  if (run === null) return null;
  if (run.lotResult?.verdict === 'fail') return 'lot_failed';
  return run.units.some(isFailedUnit) ? 'unit_failed' : null;
}

export interface OutcomeFacts {
  /** The lot's quantity as shown. */
  quantity: string;
  /** How many handling units the lot has; 0 while that is not known. */
  unitTotal: number;
  /** How many of them a partial release rejects. */
  rejectedCount: number;
}

export interface OptionOutcome {
  key: MessageKey;
  values: { quantity: string; total: number; released: number; rejected: number };
}

/** The key of the sentence built from the lot's units, for the choices that can be made; one form when its count is 1. */
function unitOutcomeKey(choice: DispositionChoice, facts: OutcomeFacts): MessageKey | null {
  const { unitTotal, rejectedCount } = facts;
  switch (choice) {
    case 'release':
      return unitTotal === 1
        ? 'quality.disposition.option.release.outcome.one'
        : 'quality.disposition.option.release.outcome';
    case 'partial':
      return unitTotal - rejectedCount === 1
        ? 'quality.disposition.option.partial.outcome.one'
        : 'quality.disposition.option.partial.outcome';
    case 'reject':
      return unitTotal === 1
        ? 'quality.disposition.option.reject.outcome.one'
        : 'quality.disposition.option.reject.outcome';
    default:
      return null;
  }
}

/** The sentence under a choice: built from the units when they are known, else what the choice does in general. */
export function optionOutcome(option: DispositionOption, facts: OutcomeFacts): OptionOutcome {
  const { quantity, unitTotal, rejectedCount } = facts;
  const unitKey = unitTotal > 0 ? unitOutcomeKey(option.choice, facts) : null;
  return {
    key: unitKey ?? option.descriptionKey,
    values: {
      quantity,
      total: unitTotal,
      released: unitTotal - rejectedCount,
      rejected: rejectedCount,
    },
  };
}
