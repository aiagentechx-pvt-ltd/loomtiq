import type { DecideDispositionInput } from '@loomtiq/contracts';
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
