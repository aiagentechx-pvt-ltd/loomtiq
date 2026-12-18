import type { Meta, StoryObj } from '@storybook/react-vite';
import type { DeviceData } from '@loomtiq/contracts';
import type { AssignmentPlace } from './admin-api';
import type { DeviceApi } from './device-api';
import { DeviceScreen } from './device-screen';

const MINUTE_MS = 60_000;

const places: AssignmentPlace[] = [
  {
    id: '0191a0a0-0000-7000-8000-000000000001',
    code: 'HO',
    name: 'Head office',
    companyId: 'c1',
    companyName: 'Main company',
  },
  {
    id: '0191a0a0-0000-7000-8000-000000000002',
    code: 'SH',
    name: 'Sangli hatchery',
    companyId: 'c1',
    companyName: 'Main company',
  },
  {
    id: '0191a0a0-0000-7000-8000-000000000003',
    code: 'SF',
    name: 'Satara feed mill',
    companyId: 'c1',
    companyName: 'Main company',
  },
];

function device(index: number, change: Partial<DeviceData>): DeviceData {
  return {
    id: `0191a0a0-0000-7000-8000-0000000000d${index}`,
    branchId: places[index % places.length]?.id ?? '',
    locationLabel: null,
    state: 'active',
    enrolledAt: '2026-11-02T04:30:00.000Z',
    revokedAt: null,
    lastSeenAt: null,
    version: 1,
    ...change,
  };
}

function ago(minutes: number): string {
  return new Date(Date.now() - minutes * MINUTE_MS).toISOString();
}

const devices: DeviceData[] = [
  device(0, { locationLabel: 'Gate 1 attendance', lastSeenAt: ago(18) }),
  device(1, { locationLabel: 'Hatchery floor', lastSeenAt: ago(75) }),
  device(2, { locationLabel: 'Feed mill weighbridge', enrolledAt: '2026-11-21T05:35:00.000Z' }),
  device(3, {
    locationLabel: 'Old dispatch desk',
    state: 'revoked',
    revokedAt: '2026-11-20T10:00:00.000Z',
    lastSeenAt: '2026-11-19T10:00:00.000Z',
    version: 2,
  }),
];

function deviceApi(rows: DeviceData[]): DeviceApi {
  return {
    async listDevices() {
      return { ok: true, ['data']: rows };
    },
    async listPlaces() {
      return { ok: true, ['data']: places };
    },
    async enrolDevice(body) {
      return {
        ok: true,
        ['data']: {
          ...device(4, { branchId: body.branchId, locationLabel: body.locationLabel }),
          deviceCredential: 'K7QM-4XRT-92HD',
        },
      };
    },
    async revokeDevice(id) {
      const found = rows.find((row) => row.id === id) ?? device(0, {});
      return {
        ok: true,
        ['data']: { ...found, state: 'revoked', revokedAt: ago(0), version: found.version + 1 },
      };
    },
  };
}

const grants = [{ module: 'access', menu: 'devices', actions: ['view', 'save', 'edit'] }];

const meta = {
  title: 'Administration/Devices',
  component: DeviceScreen,
  decorators: [
    (Story) => (
      <div style={{ padding: 24, maxWidth: 1200 }}>
        <Story />
      </div>
    ),
  ],
} satisfies Meta<typeof DeviceScreen>;
export default meta;
type Story = StoryObj<typeof meta>;

/** Three active devices, one never used, and one revoked. */
export const Devices: Story = {
  args: { api: deviceApi(devices), grants },
};

/** No device added yet. */
export const Empty: Story = {
  args: { api: deviceApi([]), grants },
};
