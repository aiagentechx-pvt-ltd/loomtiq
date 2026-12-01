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

