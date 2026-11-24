import type { PermissionDefinition } from '@loomtiq/auth';

export const settingsView = {
  module: 'master-data',
  menu: 'settings',
  action: 'view',
  label: 'View settings',
  group: 'master',
  menuLabel: 'Settings',
  moduleLabel: 'Master data',
} as const satisfies PermissionDefinition;

export const settingsEdit = {
  module: 'master-data',
  menu: 'settings',
  action: 'edit',
  label: 'Edit settings',
  group: 'master',
  menuLabel: 'Settings',
  moduleLabel: 'Master data',
} as const satisfies PermissionDefinition;

export const settingsPermissions = [settingsView, settingsEdit];
