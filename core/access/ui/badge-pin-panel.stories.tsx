import { useState } from 'react';
import type { Meta, StoryObj } from '@storybook/react-vite';
import type { PersonFloorState, UserKind } from '@loomtiq/contracts';
import type { ActionGrant } from '@loomtiq/ui/form';
import type { BadgePinApi } from './badge-pin-api';
import { BadgePinPanel } from './badge-pin-panel';

const USER_ID = '0191a0a0-0000-7000-8000-0000000000a1';
const NOW = '2026-12-18T09:00:00.000Z';

const administrator: readonly ActionGrant[] = [
  { module: 'access', menu: 'badges', actions: ['view', 'save', 'edit'] },
  { module: 'access', menu: 'pins', actions: ['save'] },
];

const viewOnly: readonly ActionGrant[] = [{ module: 'access', menu: 'badges', actions: ['view'] }];

/** A fake that keeps the state in memory and answers like the server: the secrets come once. */
function fakeApi(start: PersonFloorState): BadgePinApi {
  let state = start;
  return {
    async readFloorState() {
      return { ok: true, ['data']: state };
    },
    async issueBadge() {
      const badge = { userId: USER_ID, issuedAt: NOW, expiresAt: '2027-12-18T09:00:00.000Z' };
      state = { ...state, badge };
      return { ok: true, ['data']: { ...badge, qrPayload: 'LQB1.7K2MQ9XP4TDA.Zr3n' } };
    },
    async revokeBadge() {
      state = { ...state, badge: null };
      return { ok: true, ['data']: { userId: USER_ID } };
    },
    async issuePin() {
      state = { ...state, pin: 'must-change' };
      return {
        ok: true,
        ['data']: {
          userId: USER_ID,
          issuedAt: NOW,
          expiresAt: '2026-12-18T17:00:00.000Z',
          temporaryPin: '482916',
        },
      };
    },
  };
}

function Demo({
  start,
  grants,
  active = true,
  userKind,
}: {
  start: PersonFloorState;
  grants: readonly ActionGrant[];
  active?: boolean;
  userKind?: UserKind;
}) {
  const [api] = useState(() => fakeApi(start));
  return (
    <BadgePinPanel
      api={api}
      userId={USER_ID}
      personName="Priya Nair"
      active={active}
      grants={grants}
      userKind={userKind}
    />
  );
}

const noneYet: PersonFloorState = { badge: null, pin: 'none' };

const meta = {
  title: 'Administration/Badge and PIN',
  component: BadgePinPanel,
} satisfies Meta<typeof BadgePinPanel>;
export default meta;
type Story = StoryObj<typeof meta>;

const args = {
  api: fakeApi(noneYet),
  userId: USER_ID,
  personName: 'Priya Nair',
  active: true,
  grants: administrator,
  userKind: undefined,
};

/** No badge and no PIN yet: both can be issued. Issue to see the shown-once dialog. */
export const NothingIssued: Story = {
  args,
  render: () => <Demo start={noneYet} grants={administrator} />,
};

/** An active badge that ends on a date, and a temporary PIN the person must change. */
export const BadgeActiveTemporaryPin: Story = {
  args,
  render: () => (
    <Demo
      start={{
        badge: { userId: USER_ID, issuedAt: NOW, expiresAt: '2027-12-18T09:00:00.000Z' },
        pin: 'must-change',
      }}
      grants={administrator}
    />
  ),
};

/** A badge with no end date and a PIN the person set. Revoke to see the confirmation. */
export const BadgeNoExpiryPinSet: Story = {
  args,
  render: () => (
    <Demo
      start={{ badge: { userId: USER_ID, issuedAt: NOW, expiresAt: null }, pin: 'set' }}
      grants={administrator}
    />
  ),
};

/** Someone who may only look: the state shows, no action does. */
export const ViewOnly: Story = {
  args,
  render: () => (
    <Demo
      start={{ badge: { userId: USER_ID, issuedAt: NOW, expiresAt: null }, pin: 'set' }}
      grants={viewOnly}
    />
  ),
};

/** An inactive person: the badge can still be revoked, and the PIN says to reactivate first. */
export const InactivePerson: Story = {
  args,
  render: () => (
    <Demo
      start={{ badge: { userId: USER_ID, issuedAt: NOW, expiresAt: null }, pin: 'none' }}
      grants={administrator}
      active={false}
    />
  ),
};

/** A supplier user: a short note, no badge, no PIN and no button. */
export const SupplierUser: Story = {
  args,
  render: () => <Demo start={noneYet} grants={administrator} userKind="supplier" />,
};
