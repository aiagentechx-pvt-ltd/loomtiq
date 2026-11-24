import type { EmployeeStatus, ExitPolicy, StatusChangeTrigger } from '@loomtiq/contracts';

/** What happened to the separation record. */
export type ExitTrigger = 'separation_approved' | 'fnf_settled';

/**
 * Until tenant settings exist every tenant has this policy. The
 * application reads it from one place, `exitPolicyFor`, which the settings
 * work replaces.
 */
export const defaultExitPolicy: ExitPolicy = 'manual';

export interface ExitDecision {
  readonly makeInactive: boolean;
  /** Set when `makeInactive` is true. */
  readonly trigger?: StatusChangeTrigger;
}

const NONE: ExitDecision = { makeInactive: false };

/**
 * Whether the tenant's policy turns this trigger into a status change.
 * `manual` never does. An employee who is already inactive stays as is, so no
 * second event is written.
 */
export function decideExit(
  policy: ExitPolicy,
  trigger: ExitTrigger,
  current: EmployeeStatus,
): ExitDecision {
  if (current === 'inactive') {
    return NONE;
  }
  switch (policy) {
    case 'manual':
      return NONE;
    case 'on_separation_approved':
      return trigger === 'separation_approved'
        ? { makeInactive: true, trigger: 'policy_on_separation_approved' }
        : NONE;
    case 'on_fnf_settled':
      return trigger === 'fnf_settled'
        ? { makeInactive: true, trigger: 'policy_on_fnf_settled' }
        : NONE;
    default: {
      const unknown: never = policy;
      throw new Error(`Unknown exit policy ${JSON.stringify(unknown)}.`);
    }
  }
}

/**
 * The reason stored when the policy changes the status. It is a code, not
 * English: the screen translates it (`workforce.reason.<code>`).
 */
export function policyReason(trigger: ExitTrigger): ExitTrigger {
  return trigger;
}
