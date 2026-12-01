import type { PermissionDefinition } from '@loomtiq/auth';

export const purchaseOrderSave = {
  module: 'purchasing',
  menu: 'purchase-order',
  action: 'save',
  label: 'Create purchase orders',
  group: 'transaction',
  menuLabel: 'Purchase orders',
  moduleLabel: 'Purchasing',
} as const satisfies PermissionDefinition;

export const purchaseOrderApprove = {
  module: 'purchasing',
  menu: 'purchase-order',
  action: 'approve',
  label: 'Confirm purchase orders',
  group: 'transaction',
  menuLabel: 'Purchase orders',
  moduleLabel: 'Purchasing',
} as const satisfies PermissionDefinition;

export const expectedReceiptSave = {
  module: 'purchasing',
  menu: 'expected-receipt',
  action: 'save',
  label: 'Create expected receipts',
  group: 'transaction',
  menuLabel: 'Expected receipts',
  moduleLabel: 'Purchasing',
} as const satisfies PermissionDefinition;

export const expectedReceiptEdit = {
  module: 'purchasing',
  menu: 'expected-receipt',
  action: 'edit',
  label: 'Submit expected receipts',
  group: 'transaction',
  menuLabel: 'Expected receipts',
  moduleLabel: 'Purchasing',
} as const satisfies PermissionDefinition;

/** Registered from this module's index.ts. */
export const permissions = [
  purchaseOrderSave,
  purchaseOrderApprove,
  expectedReceiptSave,
  expectedReceiptEdit,
];
