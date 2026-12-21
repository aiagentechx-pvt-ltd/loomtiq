import type { PermissionDefinition } from '@loomtiq/auth';

export const usersView = {
  module: 'access',
  menu: 'users',
  action: 'view',
  label: 'View users',
  group: 'setup',
  menuLabel: 'Users',
  moduleLabel: 'Administration',
} as const satisfies PermissionDefinition;

/** Creating a user. */
export const usersSave = {
  module: 'access',
  menu: 'users',
  action: 'save',
  label: 'Create users',
  group: 'setup',
  menuLabel: 'Users',
  moduleLabel: 'Administration',
} as const satisfies PermissionDefinition;

/**
 * A buyer invites a person at a supplier. Unlike the other user keys it needs no corporate
 * assignment: `guard` in admin.ts asks for one, and the invitation checks the key and the buyer's
 * branch scope instead (ADR-0031 D3).
 */
export const supplierUsersSave = {
  module: 'access',
  menu: 'supplier-users',
  action: 'save',
  label: 'Invite supplier users',
  group: 'setup',
  menuLabel: 'Supplier users',
  moduleLabel: 'Administration',
} as const satisfies PermissionDefinition;

/** Changing a user's details or role assignments, and deactivating or reactivating a user. */
export const usersEdit = {
  module: 'access',
  menu: 'users',
  action: 'edit',
  label: 'Edit users',
  group: 'setup',
  menuLabel: 'Users',
  moduleLabel: 'Administration',
} as const satisfies PermissionDefinition;

export const rolesView = {
  module: 'access',
  menu: 'roles',
  action: 'view',
  label: 'View roles',
  group: 'setup',
  menuLabel: 'Roles and permissions',
  moduleLabel: 'Administration',
} as const satisfies PermissionDefinition;

/** Creating a role, including a copy of another role. */
export const rolesSave = {
  module: 'access',
  menu: 'roles',
  action: 'save',
  label: 'Create roles',
  group: 'setup',
  menuLabel: 'Roles and permissions',
  moduleLabel: 'Administration',
} as const satisfies PermissionDefinition;

/** Changing a role's grants, and deactivating or reactivating a role. */
export const rolesEdit = {
  module: 'access',
  menu: 'roles',
  action: 'edit',
  label: 'Edit roles',
  group: 'setup',
  menuLabel: 'Roles and permissions',
  moduleLabel: 'Administration',
} as const satisfies PermissionDefinition;

/**
 * System key: held by the consumer that blocks the ERP user of an employee who
 * has left. No role can carry it. It is not `access.users.edit`, so the
 * last-administrator rule does not stand in the way of an exit.
 */
export const userExitEdit = {
  module: 'access',
  menu: 'user-exit',
  action: 'edit',
  label: 'Block the sign-in of an employee who has left',
  group: 'setup',
  menuLabel: 'Employee exit',
  moduleLabel: 'Administration',
  internal: true,
} as const satisfies PermissionDefinition;

/** The read-only "Plan and usage" screen. Only platform operations changes a plan, so there is no save or edit key. */
export const planView = {
  module: 'access',
  menu: 'plan',
  action: 'view',
  label: 'View plan and usage',
  group: 'setup',
  menuLabel: 'Plan and usage',
  moduleLabel: 'Administration',
} as const satisfies PermissionDefinition;

/**
 * System key: held by the deploy-time command that gives every user and branch that existed before
 * plans a seat or site in the ledger. No role can carry it.
 */
export const allocationBackfillEdit = {
  module: 'access',
  menu: 'allocation-backfill',
  action: 'edit',
  label: 'Count existing users and sites against the plan',
  group: 'setup',
  menuLabel: 'Plan backfill',
  moduleLabel: 'Administration',
  internal: true,
} as const satisfies PermissionDefinition;

/** The sign-in and session policy screen: reading it. */
export const policyView = {
  module: 'access',
  menu: 'policy',
  action: 'view',
  label: 'View sign-in and session policy',
  group: 'setup',
  menuLabel: 'Sign-in and session policy',
  moduleLabel: 'Administration',
} as const satisfies PermissionDefinition;

/** Changing the sign-in and session policy of the customer or of one application. */
export const policyEdit = {
  module: 'access',
  menu: 'policy',
  action: 'edit',
  label: 'Edit sign-in and session policy',
  group: 'setup',
  menuLabel: 'Sign-in and session policy',
  moduleLabel: 'Administration',
} as const satisfies PermissionDefinition;

/** The sign-in notices screen: listing notices. */
export const noticesView = {
  module: 'access',
  menu: 'notices',
  action: 'view',
  label: 'View sign-in notices',
  group: 'setup',
  menuLabel: 'Sign-in notices',
  moduleLabel: 'Administration',
} as const satisfies PermissionDefinition;

