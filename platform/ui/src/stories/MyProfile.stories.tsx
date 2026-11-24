import type { Meta, StoryObj } from '@storybook/react-vite';
import { useState } from 'react';
import {
  MyProfile,
  type MyProfileProps,
  type ProfileTheme,
  type ProfileView,
} from '../shell/my-profile';

/** Sample data for the stories, not product copy. */
const profile: ProfileView = {
  displayName: 'Priya Nair',
  employee: {
    code: '104382',
    name: 'Priya Nair',
    designation: 'Purchase officer',
    workEmail: 'priya.nair@loomtiq.example',
    status: 'active',
  },
  roles: [
    { id: 'r1', name: 'Purchase officer' },
    { id: 'r2', name: 'Stores viewer' },
  ],
  branches: [
    { id: 'riverside', code: '1001', name: 'Riverside plant' },
    { id: 'hillside', code: '1002', name: 'Hillside plant' },
    { id: 'northgate', code: '1004', name: 'Northgate assembly plant' },
    { id: 'oakdale', code: '1007', name: 'Oakdale dyeing unit' },
  ],
  defaultBranchId: 'riverside',
  passwordChangedAt: '2026-10-02T06:30:00.000Z',
  lastSignInAt: '2026-11-17T12:34:00.000Z',
  otherSessions: 1,
};

/** A page with its preferences held in state, as the web app holds them. */
function Harness(props: Pick<MyProfileProps, 'state'>) {
  const [theme, setTheme] = useState<ProfileTheme>('light');
  const [density, setDensity] = useState<MyProfileProps['density']>('comfortable');
  const [startOn, setStartOn] = useState<string | null>(null);
  return (
    <MyProfile
      {...props}
      onRetry={() => undefined}
      theme={theme}
      onTheme={setTheme}
      density={density}
      onDensity={setDensity}
      startOn={startOn}
      startOptions={[
        { key: 'purchase-orders', label: 'Purchase orders' },
        { key: 'goods-receipts', label: 'Goods receipt note' },
      ]}
      onStartOn={setStartOn}
      onDefaultBranch={async () => ({ ok: true })}
      onChangePassword={() => undefined}
      onSignOutEverywhere={async () => ({ ok: true, ended: 1 })}
    />
  );
}

const meta: Meta<typeof Harness> = {
  title: 'MyProfile',
  component: Harness,
  parameters: { layout: 'padded' },
};
export default meta;

type Story = StoryObj<typeof Harness>;

export const View: Story = { args: { state: { kind: 'ready', profile } } };
export const Loading: Story = { args: { state: { kind: 'loading' } } };
export const Failed: Story = { args: { state: { kind: 'failed' } } };
export const NoEmployeeRecord: Story = {
  args: {
    state: {
      kind: 'ready',
      profile: { ...profile, employee: null, displayName: 'admin', otherSessions: 0 },
    },
  },
};
