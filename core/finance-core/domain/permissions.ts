import type { PermissionDefinition } from '@loomtiq/auth';

function definition(
  menu: string,
  menuLabel: string,
  action: 'view' | 'save' | 'edit',
  label: string,
): PermissionDefinition {
  return {
    module: 'finance-core',
    menu,
    action,
    label,
    group: 'master',
    menuLabel,
    moduleLabel: 'Finance core',
  };
}

export const accountGroupView = definition(
  'account-group',
  'Account groups',
  'view',
  'View account groups',
);
export const accountGroupSave = definition(
  'account-group',
  'Account groups',
  'save',
  'Create account groups',
);
export const accountGroupEdit = definition(
  'account-group',
  'Account groups',
  'edit',
  'Edit account groups',
);

export const ledgerView = definition('ledger', 'Ledgers', 'view', 'View ledgers');
export const ledgerSave = definition('ledger', 'Ledgers', 'save', 'Create ledgers');
export const ledgerEdit = definition('ledger', 'Ledgers', 'edit', 'Edit ledgers');

export const partyView = definition('party', 'Parties', 'view', 'View parties');
export const partySave = definition('party', 'Parties', 'save', 'Create parties');
export const partyEdit = definition('party', 'Parties', 'edit', 'Edit parties');

export const permissions: readonly PermissionDefinition[] = [
  accountGroupView,
  accountGroupSave,
  accountGroupEdit,
  ledgerView,
  ledgerSave,
  ledgerEdit,
  partyView,
  partySave,
  partyEdit,
];
