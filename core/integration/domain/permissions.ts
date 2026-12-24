import type { PermissionDefinition } from '@loomtiq/auth';

const MODULE_LABEL = 'Connectors';

export const connectionView = {
  module: 'integration',
  menu: 'connection',
  action: 'view',
  label: 'See connections',
  group: 'setup',
  menuLabel: 'Connections',
  moduleLabel: MODULE_LABEL,
} as const satisfies PermissionDefinition;

export const connectionSave = {
  module: 'integration',
  menu: 'connection',
  action: 'save',
  label: 'Set up and switch connections',
  group: 'setup',
  menuLabel: 'Connections',
  moduleLabel: MODULE_LABEL,
} as const satisfies PermissionDefinition;

export const mappingView = {
  module: 'integration',
  menu: 'mapping',
  action: 'view',
  label: 'See unit mappings',
  group: 'setup',
  menuLabel: 'Unit mappings',
  moduleLabel: MODULE_LABEL,
} as const satisfies PermissionDefinition;

export const mappingSave = {
  module: 'integration',
  menu: 'mapping',
  action: 'save',
  label: 'Save unit mappings',
  group: 'setup',
  menuLabel: 'Unit mappings',
  moduleLabel: MODULE_LABEL,
} as const satisfies PermissionDefinition;

export const deliveryView = {
  module: 'integration',
  menu: 'delivery',
  action: 'view',
  label: 'See deliveries and runs',
  group: 'transaction',
  menuLabel: 'Deliveries',
  moduleLabel: MODULE_LABEL,
} as const satisfies PermissionDefinition;

export const deliverySave = {
  module: 'integration',
  menu: 'delivery',
  action: 'save',
  label: 'Retry, ignore or mark a delivery posted',
  group: 'transaction',
  menuLabel: 'Deliveries',
  moduleLabel: MODULE_LABEL,
} as const satisfies PermissionDefinition;

export const reconciliationView = {
  module: 'integration',
  menu: 'reconciliation',
  action: 'view',
  label: 'See stock checks',
  group: 'transaction',
  menuLabel: 'Reconciliation',
  moduleLabel: MODULE_LABEL,
} as const satisfies PermissionDefinition;

export const reconciliationSave = {
  module: 'integration',
  menu: 'reconciliation',
  action: 'save',
  label: 'Upload a stock file and run a stock check',
  group: 'transaction',
  menuLabel: 'Reconciliation',
  moduleLabel: MODULE_LABEL,
} as const satisfies PermissionDefinition;

/** System key: held by the worker that takes in events and sends deliveries. No role can carry it. */
export const deliverySendSave = {
  module: 'integration',
  menu: 'delivery-send',
  action: 'save',
  label: 'Queue and send deliveries',
  group: 'transaction',
  menuLabel: 'Sending',
  moduleLabel: MODULE_LABEL,
  internal: true,
} as const satisfies PermissionDefinition;

/** System key: held by the worker that runs the daily stock check. No role can carry it. */
export const stockCheckSave = {
  module: 'integration',
  menu: 'stock-check',
  action: 'save',
  label: 'Run the daily stock check',
  group: 'transaction',
  menuLabel: 'Daily stock check',
  moduleLabel: MODULE_LABEL,
  internal: true,
} as const satisfies PermissionDefinition;

/** Registered from this module's index.ts. */
export const permissions = [
  connectionView,
  connectionSave,
  mappingView,
  mappingSave,
  deliveryView,
  deliverySave,
  reconciliationView,
  reconciliationSave,
  deliverySendSave,
  stockCheckSave,
];
