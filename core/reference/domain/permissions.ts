import type { PermissionDefinition } from '@loomtiq/auth';

export const globalMasterView = {
  module: 'master-data',
  menu: 'global-master',
  action: 'view',
  label: 'View global master lists',
  group: 'master',
  menuLabel: 'Global master lists',
  moduleLabel: 'Master data',
} as const satisfies PermissionDefinition;

export const globalMasterSave = {
  module: 'master-data',
  menu: 'global-master',
  action: 'save',
  label: 'Add global master values',
  group: 'master',
  menuLabel: 'Global master lists',
  moduleLabel: 'Master data',
} as const satisfies PermissionDefinition;

export const globalMasterEdit = {
  module: 'master-data',
  menu: 'global-master',
  action: 'edit',
  label: 'Edit global master values',
  group: 'master',
  menuLabel: 'Global master lists',
  moduleLabel: 'Master data',
} as const satisfies PermissionDefinition;

export const placeView = {
  module: 'master-data',
  menu: 'place',
  action: 'view',
  label: 'View places',
  group: 'master',
  menuLabel: 'Places',
  moduleLabel: 'Master data',
} as const satisfies PermissionDefinition;

export const placeSave = {
  module: 'master-data',
  menu: 'place',
  action: 'save',
  label: 'Create places',
  group: 'master',
  menuLabel: 'Places',
  moduleLabel: 'Master data',
} as const satisfies PermissionDefinition;

export const placeEdit = {
  module: 'master-data',
  menu: 'place',
  action: 'edit',
  label: 'Edit places',
  group: 'master',
  menuLabel: 'Places',
  moduleLabel: 'Master data',
} as const satisfies PermissionDefinition;

export const unitOfMeasureView = {
  module: 'master-data',
  menu: 'unit-of-measure',
  action: 'view',
  label: 'View units of measure',
  group: 'master',
  menuLabel: 'Units of measure',
  moduleLabel: 'Master data',
} as const satisfies PermissionDefinition;

export const unitOfMeasureSave = {
  module: 'master-data',
  menu: 'unit-of-measure',
  action: 'save',
  label: 'Create units of measure',
  group: 'master',
  menuLabel: 'Units of measure',
  moduleLabel: 'Master data',
} as const satisfies PermissionDefinition;

export const unitOfMeasureEdit = {
  module: 'master-data',
  menu: 'unit-of-measure',
  action: 'edit',
  label: 'Edit units of measure',
  group: 'master',
  menuLabel: 'Units of measure',
  moduleLabel: 'Master data',
} as const satisfies PermissionDefinition;

/**
 * Same keys as master-data's catalogue, which the api host registers. This module's commands use
 * these objects (see the org module for the same arrangement).
 */
export const permissions = [
  globalMasterView,
  globalMasterSave,
  globalMasterEdit,
  placeView,
  placeSave,
  placeEdit,
  unitOfMeasureView,
  unitOfMeasureSave,
  unitOfMeasureEdit,
];
