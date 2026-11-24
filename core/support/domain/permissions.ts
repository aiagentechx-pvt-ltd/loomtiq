import type { PermissionDefinition } from '@loomtiq/auth';

/** Raise a ticket and read your own. */
export const ticketsView = {
  module: 'support',
  menu: 'tickets',
  action: 'view',
  label: 'View my support tickets',
  group: 'transaction',
  menuLabel: 'Support tickets',
  moduleLabel: 'Support',
} as const satisfies PermissionDefinition;

export const ticketsSave = {
  module: 'support',
  menu: 'tickets',
  action: 'save',
  label: 'Raise support tickets',
  group: 'transaction',
  menuLabel: 'Support tickets',
  moduleLabel: 'Support',
} as const satisfies PermissionDefinition;

/** With `ticketsView`, lists every ticket of the tenant, not only your own. */
export const deskView = {
  module: 'support',
  menu: 'desk',
  action: 'view',
  label: 'View all support tickets',
  group: 'transaction',
  menuLabel: 'Support desk',
  moduleLabel: 'Support',
} as const satisfies PermissionDefinition;

export const deskEdit = {
  module: 'support',
  menu: 'desk',
  action: 'edit',
  label: 'Change the status of support tickets',
  group: 'transaction',
  menuLabel: 'Support desk',
  moduleLabel: 'Support',
} as const satisfies PermissionDefinition;

export const permissions = [ticketsView, ticketsSave, deskView, deskEdit];
