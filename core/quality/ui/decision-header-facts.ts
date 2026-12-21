import type { WorklistRow } from '@loomtiq/contracts';
import { formatPlainDate, quantityText } from '@loomtiq/ui/form';
import type { MessageKey } from '@loomtiq/ui/shell';

const SUBTITLE_SEPARATOR = ' · ';

const DECISION_NEEDED_STATES: readonly WorklistRow['state'][] = ['ready', 'awaiting_decision'];

/** Whether the request is waiting for the inspector's decision. */
export function isDecisionNeeded(state: WorklistRow['state']): boolean {
  return DECISION_NEEDED_STATES.includes(state);
}

export interface DecisionSubtitleText {
  /** The words for a deadline, given the date as it is shown. */
  due: (date: string) => string;
  /** The words for where the lot sits. */
  at: (place: { code: string; name: string }) => string;
  /** The words for how many handling units the request covers. */
  units: (count: number) => string;
}

/** The request's facts for the header line; a fact the request does not have is left out. */
export function decisionSubtitle(row: WorklistRow, text: DecisionSubtitleText): string {
  const parts = [
    row.number,
    row.supplier === null ? '' : `${row.supplier.code} ${row.supplier.name}`,
    `${row.item.code} ${row.item.name}`,
    row.variant === null ? '' : row.variant.label,
    quantityText(row.lot.quantity),
    row.dueDate === null ? '' : text.due(formatPlainDate(row.dueDate)),
    row.place ? text.at(row.place) : '',
    row.unitCount === undefined ? '' : text.units(row.unitCount),
  ];
  return parts.filter((part) => part !== '').join(SUBTITLE_SEPARATOR);
}

/** "Decision needed" while the request waits for the inspector; otherwise the state's own word. */
export function decisionStateKey(state: WorklistRow['state']): MessageKey {
  return isDecisionNeeded(state) ? 'quality.disposition.decisionNeeded' : `quality.state.${state}`;
}
