import type { PermissionDefinition } from '@loomtiq/auth';

export const employeeView = {
  module: 'workforce',
  menu: 'employee',
  action: 'view',
  label: 'View employees',
  group: 'master',
  menuLabel: 'Employees',
  moduleLabel: 'Workforce',
} as const satisfies PermissionDefinition;

export const employeeSave = {
  module: 'workforce',
  menu: 'employee',
  action: 'save',
  label: 'Create employees',
  group: 'master',
  menuLabel: 'Employees',
  moduleLabel: 'Workforce',
} as const satisfies PermissionDefinition;

export const employeeEdit = {
  module: 'workforce',
  menu: 'employee',
  action: 'edit',
  label: 'Edit employees',
  group: 'master',
  menuLabel: 'Employees',
  moduleLabel: 'Workforce',
} as const satisfies PermissionDefinition;

export const employeeExport = {
  module: 'workforce',
  menu: 'employee',
  action: 'export',
  label: 'Export employees',
  group: 'master',
  menuLabel: 'Employees',
  moduleLabel: 'Workforce',
} as const satisfies PermissionDefinition;

/** Activate and deactivate. Separate from `employee.edit` because it ends or restores ERP access. */
export const employeeStatusEdit = {
  module: 'workforce',
  menu: 'employee-status',
  action: 'edit',
  label: 'Make employees active or inactive',
  group: 'master',
  menuLabel: 'Employee status',
  moduleLabel: 'Workforce',
} as const satisfies PermissionDefinition;

export const separationView = {
  module: 'workforce',
  menu: 'separation',
  action: 'view',
  label: 'View separations',
  group: 'transaction',
  menuLabel: 'Separations',
  moduleLabel: 'Workforce',
} as const satisfies PermissionDefinition;

export const separationSave = {
  module: 'workforce',
  menu: 'separation',
  action: 'save',
  label: 'Record separations',
  group: 'transaction',
  menuLabel: 'Separations',
  moduleLabel: 'Workforce',
} as const satisfies PermissionDefinition;

/** Approve a separation and record full-and-final settlement. */
export const separationApprove = {
  module: 'workforce',
  menu: 'separation',
  action: 'approve',
  label: 'Approve separations and settlements',
  group: 'transaction',
  menuLabel: 'Separations',
  moduleLabel: 'Workforce',
} as const satisfies PermissionDefinition;

/** System key: held by the integration that applies events from another Workforce source. */
export const employeeSyncSave = {
  module: 'workforce',
  menu: 'employee-sync',
  action: 'save',
  label: 'Apply employment events from another Workforce system',
  group: 'setup',
  menuLabel: 'Employee sync',
  moduleLabel: 'Workforce',
  internal: true,
} as const satisfies PermissionDefinition;

/** System key: held by the access module's caller when it marks an ERP access request fulfilled. */
export const accessRequestApprove = {
  module: 'workforce',
  menu: 'access-request',
  action: 'approve',
  label: 'Fulfil ERP access requests',
  group: 'setup',
  menuLabel: 'ERP access requests',
  moduleLabel: 'Workforce',
  internal: true,
} as const satisfies PermissionDefinition;

/** System key: held by the consumer that processes status-change events. No role can carry it. */
export const employmentEventEdit = {
  module: 'workforce',
  menu: 'employment-event',
  action: 'edit',
  label: 'Mark employment events processed',
  group: 'setup',
  menuLabel: 'Employment events',
  moduleLabel: 'Workforce',
  internal: true,
} as const satisfies PermissionDefinition;

export const permissions = [
  employeeView,
  employeeSave,
  employeeEdit,
  employeeExport,
  employeeStatusEdit,
  separationView,
  separationSave,
  separationApprove,
  employeeSyncSave,
  accessRequestApprove,
  employmentEventEdit,
];
