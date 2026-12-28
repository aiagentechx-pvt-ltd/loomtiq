import type { MessageKey } from '@loomtiq/ui/shell';
import type { DecidableChoice } from './disposition-options';

export interface AfterDecisionRow {
  key: string;
  labelKey: MessageKey;
  /** `applies` happens when the decision is submitted; `notSetUp` is a slot for a feature that does not exist yet. */
  status: 'applies' | 'notSetUp';
}

/** What follows a decision on the stock, in the order the page shows it. Only the stock change is real today. */
const afterStockDecision: readonly AfterDecisionRow[] = [
  { key: 'stock', labelKey: 'quality.effect.after.stock', status: 'applies' },
  { key: 'claim', labelKey: 'quality.effect.after.claim', status: 'notSetUp' },
  { key: 'connected', labelKey: 'quality.effect.after.connected', status: 'notSetUp' },
  { key: 'scorecard', labelKey: 'quality.effect.after.scorecard', status: 'notSetUp' },
  { key: 'planning', labelKey: 'quality.effect.after.planning', status: 'notSetUp' },
];

/** Asking for more units moves nothing and tells nobody else yet: it only makes a request. */
const afterInspectMore: readonly AfterDecisionRow[] = [
  { key: 'request', labelKey: 'quality.effect.after.request', status: 'applies' },
];

export function afterDecisionRows(choice: DecidableChoice | null): readonly AfterDecisionRow[] {
  return choice === 'hold' ? afterInspectMore : afterStockDecision;
}
