/**
 * The one place the security audit log's text lives. `detail` is a short factual line, in English
 * for now (technical plan D21). The server runtime cannot import `@loomtiq/ui`, which holds the
 * screens' catalogue, so these keys follow the same `key: template` shape and move there as one
 * block when the server gets a message layer.
 */
export const securityEventMessages = {
  'securityEvent.branchChange': 'Active branch changed',
  'securityEvent.userCreated': 'User created by {actor}',
  'securityEvent.userDeactivated': 'User deactivated by {actor}',
  'securityEvent.userReactivated': 'User reactivated by {actor}',
  'securityEvent.assignmentAdded': 'Access assignment added by {actor}',
  'securityEvent.assignmentRemoved': 'Access assignment removed by {actor}',
  'securityEvent.roleRights': 'Rights of role {role} changed by {actor}',
  'securityEvent.roleRightsUnknown': 'Rights of a role changed by {actor}',
  'securityEvent.passwordFirst': 'Temporary password issued by {actor}',
  'securityEvent.passwordReset': 'Password reset by {actor}',
  'securityEvent.pinIssued': 'Temporary PIN issued by {actor}',
  'securityEvent.passwordChanged': 'Password changed by the employee',
  'securityEvent.signIn': 'Signed in',
  'securityEvent.failedSignIn': 'Sign-in failed: {reason}',
  'securityEvent.exitRestriction': 'Access blocked after the employee left, Workforce status {status}',
  'securityEvent.logout': 'Signed out',
  'securityEvent.sessionReplaced':
    'Session ended: the employee signed in again on the same channel',
  'securityEvent.sessionIdle': 'Session ended after idle time',
  'securityEvent.sessionAbsolute': 'Session ended at its maximum lifetime',
  'securityEvent.sessionLocked': 'Screen locked after idle time',
  'securityEvent.sessionUnlocked': 'Screen unlocked with the password',
  'securityEvent.yes': 'Yes',
  'securityEvent.no': 'No',
  'securityEvent.field.employee_code': 'Employee code',
  'securityEvent.field.display_name': 'Name',
  'securityEvent.field.email': 'Email',
  'securityEvent.field.user_kind': 'Kind of user',
  'securityEvent.field.party_id': 'Supplier',
  'securityEvent.field.active': 'Active',
  'securityEvent.field.default_branch_id': 'Default branch',
  'securityEvent.field.active_level': 'Working level',
  'securityEvent.field.active_branch_id': 'Active branch',
  'securityEvent.field.active_company_id': 'Active company',
  'securityEvent.field.user_id': 'User',
  'securityEvent.field.role_id': 'Role',
  'securityEvent.field.level': 'Level',
  'securityEvent.field.branch_id': 'Branch',
  'securityEvent.field.company_id': 'Company',
  'securityEvent.field.unit_id': 'Region',
  'securityEvent.field.reason': 'Reason',
  'securityEvent.field.checked_by': 'Identity checked by',
  'securityEvent.field.check_method': 'Check method',
  'securityEvent.field.checked_at': 'Checked at',
  'securityEvent.field.expires_at': 'Expires at',
  'securityEvent.field.hr_status': 'Workforce status',
  'securityEvent.field.blocked_at': 'Blocked at',
  'securityEvent.field.category': 'Reason',
  'securityEvent.field.device_id': 'Device',
  'securityEvent.field.channel': 'Channel',
  'securityEvent.value.reason.first': 'First password',
  'securityEvent.value.reason.reset': 'Reset',
  'securityEvent.value.level.branch': 'Branch',
  'securityEvent.value.level.company': 'Company',
  'securityEvent.value.level.unit': 'Region',
  'securityEvent.value.level.corporate': 'Corporate',
  'securityEvent.value.active_level.branch': 'Branch',
  'securityEvent.value.active_level.company': 'Company',
  'securityEvent.value.active_level.unit': 'Region',
  'securityEvent.value.active_level.corporate': 'Corporate',
  'securityEvent.value.reason.changed': 'Changed by the employee',
  'securityEvent.value.reason.replaced': 'Signed in again on the same channel',
  'securityEvent.value.reason.idle': 'Idle time',
  'securityEvent.value.reason.absolute': 'Maximum lifetime reached',
  'securityEvent.value.reason.ended-by-user': 'Ended by the employee from another session',
  'securityEvent.value.channel.web': 'Web app',
  'securityEvent.value.channel.mobile': 'Mobile app',
  'securityEvent.value.category.unknown-code': 'Unknown employee code',
  'securityEvent.value.category.wrong-password': 'Wrong password',
  'securityEvent.value.category.wrong-current-password': 'Wrong current password when changing it',
  'securityEvent.value.category.wrong-unlock-password': 'Wrong password when unlocking the screen',
  'securityEvent.value.category.throttled': 'Too many attempts, waiting before the next',
  'securityEvent.value.category.access-not-active': 'Access not active',
  'securityEvent.value.category.temporary-expired': 'Temporary password already used or expired',
  'securityEvent.value.hr_status.inactive': 'Inactive',
  'securityEvent.value.hr_status.active': 'Active',
} as const;

export type SecurityEventMessageKey = keyof typeof securityEventMessages;

export function securityEventMessage(
  key: SecurityEventMessageKey,
  values: Readonly<Record<string, string>> = {},
): string {
  return securityEventMessages[key].replace(
    /\{(\w+)\}/g,
    (match, name: string) => values[name] ?? match,
  );
}

/** The label of a stored field. A field nobody named shows as stored. */
export function securityEventFieldLabel(field: string): string {
  return lookup(`securityEvent.field.${field}`) ?? field;
}

/** The text of a stored value: Yes or No for a flag, a named value where there is one, else as stored. */
export function securityEventValueText(field: string, value: unknown): string | null {
  if (value === null || value === undefined) {
    return null;
  }
  if (typeof value === 'boolean') {
    return securityEventMessage(value ? 'securityEvent.yes' : 'securityEvent.no');
  }
  if (typeof value === 'string') {
    return lookup(`securityEvent.value.${field}.${value}`) ?? value;
  }
  return typeof value === 'number' ? String(value) : JSON.stringify(value);
}

function lookup(key: string): string | undefined {
  return (securityEventMessages as Record<string, string>)[key];
}
