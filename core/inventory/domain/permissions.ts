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

export const putAwaySave = {
  module: 'inventory',
  menu: 'put-away',
  action: 'save',
  label: 'Put stock away',
  group: 'transaction',
  menuLabel: 'Put-away',
  moduleLabel: 'Inventory',
} as const satisfies PermissionDefinition;

export const transferSave = {
  module: 'inventory',
  menu: 'transfer',
  action: 'save',
  label: 'Transfer stock',
  group: 'transaction',
  menuLabel: 'Transfers',
  moduleLabel: 'Inventory',
} as const satisfies PermissionDefinition;

export const adjustmentSave = {
  module: 'inventory',
  menu: 'adjustment',
  action: 'save',
  label: 'Adjust stock',
  group: 'transaction',
  menuLabel: 'Adjustments',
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

export const issueProductionSave = {
  module: 'inventory',
  menu: 'issue-production',
  action: 'save',
  label: 'Issue stock to production',
  group: 'transaction',
  menuLabel: 'Issue to production',
  moduleLabel: 'Inventory',
} as const satisfies PermissionDefinition;

export const returnProductionSave = {
  module: 'inventory',
  menu: 'return-production',
  action: 'save',
  label: 'Return stock from production',
  group: 'transaction',
  menuLabel: 'Return from production',
  moduleLabel: 'Inventory',
} as const satisfies PermissionDefinition;

export const issueGeneralSave = {
  module: 'inventory',
  menu: 'issue-general',
  action: 'save',
  label: 'Issue stock generally',
  group: 'transaction',
  menuLabel: 'General issue',
  moduleLabel: 'Inventory',
} as const satisfies PermissionDefinition;

export const shipSave = {
  module: 'inventory',
  menu: 'ship',
  action: 'save',
  label: 'Ship stock',
  group: 'transaction',
  menuLabel: 'Shipments',
  moduleLabel: 'Inventory',
} as const satisfies PermissionDefinition;

export const scrapSave = {
  module: 'inventory',
  menu: 'scrap',
  action: 'save',
  label: 'Scrap stock',
  group: 'transaction',
  menuLabel: 'Scrap',
  moduleLabel: 'Inventory',
} as const satisfies PermissionDefinition;

export const openingBalanceSave = {
  module: 'inventory',
  menu: 'opening-balance',
  action: 'save',
  label: 'Post an opening balance',
  group: 'transaction',
  menuLabel: 'Opening balance',
  moduleLabel: 'Inventory',
} as const satisfies PermissionDefinition;

export const productionSave = {
  module: 'inventory',
  menu: 'production',
  action: 'save',
  label: 'Report production',
  group: 'transaction',
  menuLabel: 'Production',
  moduleLabel: 'Inventory',
} as const satisfies PermissionDefinition;

export const reversalSave = {
  module: 'inventory',
  menu: 'reversal',
  action: 'save',
  label: 'Reverse a movement',
  group: 'transaction',
  menuLabel: 'Reversals',
  moduleLabel: 'Inventory',
} as const satisfies PermissionDefinition;

export const packSave = {
  module: 'inventory',
  menu: 'pack',
  action: 'save',
  label: 'Pack stock into a handling unit',
  group: 'transaction',
  menuLabel: 'Pack',
  moduleLabel: 'Inventory',
} as const satisfies PermissionDefinition;

export const unpackSave = {
  module: 'inventory',
  menu: 'unpack',
  action: 'save',
  label: 'Unpack stock from a handling unit',
  group: 'transaction',
  menuLabel: 'Unpack',
  moduleLabel: 'Inventory',
} as const satisfies PermissionDefinition;

export const handlingUnitSave = {
  module: 'inventory',
  menu: 'handling-unit',
  action: 'save',
  label: 'Put handling units in one another',
  group: 'transaction',
  menuLabel: 'Handling units',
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
  label: 'Set the tracking policy of an item',
  group: 'transaction',
  menuLabel: 'Tracking policy',
  moduleLabel: 'Inventory',
} as const satisfies PermissionDefinition;

export const attributeSave = {
  module: 'inventory',
  menu: 'attribute',
  action: 'save',
  label: 'Record measured attribute values',
  group: 'transaction',
  menuLabel: 'Attributes',
  moduleLabel: 'Inventory',
} as const satisfies PermissionDefinition;

export const materialRequestSave = {
  module: 'inventory',
  menu: 'material-request',
  action: 'save',
  label: 'Raise a material request',
  group: 'transaction',
  menuLabel: 'Material requests',
  moduleLabel: 'Inventory',
} as const satisfies PermissionDefinition;

export const materialRequestCancel = {
  module: 'inventory',
  menu: 'material-request',
  action: 'cancel',
  label: 'Cancel a material request',
  group: 'transaction',
  menuLabel: 'Material requests',
  moduleLabel: 'Inventory',
} as const satisfies PermissionDefinition;

export const allocationSave = {
  module: 'inventory',
  menu: 'allocation',
  action: 'save',
  label: 'Allocate stock to material requests',
  group: 'transaction',
  menuLabel: 'Allocation',
  moduleLabel: 'Inventory',
} as const satisfies PermissionDefinition;

export const allocationCancel = {
  module: 'inventory',
  menu: 'allocation',
  action: 'cancel',
  label: 'Release held stock',
  group: 'transaction',
  menuLabel: 'Allocation',
  moduleLabel: 'Inventory',
} as const satisfies PermissionDefinition;

export const materialRequestView = {
  module: 'inventory',
  menu: 'material-request',
  action: 'view',
  label: 'View material requests',
  group: 'transaction',
  menuLabel: 'Material requests',
  moduleLabel: 'Inventory',
} as const satisfies PermissionDefinition;

export const stockCountSave = {
  module: 'inventory',
  menu: 'stock-count',
  action: 'save',
  label: 'Open a stock count',
  group: 'transaction',
  menuLabel: 'Stock counts',
  moduleLabel: 'Inventory',
} as const satisfies PermissionDefinition;

export const stockCountEdit = {
  module: 'inventory',
  menu: 'stock-count',
  action: 'edit',
  label: 'Record a stock count',
  group: 'transaction',
  menuLabel: 'Stock counts',
  moduleLabel: 'Inventory',
} as const satisfies PermissionDefinition;

export const stockCountApprove = {
  module: 'inventory',
  menu: 'stock-count',
  action: 'approve',
  label: 'Post a stock count',
  group: 'transaction',
  menuLabel: 'Stock counts',
  moduleLabel: 'Inventory',
} as const satisfies PermissionDefinition;

export const stockCountCancel = {
  module: 'inventory',
  menu: 'stock-count',
  action: 'cancel',
  label: 'Cancel a stock count',
  group: 'transaction',
  menuLabel: 'Stock counts',
  moduleLabel: 'Inventory',
} as const satisfies PermissionDefinition;

export const stockCountView = {
  module: 'inventory',
  menu: 'stock-count',
  action: 'view',
  label: 'View stock counts',
  group: 'transaction',
  menuLabel: 'Stock counts',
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

export const placeRuleSave = {
  module: 'inventory',
  menu: 'place-rule',
  action: 'save',
  label: 'Set the zone and capacity of a place',
  group: 'transaction',
  menuLabel: 'Place rules',
  moduleLabel: 'Inventory',
} as const satisfies PermissionDefinition;

export const placeRuleView = {
  module: 'inventory',
  menu: 'place-rule',
  action: 'view',
  label: 'View the zone and capacity of places',
  group: 'transaction',
  menuLabel: 'Place rules',
  moduleLabel: 'Inventory',
} as const satisfies PermissionDefinition;

/** System key: held by the worker that deletes old outbox events. No role can carry it. */
export const outboxEventSave = {
  module: 'inventory',
  menu: 'outbox-event',
  action: 'save',
  label: 'Delete old outbox events',
  group: 'transaction',
  menuLabel: 'Outbox events',
  moduleLabel: 'Inventory',
  internal: true,
} as const satisfies PermissionDefinition;

/** Registered from this module's index.ts. */
export const permissions = [
  receiptSave,
  putAwaySave,
  transferSave,
  adjustmentSave,
  statusChangeSave,
  issueProductionSave,
  returnProductionSave,
  issueGeneralSave,
  shipSave,
  scrapSave,
  openingBalanceSave,
  productionSave,
  reversalSave,
  packSave,
  unpackSave,
  handlingUnitSave,
  locationSave,
  trackingPolicySave,
  attributeSave,
  materialRequestSave,
  materialRequestCancel,
  allocationSave,
  allocationCancel,
  materialRequestView,
  stockCountSave,
  stockCountEdit,
  stockCountApprove,
  stockCountCancel,
  stockCountView,
  stockView,
  ledgerView,
  placeRuleSave,
  placeRuleView,
  outboxEventSave,
];
