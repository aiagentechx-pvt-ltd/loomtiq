/** Malformed input to the rules package: a bad date, number, amount, or document. */
export class RulesInputError extends Error {
  readonly code = 'rules_input';
  /** Each problem found when a document was checked, when there is more than one. */
  readonly issues: readonly string[];
  constructor(message: string, issues: readonly string[] = []) {
    super(message);
    this.name = 'RulesInputError';
    this.issues = issues;
  }
}

/** No version of the decision is effective on the requested date. */
export class DecisionNotFoundError extends Error {
  readonly code = 'decision_not_found';
  constructor(key: string, asOf: string) {
    super(`No decision ${key} is effective on ${asOf}.`);
    this.name = 'DecisionNotFoundError';
  }
}

/**
 * Why the sandbox could not give an answer:
 * - `timeout`: the evaluation or check ran past its time limit and its process was stopped;
 * - `unresponsive`: the process stopped answering (the watchdog) and was stopped;
 * - `memory`: the process ran out of its memory limit;
 * - `crashed`: the process exited unexpectedly;
 * - `unavailable`: the sandbox could not start a process, or it is shut down;
 * - `busy`: an interactive check found the queue full (try again later);
 * - `engine`: the rules engine itself reported an error for this document and input.
 */
export type RulesEvaluationReason =
  | 'timeout'
  | 'unresponsive'
  | 'memory'
  | 'crashed'
  | 'unavailable'
  | 'busy'
  | 'engine';

/** A decision could not be evaluated or checked in the sandbox (technical plan D18). */
export class RulesEvaluationError extends Error {
  readonly code = 'rules_evaluation';
  constructor(
    readonly reason: RulesEvaluationReason,
    message: string,
  ) {
    super(message);
    this.name = 'RulesEvaluationError';
  }
}