/** Creating a sign-in notice. */
export const noticesSave = {
  module: 'access',
  menu: 'notices',
  action: 'save',
  label: 'Create sign-in notices',
  group: 'setup',
  menuLabel: 'Sign-in notices',
  moduleLabel: 'Administration',
} as const satisfies PermissionDefinition;

/** Changing a sign-in notice, including ending it. */
export const noticesEdit = {
  module: 'access',
  menu: 'notices',
  action: 'edit',
  label: 'Edit sign-in notices',
  group: 'setup',
  menuLabel: 'Sign-in notices',
  moduleLabel: 'Administration',
} as const satisfies PermissionDefinition;

/** The floor devices screen: listing devices. */
export const devicesView = {
  module: 'access',
  menu: 'devices',
  action: 'view',
  label: 'View floor devices',
  group: 'setup',
  menuLabel: 'Floor devices',
  moduleLabel: 'Administration',
} as const satisfies PermissionDefinition;

/** Enrolling a floor device. */
export const devicesSave = {
  module: 'access',
  menu: 'devices',
  action: 'save',
  label: 'Enrol floor devices',
  group: 'setup',
  menuLabel: 'Floor devices',
  moduleLabel: 'Administration',
} as const satisfies PermissionDefinition;

/** Revoking a floor device. */
export const devicesEdit = {
  module: 'access',
  menu: 'devices',
  action: 'edit',
  label: 'Revoke floor devices',
  group: 'setup',
  menuLabel: 'Floor devices',
  moduleLabel: 'Administration',
} as const satisfies PermissionDefinition;

/** The floor badges: reading them. */
const badgesView = {
  module: 'access',
  menu: 'badges',
  action: 'view',
  label: 'View floor badges',
  group: 'setup',
  menuLabel: 'Floor badges',
  moduleLabel: 'Administration',
} as const satisfies PermissionDefinition;

/** Issuing a floor badge, or replacing the one a person holds. */
export const badgesSave = {
  module: 'access',
  menu: 'badges',
  action: 'save',
  label: 'Issue floor badges',
  group: 'setup',
  menuLabel: 'Floor badges',
  moduleLabel: 'Administration',
} as const satisfies PermissionDefinition;

/** Revoking a floor badge. */
export const badgesEdit = {
  module: 'access',
  menu: 'badges',
  action: 'edit',
  label: 'Revoke floor badges',
  group: 'setup',
  menuLabel: 'Floor badges',
  moduleLabel: 'Administration',
} as const satisfies PermissionDefinition;

/** Issuing a temporary floor PIN for a person, after an identity check. */
export const pinsSave = {
  module: 'access',
  menu: 'pins',
  action: 'save',
  label: 'Issue temporary PINs',
  group: 'setup',
  menuLabel: 'Floor PINs',
  moduleLabel: 'Administration',
} as const satisfies PermissionDefinition;

/**
 * The read-only security audit log. It is a report screen, so the key has no save or edit.
 * Its module is `audit`, not `access`, because the log is the tenant's, not the user administration's.
 */
export const securityEventsView = {
  module: 'audit',
  menu: 'security-events',
  action: 'view',
  label: 'View the security audit log',
  group: 'report',
  menuLabel: 'Security audit log',
  moduleLabel: 'Audit',
} as const satisfies PermissionDefinition;

/**
 * System key: held by the api host's worker that writes the sign-in events IAM recorded (a
 * sign-in, a failed one, a throttled one) to the security audit log. No role can carry it.
 */
export const signInEventEdit = {
  module: 'access',
  menu: 'sign-in-event',
  action: 'edit',
  label: 'Record sign-in events in the security audit log',
  group: 'setup',
  menuLabel: 'Sign-in events',
  moduleLabel: 'Administration',
  internal: true,
} as const satisfies PermissionDefinition;

/**
 * System key: held by the api host when a push provider reports a token dead, so the device row
 * that held it is removed. No role can carry it.
 */
export const pushDeviceEdit = {
  module: 'access',
  menu: 'push-device',
  action: 'edit',
  label: 'Remove push tokens the push service refused',
  group: 'setup',
  menuLabel: 'Push devices',
  moduleLabel: 'Administration',
  internal: true,
} as const satisfies PermissionDefinition;

export const permissions = [
  usersView,
  usersSave,
  usersEdit,
  supplierUsersSave,
  rolesView,
  rolesSave,
  rolesEdit,
  userExitEdit,
  planView,
  allocationBackfillEdit,
  policyView,
  policyEdit,
  securityEventsView,
  noticesView,
  noticesSave,
  noticesEdit,
  devicesView,
  devicesSave,
  devicesEdit,
  badgesView,
  badgesSave,
  badgesEdit,
  pinsSave,
  signInEventEdit,
  pushDeviceEdit,
];
