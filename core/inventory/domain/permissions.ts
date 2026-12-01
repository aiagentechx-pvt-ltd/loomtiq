import type { PermissionDefinition } from '@loomtiq/auth';

export const receiptSave = {
  module: 'inventory',
  menu: 'receipt',
  action: 'save',
  label: 'Receive stock',
  group: 'transaction',
  menuLabel: 'Receipts',
  moduleLabel: 'Inventory',
} as const satisfies PermissionDefinition;

export const statusChangeSave = {
  module: 'inventory',
  menu: 'status-change',
  action: 'save',
  label: 'Change stock status',
  group: 'transaction',
  menuLabel: 'Status changes',
  moduleLabel: 'Inventory',
} as const satisfies PermissionDefinition;

export const locationSave = {
  module: 'inventory',
  menu: 'location',
  action: 'save',
  label: 'Create locations',
  group: 'transaction',
  menuLabel: 'Locations',
  moduleLabel: 'Inventory',
} as const satisfies PermissionDefinition;

export const trackingPolicySave = {
  module: 'inventory',
  menu: 'tracking-policy',
  action: 'save',
  label: 'Set the inspection rule of an item',
  group: 'transaction',
  menuLabel: 'Tracking policy',
  moduleLabel: 'Inventory',
} as const satisfies PermissionDefinition;

export const stockView = {
  module: 'inventory',
  menu: 'stock',
  action: 'view',
  label: 'View stock',
  group: 'report',
  menuLabel: 'Stock',
  moduleLabel: 'Inventory',
} as const satisfies PermissionDefinition;

export const ledgerView = {
  module: 'inventory',
  menu: 'ledger',
  action: 'view',
  label: 'View the stock ledger',
  group: 'report',
  menuLabel: 'Ledger',
  moduleLabel: 'Inventory',
} as const satisfies PermissionDefinition;

/** Registered from this module's index.ts. */
export const permissions = [
  receiptSave,
  statusChangeSave,
  locationSave,
  trackingPolicySave,
  stockView,
  ledgerView,
];
