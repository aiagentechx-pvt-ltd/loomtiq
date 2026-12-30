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

export const requestAssign = {
  module: 'quality',
  menu: 'request',
  action: 'edit',
  label: 'Give inspection requests to a person',
  group: 'transaction',
  menuLabel: 'Inspection requests',
  moduleLabel: 'Quality',
} as const satisfies PermissionDefinition;

export const dispositionSave = {
  module: 'quality',
  menu: 'disposition',
  action: 'save',
  label: 'Release or reject inspected lots',
  group: 'transaction',
  menuLabel: 'Dispositions',
  moduleLabel: 'Quality',
} as const satisfies PermissionDefinition;

export const inspectionMoveSave = {
  module: 'quality',
  menu: 'inspection-move',
  action: 'save',
  label: 'Move material to an inspection place',
  group: 'transaction',
  menuLabel: 'Inspection moves',
  moduleLabel: 'Quality',
} as const satisfies PermissionDefinition;

export const inspectionView = {
  module: 'quality',
  menu: 'inspection',
  action: 'view',
  label: 'View inspections',
  group: 'transaction',
  menuLabel: 'Inspections',
  moduleLabel: 'Quality',
} as const satisfies PermissionDefinition;

export const inspectionSave = {
  module: 'quality',
  menu: 'inspection',
  action: 'save',
  label: 'Start and record inspections',
  group: 'transaction',
  menuLabel: 'Inspections',
  moduleLabel: 'Quality',
} as const satisfies PermissionDefinition;

/** Checked inside the decision that asks for more units of a failed lot; it guards no route. */
export const inspectionApprove = {
  module: 'quality',
  menu: 'inspection',
  action: 'approve',
  label: 'Approve further inspection of a failed lot',
  group: 'transaction',
  menuLabel: 'Inspections',
  moduleLabel: 'Quality',
} as const satisfies PermissionDefinition;

/** The routes are the host's: the limits are a tenant setting, which quality only reads at Start. */
export const standardLimitView = {
  module: 'quality',
  menu: 'standard-limit',
  action: 'view',
  label: 'View the limits of inspection standards',
  group: 'setup',
  menuLabel: 'Standard limits',
  moduleLabel: 'Quality',
} as const satisfies PermissionDefinition;

export const standardLimitEdit = {
  module: 'quality',
  menu: 'standard-limit',
  action: 'edit',
  label: 'Set the limits of inspection standards',
  group: 'setup',
  menuLabel: 'Standard limits',
  moduleLabel: 'Quality',
} as const satisfies PermissionDefinition;

/** The routes are the host's: the numbers are a tenant setting, which quality only reads at Start. */
export const samplingPlanView = {
  module: 'quality',
  menu: 'sampling-plan',
  action: 'view',
  label: 'View the sampling plans of inspection standards',
  group: 'setup',
  menuLabel: 'Sampling plans',
  moduleLabel: 'Quality',
} as const satisfies PermissionDefinition;

export const samplingPlanEdit = {
  module: 'quality',
  menu: 'sampling-plan',
  action: 'edit',
  label: 'Set the numbers of sampling plans',
  group: 'setup',
  menuLabel: 'Sampling plans',
  moduleLabel: 'Quality',
} as const satisfies PermissionDefinition;

/** System key: held by the worker that keeps the supplier figures up to date. No role can carry it. */
export const supplierPeriodSave = {
  module: 'quality',
  menu: 'supplier-period',
  action: 'save',
  label: 'Project the supplier quality figures',
  group: 'transaction',
  menuLabel: 'Supplier quality figures',
  moduleLabel: 'Quality',
  internal: true,
} as const satisfies PermissionDefinition;

/** Registered from this module's index.ts. */
export const permissions = [
  requestView,
  requestSave,
  requestAssign,
  dispositionSave,
  inspectionMoveSave,
  inspectionView,
  inspectionSave,
  inspectionApprove,
  standardLimitView,
  standardLimitEdit,
  samplingPlanView,
  samplingPlanEdit,
  supplierPeriodSave,
];
