import { useState } from 'react';
import type { Meta, StoryObj } from '@storybook/react-vite';
import { userEvent, within } from 'storybook/test';
import type { ActionGrant } from '@loomtiq/ui/form';
import type { PermissionChoice } from './admin-api';
import { MemoryAdminApi } from './memory-admin-api';
import { RoleScreen } from './role-screen';

const administrator: readonly ActionGrant[] = [
  { module: 'access', menu: 'roles', actions: ['view', 'save', 'edit'] },
];

type Group = PermissionChoice['group'];

function screen(
  module: string,
  moduleLabel: string,
  menu: string,
  menuLabel: string,
  group: Group,
  actions: readonly string[],
): PermissionChoice[] {
  return actions.map((action) => ({
    key: `${module}.${menu}.${action}`,
    label: `${menuLabel}, ${action}`,
    module,
    menu,
    action,
    group,
    moduleLabel,
    menuLabel,
  }));
}

const MASTER = ['save', 'view', 'edit', 'print', 'export'];

const catalogue: PermissionChoice[] = [
  ...screen('access', 'Administration', 'users', 'Users', 'setup', ['save', 'view', 'edit']),
  ...screen('access', 'Administration', 'roles', 'Roles', 'setup', ['save', 'view', 'edit']),
  ...screen('workforce', 'Workforce', 'employee', 'Employees', 'master', MASTER),
  ...screen('master-data', 'Master data', 'branch', 'Branches', 'master', MASTER),
  ...screen('master-data', 'Master data', 'company', 'Companies', 'master', MASTER),
  ...screen('master-data', 'Master data', 'cost-centre', 'Cost centres', 'master', MASTER),
  ...screen('master-data', 'Master data', 'org-unit', 'Organisation hierarchy', 'master', MASTER),
  ...screen('master-data', 'Master data', 'branch-list', 'Branch list', 'report', [
    'view',
    'print',
    'export',
  ]),
];

function api(): MemoryAdminApi {
  const memory = new MemoryAdminApi(catalogue);
  const accountant = memory.roles[1];
  if (accountant) {
    accountant.permissionKeys = [
      'master-data.branch.view',
      'master-data.branch.print',
      'master-data.cost-centre.view',
      'master-data.org-unit.view',
      'master-data.branch-list.view',
    ];
  }
  return memory;
}

function Demo({ edit: initial }: { edit: string | null }) {
  const [memory] = useState(api);
  const [edit, setEdit] = useState(initial);
  return <RoleScreen api={memory} grants={administrator} edit={edit} onEdit={setEdit} />;
}

const meta = {
  title: 'Administration/Roles',
  component: RoleScreen,
} satisfies Meta<typeof RoleScreen>;
export default meta;
type Story = StoryObj<typeof meta>;

const args = { api: api(), grants: administrator, edit: null, onEdit: () => {} };

/** A role open, its matrix on the Master data tab. */
export const Roles: Story = {
  args,
  render: () => <Demo edit={api().roles[1]?.id ?? null} />,
};

/** No role chosen yet. */
export const NoRoleChosen: Story = {
  args,
  render: () => <Demo edit={null} />,
};

/** With two boxes changed on the Master data tab. */
export const ChangesNotSaved: Story = {
  args,
  render: () => <Demo edit={api().roles[1]?.id ?? null} />,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(await canvas.findByRole('tab', { name: 'Master data' }));
    await userEvent.click(await canvas.findByRole('checkbox', { name: 'Cost centres, Edit' }));
    await userEvent.click(
      await canvas.findByRole('checkbox', { name: 'Organisation hierarchy, Print' }),
    );
  },
};

/** The save confirmation for those two changes. */
export const SaveRoleChanges: Story = {
  args,
  render: () => <Demo edit={api().roles[1]?.id ?? null} />,
  play: async (context) => {
    await ChangesNotSaved.play?.(context);
    const canvas = within(context.canvasElement);
    await userEvent.click(await canvas.findByRole('button', { name: 'Save changes' }));
  },
};
