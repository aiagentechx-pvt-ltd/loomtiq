import type { MessageKey } from '@loomtiq/ui/shell';

export interface AfterDecisionRow {
  key: string;
  labelKey: MessageKey;
  /** `applies` happens when the decision is submitted; `notSetUp` is a slot for a feature that does not exist yet. */
  status: 'applies' | 'notSetUp';
}

/** What follows a decision, in the order the page shows it. Only the stock change is real today. */
export const afterDecisionRows: readonly AfterDecisionRow[] = [
  { key: 'stock', labelKey: 'quality.effect.after.stock', status: 'applies' },
  { key: 'claim', labelKey: 'quality.effect.after.claim', status: 'notSetUp' },
  { key: 'connected', labelKey: 'quality.effect.after.connected', status: 'notSetUp' },
  { key: 'scorecard', labelKey: 'quality.effect.after.scorecard', status: 'notSetUp' },
  { key: 'planning', labelKey: 'quality.effect.after.planning', status: 'notSetUp' },
];
