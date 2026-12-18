import type { EventRule } from '@loomtiq/audit';
import { securityActivities, type SecurityActivity } from '@loomtiq/contracts';

/**
 * The vocabulary of the security audit log: the ten activities, which stored audit rows
 * make each one, and who writes the ones that nothing writes yet. A writer of a new event adds its
 * rule here, so `GET /audit/security-events` shows it, and removes the activity from `pendingWriters`.
 */
export { securityActivities, type SecurityActivity };

/** One stored shape of one activity. `key` names the shape and picks its text. */
export interface SecurityEventRule extends EventRule {
  readonly activity: SecurityActivity;
}

/**
 * The stored rows behind each activity. Rules never match the same row, so a row is one activity at most.
 *
 * - A branch switch is the three `active_*` fields of the user (`grantScopeSwitch`). `default_branch_id`
 *   is an administrator setting a default, not a switch, and is not an event.
 * - Access changes are a new user, a user made active or inactive, a scope assignment added or
 *   removed, and a role's rights (`permission_keys`, whole, before and after). The per-key
 *   `role_permission` rows say the same thing again, so they are not events.
 * - A password change is the support desk issuing a temporary password (`password_issue`), or the
 *   employee changing their own (`password_change`). The support desk issuing a temporary floor
 *   PIN (`pin_issue`) is the same activity: the PIN is a credential.
 * - A sign-in (`sign_in`) and a failed one (`failed_sign_in`, with its category, for a code that
 *   does not exist as well as one that does) are recorded by IAM and written here by the api host.
 * - An exit restriction is the audit row `blockExitedUser` writes.
 * - A sign-out (`session_logout`), the end of a session by a newer sign-in on its channel, idle time,
 *   its lifetime or the person ending their other sessions (`session_termination`, with the reason), and the screen locking or unlocking
 *   (`session_lock`, `session_unlock`) are written by the session code. The requirements' "activity" is
 *   the lock and the unlock: the changes of state of a session. A heartbeat is never an event. A
 *   session that ends because of a password change or an employee exit is recorded by that event
 *   (`password-change`, `exit-restriction`), not a second time here. `session_start` rows are
 *   written as well but are the `login` event IAM already records, so no rule reads them.
 */
export const securityEventRules: readonly SecurityEventRule[] = [
  {
    key: 'branch-switch',
    activity: 'branch-change',
    module: 'access',
    entity: 'app_user',
    actions: ['update'],
    fields: ['active_level', 'active_branch_id', 'active_company_id'],
    subject: 'entity',
  },
  {
    key: 'user-created',
    activity: 'access-change',
    module: 'access',
    entity: 'app_user',
    actions: ['insert'],
    excludeFields: ['write_outcome'],
    subject: 'entity',
  },
  {
    key: 'user-active',
    activity: 'access-change',
    module: 'access',
    entity: 'app_user',
    actions: ['update'],
    fields: ['active'],
    subject: 'entity',
  },
  {
    key: 'assignment',
    activity: 'access-change',
    module: 'access',
    entity: 'scope_assignment',
    actions: ['insert', 'delete'],
    excludeFields: ['write_outcome'],
    subject: { field: 'user_id' },
  },
  {
    key: 'role-rights',
    activity: 'access-change',
    module: 'access',
    entity: 'role',
    fields: ['permission_keys'],
    subject: 'none',
  },
  {
    key: 'password-issue',
    activity: 'password-change',
    module: 'access',
    entity: 'password_issue',
    actions: ['insert'],
    excludeFields: ['write_outcome'],
    subject: { field: 'user_id' },
  },
  {
    key: 'pin-issue',
    activity: 'password-change',
    module: 'access',
    entity: 'pin_issue',
    actions: ['insert'],
    excludeFields: ['write_outcome'],
    subject: { field: 'user_id' },
  },
  {
    key: 'password-change',
    activity: 'password-change',
    module: 'access',
    entity: 'password_change',
    actions: ['insert'],
    excludeFields: ['write_outcome'],
    subject: { field: 'user_id' },
  },
  {
    key: 'sign-in',
    activity: 'login',
    module: 'access',
    entity: 'sign_in',
    actions: ['insert'],
    excludeFields: ['write_outcome'],
    subject: { field: 'user_id' },
  },
  {
    key: 'failed-sign-in',
    activity: 'failed-login',
    module: 'access',
    entity: 'failed_sign_in',
    actions: ['insert'],
    excludeFields: ['write_outcome'],
    // An unknown code has no user, so no subject: the event names nobody.
    subject: { field: 'user_id' },
  },
  {
    key: 'exit-restriction',
    activity: 'exit-restriction',
    module: 'access',
    entity: 'employee_exit_restriction',
    actions: ['insert'],
    excludeFields: ['write_outcome'],
    subject: { field: 'employee_code' },
  },
  {
    key: 'logout',
    activity: 'logout',
    module: 'access',
    entity: 'session_logout',
    actions: ['insert'],
    excludeFields: ['write_outcome'],
    subject: { field: 'user_id' },
  },
  {
    key: 'session-ended',
    activity: 'session-termination',
    module: 'access',
    entity: 'session_termination',
    actions: ['insert'],
    excludeFields: ['write_outcome'],
    subject: { field: 'user_id' },
  },
  {
    key: 'session-locked',
    activity: 'activity',
    module: 'access',
    entity: 'session_lock',
    actions: ['insert'],
    excludeFields: ['write_outcome'],
    subject: { field: 'user_id' },
  },
  {
    key: 'session-unlocked',
    activity: 'activity',
    module: 'access',
    entity: 'session_unlock',
    actions: ['insert'],
    excludeFields: ['write_outcome'],
    subject: { field: 'user_id' },
  },
];

/** The activities that have a rule, so at least one writer today. */
export const writtenActivities: readonly SecurityActivity[] = securityActivities.filter(
  (activity) => securityEventRules.some((rule) => rule.activity === activity),
);

/** The activities nothing writes yet, and the task that will write each. */
export const pendingWriters = {
  'year-change': 'working-context',
} as const satisfies Partial<Record<SecurityActivity, string>>;

export function rulesFor(activity: SecurityActivity | undefined): readonly SecurityEventRule[] {
  return activity === undefined
    ? securityEventRules
    : securityEventRules.filter((rule) => rule.activity === activity);
}
