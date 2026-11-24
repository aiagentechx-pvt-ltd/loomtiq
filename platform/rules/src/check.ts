import { assertDecisionDocument } from './domain/document';
import { RulesInputError } from './domain/errors';
import type { RulesSandbox } from './sandbox/pool';
import { getRulesSandbox } from './sandbox/shared';

export interface CheckDecisionOptions {
  /** Defaults to the process-wide pool. */
  sandbox?: RulesSandbox;
}

/**
 * The save-time check (technical plan D18): only input, output, decision-table and expression
 * nodes; the document compiles; every cell expression parses, within the sandbox's total check
 * budget. Throws `RulesInputError` listing every problem, or `RulesEvaluationError` when the
 * sandbox stopped the check.
 */
export async function checkDecisionDocument(content: unknown, options: CheckDecisionOptions = {}): Promise<void> {
  assertDecisionDocument(content);
  const issues = await (options.sandbox ?? getRulesSandbox()).check(content);
  if (issues.length > 0) {
    throw new RulesInputError(`The decision document has ${issues.length} problem(s): ${issues.join(' ')}`, issues);
  }
}

/**
 * The same check for a draft while a user edits it. It runs at lower priority than evaluations
 * and save-time checks and returns the problems instead of throwing. When the checker is busy it
 * throws `RulesEvaluationError` with reason `busy`; the editor can try again later.
 */
export async function findDecisionIssues(content: unknown, options: CheckDecisionOptions = {}): Promise<string[]> {
  try {
    assertDecisionDocument(content);
  } catch (error) {
    return [error instanceof Error ? error.message : String(error)];
  }
  return (options.sandbox ?? getRulesSandbox()).check(content, { priority: 'interactive' });
}
