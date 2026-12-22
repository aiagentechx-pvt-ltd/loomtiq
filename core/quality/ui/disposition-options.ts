import type { DecideDispositionInput, InspectionRun } from '@loomtiq/contracts';
import type { MessageKey } from '@loomtiq/ui/shell';

/** The five ways the mockup offers to close an inspection, in the order they are shown. */
export const dispositionChoices = ['release', 'partial', 'hold', 'reject', 'concession'] as const;
export type DispositionChoice = (typeof dispositionChoices)[number];

/** The choices the decide command can carry; the others wait for results, sampling and approvals. */
export type DecidableChoice = Extract<DispositionChoice, DecideDispositionInput['action']>;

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
    descriptionKey: 'quality.disposition.option.partial.reason',
  },
  {
    choice: 'hold',
    titleKey: 'quality.disposition.option.hold',
    descriptionKey: 'quality.disposition.option.hold.reason',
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
  return choice === 'release' || choice === 'reject';
}

/** Why a finished run forbids releasing the lot: the server's `lot_result_failed` or `unit_result_failed`. */
export type ReleaseBlock = 'lot_failed' | 'unit_failed';

/** The reason Release is turned off, or null. The server stays the final word. */
export function releaseBlock(run: InspectionRun | null): ReleaseBlock | null {
  if (run === null) return null;
  if (run.lotResult?.verdict === 'fail') return 'lot_failed';
  return run.units.some((unit) => unit.score?.verdict === 'fail') ? 'unit_failed' : null;
}
