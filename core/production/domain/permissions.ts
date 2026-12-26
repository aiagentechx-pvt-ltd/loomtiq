import type { PermissionDefinition } from '@loomtiq/auth';

const MODULE_LABEL = 'Production';

export const recipeView = {
  module: 'production',
  menu: 'recipe',
  action: 'view',
  label: 'View recipes',
  group: 'setup',
  menuLabel: 'Recipes',
  moduleLabel: MODULE_LABEL,
} as const satisfies PermissionDefinition;

export const recipeSave = {
  module: 'production',
  menu: 'recipe',
  action: 'save',
  label: 'Write recipe versions',
  group: 'setup',
  menuLabel: 'Recipes',
  moduleLabel: MODULE_LABEL,
} as const satisfies PermissionDefinition;

export const recipeApprove = {
  module: 'production',
  menu: 'recipe',
  action: 'approve',
  label: 'Publish and retire recipe versions',
  group: 'setup',
  menuLabel: 'Recipes',
  moduleLabel: MODULE_LABEL,
} as const satisfies PermissionDefinition;

export const orderView = {
  module: 'production',
  menu: 'order',
  action: 'view',
  label: 'View production orders',
  group: 'transaction',
  menuLabel: 'Production orders',
  moduleLabel: MODULE_LABEL,
} as const satisfies PermissionDefinition;

export const orderSave = {
  module: 'production',
  menu: 'order',
  action: 'save',
  label: 'Draft production orders',
  group: 'transaction',
  menuLabel: 'Production orders',
  moduleLabel: MODULE_LABEL,
} as const satisfies PermissionDefinition;

export const orderEdit = {
  module: 'production',
  menu: 'order',
  action: 'edit',
  label: 'Complete production orders and correct their postings',
  group: 'transaction',
  menuLabel: 'Production orders',
  moduleLabel: MODULE_LABEL,
} as const satisfies PermissionDefinition;

export const orderApprove = {
  module: 'production',
  menu: 'order',
  action: 'approve',
  label: 'Release and close production orders',
  group: 'transaction',
  menuLabel: 'Production orders',
  moduleLabel: MODULE_LABEL,
} as const satisfies PermissionDefinition;

export const orderCancel = {
  module: 'production',
  menu: 'order',
  action: 'cancel',
  label: 'Cancel production orders',
  group: 'transaction',
  menuLabel: 'Production orders',
  moduleLabel: MODULE_LABEL,
} as const satisfies PermissionDefinition;

export const dispensingSave = {
  module: 'production',
  menu: 'dispensing',
  action: 'save',
  label: 'Dispense materials to an order',
  group: 'transaction',
  menuLabel: 'Dispensing',
  moduleLabel: MODULE_LABEL,
} as const satisfies PermissionDefinition;

export const dispensingApprove = {
  module: 'production',
  menu: 'dispensing',
  action: 'approve',
  label: 'Accept a deviation from the tolerance',
  group: 'transaction',
  menuLabel: 'Dispensing',
  moduleLabel: MODULE_LABEL,
} as const satisfies PermissionDefinition;

export const outputSave = {
  module: 'production',
  menu: 'output',
  action: 'save',
  label: 'Report output of an order',
  group: 'transaction',
  menuLabel: 'Production output',
  moduleLabel: MODULE_LABEL,
} as const satisfies PermissionDefinition;

/** Registered from this module's index.ts. */
export const permissions = [
  recipeView,
  recipeSave,
  recipeApprove,
  orderView,
  orderSave,
  orderEdit,
  orderApprove,
  orderCancel,
  dispensingSave,
  dispensingApprove,
  outputSave,
];
