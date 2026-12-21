import type { PermissionDefinition } from '@loomtiq/auth';

export const printerView = {
  module: 'labelling',
  menu: 'printer',
  action: 'view',
  label: 'View printers',
  group: 'setup',
  menuLabel: 'Printers',
  moduleLabel: 'Labelling',
} as const satisfies PermissionDefinition;

export const printerSave = {
  module: 'labelling',
  menu: 'printer',
  action: 'save',
  label: 'Register and change printers',
  group: 'setup',
  menuLabel: 'Printers',
  moduleLabel: 'Labelling',
} as const satisfies PermissionDefinition;

/** Registered from this module's index.ts. */
export const permissions = [printerView, printerSave];
