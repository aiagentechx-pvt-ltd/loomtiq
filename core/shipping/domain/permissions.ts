import type { PermissionDefinition } from '@loomtiq/auth';

export const dispatchView = {
  module: 'shipping',
  menu: 'dispatch',
  action: 'view',
  label: 'View dispatches',
  group: 'transaction',
  menuLabel: 'Dispatches',
  moduleLabel: 'Shipping',
} as const satisfies PermissionDefinition;

export const dispatchSave = {
  module: 'shipping',
  menu: 'dispatch',
  action: 'save',
  label: 'Make dispatches',
  group: 'transaction',
  menuLabel: 'Dispatches',
  moduleLabel: 'Shipping',
} as const satisfies PermissionDefinition;

export const gateOutSave = {
  module: 'shipping',
  menu: 'gate-out',
  action: 'save',
  label: 'Record dispatch gate-out',
  group: 'transaction',
  menuLabel: 'Dispatch gate-out',
  moduleLabel: 'Shipping',
} as const satisfies PermissionDefinition;

/** Registered from this module's index.ts. */
export const permissions = [dispatchView, dispatchSave, gateOutSave];
