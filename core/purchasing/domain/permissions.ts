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

export const expectedReceiptCancel = {
  module: 'purchasing',
  menu: 'expected-receipt',
  action: 'cancel',
  label: 'Void expected receipts',
  group: 'transaction',
  menuLabel: 'Expected receipts',
  moduleLabel: 'Purchasing',
} as const satisfies PermissionDefinition;

export const goodsReceiptSave = {
  module: 'purchasing',
  menu: 'goods-receipt',
  action: 'save',
  label: 'Save and confirm goods receipts',
  group: 'transaction',
  menuLabel: 'Goods receipts',
  moduleLabel: 'Purchasing',
} as const satisfies PermissionDefinition;

export const goodsReceiptApprove = {
  module: 'purchasing',
  menu: 'goods-receipt',
  action: 'approve',
  label: 'Approve receipts beyond tolerance',
  group: 'transaction',
  menuLabel: 'Goods receipts',
  moduleLabel: 'Purchasing',
} as const satisfies PermissionDefinition;

export const goodsReceiptCancel = {
  module: 'purchasing',
  menu: 'goods-receipt',
  action: 'cancel',
  label: 'Discard goods receipts',
  group: 'transaction',
  menuLabel: 'Goods receipts',
  moduleLabel: 'Purchasing',
} as const satisfies PermissionDefinition;

export const purchaseOrderView = {
  module: 'purchasing',
  menu: 'purchase-order',
  action: 'view',
  label: 'View purchase orders',
  group: 'transaction',
  menuLabel: 'Purchase orders',
  moduleLabel: 'Purchasing',
} as const satisfies PermissionDefinition;

export const expectedReceiptView = {
  module: 'purchasing',
  menu: 'expected-receipt',
  action: 'view',
  label: 'View expected receipts and the inbound board',
  group: 'transaction',
  menuLabel: 'Expected receipts',
  moduleLabel: 'Purchasing',
} as const satisfies PermissionDefinition;

export const goodsReceiptView = {
  module: 'purchasing',
  menu: 'goods-receipt',
  action: 'view',
  label: 'View goods receipts',
  group: 'transaction',
  menuLabel: 'Goods receipts',
  moduleLabel: 'Purchasing',
} as const satisfies PermissionDefinition;

export const supplierTermsSave = {
  module: 'purchasing',
  menu: 'supplier-terms',
  action: 'save',
  label: 'Set supplier waiting terms',
  group: 'transaction',
  menuLabel: 'Supplier terms',
  moduleLabel: 'Purchasing',
} as const satisfies PermissionDefinition;

export const gatePassSave = {
  module: 'purchasing',
  menu: 'gate-pass',
  action: 'save',
  label: 'Issue gate passes',
  group: 'transaction',
  menuLabel: 'Gate passes',
  moduleLabel: 'Purchasing',
} as const satisfies PermissionDefinition;

export const supplierPortalView = {
  module: 'purchasing',
  menu: 'supplier-portal',
  action: 'view',
  label: 'View the supplier portal',
  group: 'transaction',
  menuLabel: 'Supplier portal',
  moduleLabel: 'Purchasing',
} as const satisfies PermissionDefinition;

export const supplierPortalSave = {
  module: 'purchasing',
  menu: 'supplier-portal',
  action: 'save',
  label: 'Submit packing lists and gate passes in the supplier portal',
  group: 'transaction',
  menuLabel: 'Supplier portal',
  moduleLabel: 'Purchasing',
} as const satisfies PermissionDefinition;

/** Registered from this module's index.ts. */
export const permissions = [
  purchaseOrderSave,
  purchaseOrderApprove,
  expectedReceiptSave,
  expectedReceiptEdit,
  expectedReceiptCancel,
  goodsReceiptSave,
  goodsReceiptApprove,
  goodsReceiptCancel,
  purchaseOrderView,
  expectedReceiptView,
  goodsReceiptView,
  supplierTermsSave,
  gatePassSave,
  supplierPortalView,
  supplierPortalSave,
];
