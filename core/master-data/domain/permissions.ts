import type { PermissionDefinition } from '@loomtiq/auth';

export const organisationView = {
  module: 'master-data',
  menu: 'organisation',
  action: 'view',
  label: 'View organisation',
  group: 'master',
  menuLabel: 'Organisation',
  moduleLabel: 'Master data',
} as const satisfies PermissionDefinition;

export const organisationSave = {
  module: 'master-data',
  menu: 'organisation',
  action: 'save',
  label: 'Create organisation',
  group: 'master',
  menuLabel: 'Organisation',
  moduleLabel: 'Master data',
} as const satisfies PermissionDefinition;

export const organisationEdit = {
  module: 'master-data',
  menu: 'organisation',
  action: 'edit',
  label: 'Edit organisation',
  group: 'master',
  menuLabel: 'Organisation',
  moduleLabel: 'Master data',
} as const satisfies PermissionDefinition;

export const companyView = {
  module: 'master-data',
  menu: 'company',
  action: 'view',
  label: 'View companies',
  group: 'master',
  menuLabel: 'Companies',
  moduleLabel: 'Master data',
} as const satisfies PermissionDefinition;

export const companySave = {
  module: 'master-data',
  menu: 'company',
  action: 'save',
  label: 'Create companies',
  group: 'master',
  menuLabel: 'Companies',
  moduleLabel: 'Master data',
} as const satisfies PermissionDefinition;

/** Company details and the active or inactive status. */
export const companyEdit = {
  module: 'master-data',
  menu: 'company',
  action: 'edit',
  label: 'Edit companies',
  group: 'master',
  menuLabel: 'Companies',
  moduleLabel: 'Master data',
} as const satisfies PermissionDefinition;

export const branchView = {
  module: 'master-data',
  menu: 'branch',
  action: 'view',
  label: 'View branches',
  group: 'master',
  menuLabel: 'Branches',
  moduleLabel: 'Master data',
} as const satisfies PermissionDefinition;

export const branchSave = {
  module: 'master-data',
  menu: 'branch',
  action: 'save',
  label: 'Create branches',
  group: 'master',
  menuLabel: 'Branches',
  moduleLabel: 'Master data',
} as const satisfies PermissionDefinition;

/** Branch details, the active or inactive status, and a move to another company. */
export const branchEdit = {
  module: 'master-data',
  menu: 'branch',
  action: 'edit',
  label: 'Edit branches',
  group: 'master',
  menuLabel: 'Branches',
  moduleLabel: 'Master data',
} as const satisfies PermissionDefinition;

export const orgUnitView = {
  module: 'master-data',
  menu: 'org-unit',
  action: 'view',
  label: 'View the organisation hierarchy',
  group: 'master',
  menuLabel: 'Organisation hierarchy',
  moduleLabel: 'Master data',
} as const satisfies PermissionDefinition;

export const orgUnitSave = {
  module: 'master-data',
  menu: 'org-unit',
  action: 'save',
  label: 'Create organisation units',
  group: 'master',
  menuLabel: 'Organisation hierarchy',
  moduleLabel: 'Master data',
} as const satisfies PermissionDefinition;

export const orgUnitEdit = {
  module: 'master-data',
  menu: 'org-unit',
  action: 'edit',
  label: 'Move and deactivate organisation units',
  group: 'master',
  menuLabel: 'Organisation hierarchy',
  moduleLabel: 'Master data',
} as const satisfies PermissionDefinition;

export const costCentreView = {
  module: 'master-data',
  menu: 'cost-centre',
  action: 'view',
  label: 'View cost centres',
  group: 'master',
  menuLabel: 'Cost centres',
  moduleLabel: 'Master data',
} as const satisfies PermissionDefinition;

export const costCentreSave = {
  module: 'master-data',
  menu: 'cost-centre',
  action: 'save',
  label: 'Create cost centres',
  group: 'master',
  menuLabel: 'Cost centres',
  moduleLabel: 'Master data',
} as const satisfies PermissionDefinition;

export const costCentreEdit = {
  module: 'master-data',
  menu: 'cost-centre',
  action: 'edit',
  label: 'Edit cost centres',
  group: 'master',
  menuLabel: 'Cost centres',
  moduleLabel: 'Master data',
} as const satisfies PermissionDefinition;

export const itemView = {
  module: 'master-data',
  menu: 'item',
  action: 'view',
  label: 'View items',
  group: 'master',
  menuLabel: 'Items',
  moduleLabel: 'Master data',
} as const satisfies PermissionDefinition;

export const itemSave = {
  module: 'master-data',
  menu: 'item',
  action: 'save',
  label: 'Create items',
  group: 'master',
  menuLabel: 'Items',
  moduleLabel: 'Master data',
} as const satisfies PermissionDefinition;

export const itemEdit = {
  module: 'master-data',
  menu: 'item',
  action: 'edit',
  label: 'Rename and deactivate items',
  group: 'master',
  menuLabel: 'Items',
  moduleLabel: 'Master data',
} as const satisfies PermissionDefinition;

export const partySave = {
  module: 'master-data',
  menu: 'party',
  action: 'save',
  label: 'Create parties',
  group: 'master',
  menuLabel: 'Parties',
  moduleLabel: 'Master data',
} as const satisfies PermissionDefinition;

/** Registered from this module's index.ts. The organisation, company, branch and item screens use these keys. */
export const permissions = [
  organisationView,
  organisationSave,
  organisationEdit,
  companyView,
  companySave,
  companyEdit,
  branchView,
  branchSave,
  branchEdit,
  orgUnitView,
  orgUnitSave,
  orgUnitEdit,
  costCentreView,
  costCentreSave,
  costCentreEdit,
  itemView,
  itemSave,
  itemEdit,
  partySave,
];
