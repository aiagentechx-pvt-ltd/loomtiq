import { useState } from 'react';
import type { Meta, StoryObj } from '@storybook/react-vite';
import { EntityDrawer, type ActionGrant } from '@loomtiq/ui/form';
import { MemoryAdminApi } from './memory-admin-api';
import { TemporaryPasswordPanel, UserScreen } from './user-screen';

const administrator: readonly ActionGrant[] = [
  { module: 'access', menu: 'users', actions: ['view', 'save', 'edit'] },
];

function Demo({ edit: initial }: { edit: string | null }) {
  const [api] = useState(() => new MemoryAdminApi());
  const [edit, setEdit] = useState(initial);
  return <UserScreen api={api} grants={administrator} edit={edit} onEdit={setEdit} />;
}

const meta = {
  title: 'Administration/Users',
  component: UserScreen,
} satisfies Meta<typeof UserScreen>;
export default meta;
type Story = StoryObj<typeof meta>;

const args = { api: new MemoryAdminApi(), grants: administrator, edit: null, onEdit: () => {} };

export const Users: Story = {
  args,
  render: () => <Demo edit={null} />,
};

export const NewUser: Story = {
  args,
  render: () => <Demo edit="new" />,
};

export const EditUser: Story = {
  args,
  render: () => <Demo edit={new MemoryAdminApi().users[1]?.id ?? null} />,
};

/** The panel the drawer shows after a create or a reset. */
export const TemporaryPassword: Story = {
  args,
  render: () => (
    <>
      <Demo edit={null} />
      <EntityDrawer open mode="edit" width={640} readOnly onClose={() => {}}>
        <TemporaryPasswordPanel
          view={{
            name: 'Anil Kumar',
            issue: { temporaryPassword: 'Kf7#mQ2vL9pw', expiresAt: '2026-11-25T05:12:00.000Z' },
          }}
        />
      </EntityDrawer>
    </>
  ),
};
