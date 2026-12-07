import type { PermissionDefinition } from '@loomtiq/auth';

export const gateVisitView = {
  module: 'gate',
  menu: 'visit',
  action: 'view',
  label: 'View gate visits',
  group: 'transaction',
  menuLabel: 'Gate visits',
  moduleLabel: 'Gate',
} as const satisfies PermissionDefinition;

export const gateVisitSave = {
  module: 'gate',
  menu: 'visit',
  action: 'save',
  label: 'Record gate-in',
  group: 'transaction',
  menuLabel: 'Gate visits',
  moduleLabel: 'Gate',
} as const satisfies PermissionDefinition;

export const gateVisitEdit = {
  module: 'gate',
  menu: 'visit',
  action: 'edit',
  label: 'Record gate-out',
  group: 'transaction',
  menuLabel: 'Gate visits',
  moduleLabel: 'Gate',
} as const satisfies PermissionDefinition;

/** Registered from this module's index.ts. */
export const permissions = [gateVisitView, gateVisitSave, gateVisitEdit];
