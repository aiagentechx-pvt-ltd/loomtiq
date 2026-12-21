import { useState } from 'react';
import type { Meta, StoryObj } from '@storybook/react-vite';
import type { UserData } from '@loomtiq/contracts';
import { EntityDrawer, type ActionGrant } from '@loomtiq/ui/form';
import type { BadgePinApi } from './badge-pin-api';
import { BadgePinPanel } from './badge-pin-panel';
import { MemoryAdminApi } from './memory-admin-api';
import { TemporaryPasswordPanel, UserScreen } from './user-screen';

const administrator: readonly ActionGrant[] = [
  { module: 'access', menu: 'users', actions: ['view', 'save', 'edit'] },
];

const floorAdministrator: readonly ActionGrant[] = [
  ...administrator,
  { module: 'access', menu: 'badges', actions: ['view', 'save', 'edit'] },
  { module: 'access', menu: 'pins', actions: ['save'] },
];

const NOT_IN_STORY = { code: 'WRITE-001', message: 'Not in this story.' };

/** The person holds a badge and has not changed a temporary PIN yet. */
const floorApi: BadgePinApi = {
  async readFloorState(userId) {
    const badge = { userId, issuedAt: '2026-12-01T09:00:00.000Z', expiresAt: null };
    return { ok: true, ['data']: { badge, pin: 'must-change' } };
  },
  async issueBadge() {
    return { ok: false, failure: NOT_IN_STORY };
  },
  async revokeBadge() {
    return { ok: false, failure: NOT_IN_STORY };
  },
  async issuePin() {
    return { ok: false, failure: NOT_IN_STORY };
  },
};

function Demo({ edit: initial, floor = false }: { edit: string | null; floor?: boolean }) {
  const [api] = useState(() => new MemoryAdminApi());
  const [edit, setEdit] = useState(initial);
  const personExtra = floor
    ? (person: Pick<UserData, 'id' | 'displayName' | 'active' | 'userKind'>) => (
        <BadgePinPanel
          key={person.id}
          api={floorApi}
          userId={person.id}
          personName={person.displayName}
          active={person.active}
          userKind={person.userKind}
          grants={floorAdministrator}
        />
      )
    : undefined;
  return (
    <UserScreen
      api={api}
      grants={floor ? floorAdministrator : administrator}
      edit={edit}
      onEdit={setEdit}
      personExtra={personExtra}
    />
  );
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

/** An open person with the floor badge and PIN panel at the end of the drawer. */
export const EditUserWithFloorPanel: Story = {
  args,
  render: () => <Demo edit={new MemoryAdminApi().users[1]?.id ?? null} floor />,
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
