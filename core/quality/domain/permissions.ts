import type { PermissionDefinition } from '@loomtiq/auth';

export const requestView = {
  module: 'quality',
  menu: 'request',
  action: 'view',
  label: 'View inspection requests',
  group: 'transaction',
  menuLabel: 'Inspection requests',
  moduleLabel: 'Quality',
} as const satisfies PermissionDefinition;

export const requestSave = {
  module: 'quality',
  menu: 'request',
  action: 'save',
  label: 'Create inspection requests',
  group: 'transaction',
  menuLabel: 'Inspection requests',
  moduleLabel: 'Quality',
} as const satisfies PermissionDefinition;

/** Registered from this module's index.ts. */
