import approvalRouting from './approval.routing.json';
import datePolicy from './date.policy.json';

export interface DecisionTemplate {
  key: string;
  content: Record<string, unknown>;
}

/**
 * Generic sample tables a new tenant starts from. Every key has a
 * `<key>.cases.json` file beside it that the unit tests evaluate. The
 * thresholds are sample values, not policy.
 */
export const decisionTemplates: readonly DecisionTemplate[] = [
  { key: 'approval.routing', content: approvalRouting },
  { key: 'date.policy', content: datePolicy },
];
