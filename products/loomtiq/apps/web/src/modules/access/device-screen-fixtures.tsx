import {
  fireEvent,
  render,
  screen,
  waitFor,
  within,
  type RenderResult,
} from '@testing-library/react';
import { afterAll, afterEach, beforeAll, beforeEach, vi } from 'vitest';
import type { DeviceData } from '@loomtiq/contracts';
import { UiKitProvider } from '@loomtiq/ui/shell';
import { DeviceScreen, type DeviceApi } from '@loomtiq/access/ui';
import { settleGrid, stubGridViewport } from '../../test/grid-layout';

const FULL = [{ module: 'access', menu: 'devices', actions: ['view', 'save', 'edit'] }];
export const VIEW_ONLY = [{ module: 'access', menu: 'devices', actions: ['view'] }];
export const BRANCH_ID = '0191a0a0-0000-7000-8000-000000000001';
export const CREDENTIAL = 'FLR-7K2M-Q9XP-4TDA';
export const ACTIVE_ID = '0191a0a0-0000-7000-8000-0000000000d1';
export const REVOKED_ID = '0191a0a0-0000-7000-8000-0000000000d2';
export const UNUSED_ID = '0191a0a0-0000-7000-8000-0000000000d4';

export function device(overrides: Partial<DeviceData> = {}): DeviceData {
  return {
    id: ACTIVE_ID,
    branchId: BRANCH_ID,
    locationLabel: 'Line 2',
    state: 'active',
    enrolledAt: '2026-11-02T04:30:00.000Z',
    revokedAt: null,
    lastSeenAt: '2026-12-18T08:42:00.000Z',
    version: 1,
    ...overrides,
  };
}

export function makeApi(overrides: Partial<DeviceApi> = {}): DeviceApi {
  return {
    listDevices: vi.fn<DeviceApi['listDevices']>().mockResolvedValue({
      ok: true,
      ['data']: [
        device(),
        device({ id: UNUSED_ID, locationLabel: 'Weighbridge', lastSeenAt: null }),
        device({
          id: REVOKED_ID,
          locationLabel: 'Dispatch',
          state: 'revoked',
          lastSeenAt: null,
          version: 2,
        }),
      ],
    }),
    listPlaces: vi.fn<DeviceApi['listPlaces']>().mockResolvedValue({
      ok: true,
      ['data']: [
        { id: BRANCH_ID, code: 'B1', name: 'Main branch', companyId: 'c1', companyName: 'Co' },
      ],
    }),
    enrolDevice: vi.fn<DeviceApi['enrolDevice']>().mockResolvedValue({
      ok: true,
      ['data']: {
        ...device({ id: '0191a0a0-0000-7000-8000-0000000000d3' }),
        deviceCredential: CREDENTIAL,
      },
    }),
    revokeDevice: vi.fn<DeviceApi['revokeDevice']>().mockResolvedValue({
      ok: true,
      ['data']: device({ state: 'revoked', revokedAt: '2026-12-18T09:00:00.000Z', version: 2 }),
    }),
    ...overrides,
  };
}

export function renderScreen(api: DeviceApi, grants = FULL): RenderResult {
  return render(
    <UiKitProvider timeZone="UTC">
      <DeviceScreen api={api} grants={grants} />
    </UiKitProvider>,
  );
}

export async function gridRow(id: string): Promise<HTMLElement> {
  return waitFor(() => {
    const row = document.querySelector<HTMLElement>(`[row-id="${id}"]`);
    if (!row) {
      throw new Error(`no row ${id}`);
    }
    return row;
  });
}

export async function openEnrol() {
  await gridRow(ACTIVE_ID);
  fireEvent.click(screen.getByRole('button', { name: 'Add a device' }));
  const dialog = await screen.findByRole('dialog');
  fireEvent.mouseDown(within(dialog).getByRole('combobox'));
  fireEvent.click(await screen.findByTitle('Main branch'));
  return dialog;
}

export async function openRevoke(place: string) {
  await gridRow(ACTIVE_ID);
  fireEvent.click(screen.getByRole('button', { name: `Row actions for ${place}` }));
  fireEvent.click(await screen.findByRole('menuitem', { name: 'Revoke device' }));
  return screen.findByRole('dialog');
}

/** Registers the grid stub and the fixed clock the device screen specs need. Call it once at the top of a spec file. */
export function installDeviceScreenHarness() {
  beforeAll(() => {
    stubGridViewport();
  });

  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-12-18T09:00:00.000Z'));
  });

  afterEach(async () => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    await settleGrid();
  });

  afterAll(() => {
    vi.unstubAllGlobals();
  });
}
