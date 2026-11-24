import { RulesSandbox, type RulesSandboxOptions } from './pool';

let shared: RulesSandbox | undefined;
let sharedOptions: RulesSandboxOptions = {};

/** The process-wide sandbox pool. It starts its children on first use. */
export function getRulesSandbox(): RulesSandbox {
  shared ??= new RulesSandbox(sharedOptions);
  return shared;
}

/** Set the options of the process-wide pool, for example at host start-up. Replaces a running pool. */
export function configureRulesSandbox(options: RulesSandboxOptions): RulesSandbox {
  shared?.dispose();
  sharedOptions = { ...options };
  shared = new RulesSandbox(sharedOptions);
  return shared;
}

/** Stop the process-wide pool's children. Call at shutdown and from tests. The next use starts a new pool. */
export function disposeRulesSandbox(): void {
  shared?.dispose();
  shared = undefined;
}
