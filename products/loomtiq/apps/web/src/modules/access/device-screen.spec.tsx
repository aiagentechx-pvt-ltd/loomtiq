import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type { DeviceApi } from '@loomtiq/access/ui';
import {
  ACTIVE_ID,
  BRANCH_ID,
  CREDENTIAL,
  REVOKED_ID,
  UNUSED_ID,
  VIEW_ONLY,
  device,
  gridRow,
  installDeviceScreenHarness,
  makeApi,
  openEnrol,
  openRevoke,
  renderScreen,
} from './device-screen-fixtures';

installDeviceScreenHarness();

describe('ACC-U01 devices screen', () => {
  it('ACC-U01 TC1 lists branch, place, state and last seen, with the four counts and the tabs', async () => {
    renderScreen(makeApi());
    const row = await gridRow(ACTIVE_ID);
    expect(within(row).getByText('Line 2')).toBeTruthy();
    expect(within(row).getByText('Main branch')).toBeTruthy();
    expect(within(row).getByText('18 minutes ago')).toBeTruthy();
    expect(within(row).getByText('Active')).toBeTruthy();
    const unused = await gridRow(UNUSED_ID);
    expect(within(unused).getAllByText('Not used yet').length).toBeGreaterThan(0);
    expect(screen.getByRole('tab', { name: 'Active 2' })).toBeTruthy();
    expect(screen.getByRole('tab', { name: 'Inactive 1' })).toBeTruthy();
    expect(screen.getByText('Across 1 branch')).toBeTruthy();
    expect(screen.getByText('Last sign-in 08:42')).toBeTruthy();
    expect(screen.getByText('2 devices')).toBeTruthy();
  });

  it('ACC-U01 TC1 mutes revoked devices on the Inactive tab and offers no revoke for them', async () => {
    renderScreen(makeApi());
    await gridRow(ACTIVE_ID);
    fireEvent.click(screen.getByRole('tab', { name: 'Inactive 1' }));
    const row = await gridRow(REVOKED_ID);
    expect(within(row).getByText('Revoked')).toBeTruthy();
    expect(row.style.color).toBe('var(--lq-text-secondary)');
    expect(within(row).queryByRole('button', { name: /Row actions/ })).toBeNull();
  });

  it('ACC-U01 TC1 narrows the list by search text and shows cards on request', async () => {
    renderScreen(makeApi());
    await gridRow(ACTIVE_ID);
    fireEvent.change(screen.getByPlaceholderText('Search devices or branches'), {
      target: { value: 'weigh' },
    });
    await waitFor(() => {
      expect(document.querySelector(`[row-id="${ACTIVE_ID}"]`)).toBeNull();
    });
    fireEvent.click(screen.getByText('Cards'));
    expect(await screen.findByRole('heading', { name: 'Weighbridge' })).toBeTruthy();
  });

  it('ACC-U01 TC1 shows the empty state when no device is enrolled', async () => {
    renderScreen(makeApi({ listDevices: vi.fn().mockResolvedValue({ ok: true, ['data']: [] }) }));
    expect(await screen.findByText('No shared devices yet')).toBeTruthy();
  });

  it('#658 TC1 shows the Administration and Shared devices crumbs', async () => {
    renderScreen(makeApi());
    await gridRow(ACTIVE_ID);
    const trail = screen.getByRole('navigation');
    expect(within(trail).getByText('Administration')).toBeTruthy();
    expect(within(trail).getByText('Shared devices')).toBeTruthy();
  });

  it('ACC-U01 TC2 shows the credential once with a copy action and a warning, and drops it on Done', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
    const api = makeApi();
    renderScreen(api);
    const dialog = await openEnrol();
    fireEvent.change(within(dialog).getByLabelText('Where it is kept', { exact: false }), {
      target: { value: 'Line 2' },
    });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Add a device' }));

    expect(await screen.findByText(CREDENTIAL)).toBeTruthy();
    expect(vi.mocked(api.enrolDevice).mock.calls[0]?.[0]).toMatchObject({
      branchId: BRANCH_ID,
      locationLabel: 'Line 2',
    });
    expect(screen.getByRole('alert').textContent).toContain('Shown once');
    fireEvent.click(screen.getByRole('button', { name: 'Copy code' }));
    await waitFor(() => {
      expect(writeText).toHaveBeenCalledWith(CREDENTIAL);
    });
    expect(await screen.findByText('Copied')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Done' }));
    await waitFor(() => {
      expect(screen.queryByText(CREDENTIAL)).toBeNull();
    });
  });

  it('ACC-U01 TC3 asks before revoking, names the device and updates the list', async () => {
    const api = makeApi();
    renderScreen(api);
    const dialog = await openRevoke('Line 2');
    expect(within(dialog).getByText(/Main branch, Line 2/)).toBeTruthy();
    expect(api.revokeDevice).not.toHaveBeenCalled();

    fireEvent.click(within(dialog).getByRole('button', { name: 'Revoke device' }));
    await waitFor(() => {
      expect(api.revokeDevice).toHaveBeenCalledTimes(1);
    });
    expect(vi.mocked(api.revokeDevice).mock.calls[0]?.[1]).toMatchObject({ version: 1 });
    expect(await screen.findByText('The device was revoked.')).toBeTruthy();
    expect(screen.getByRole('tab', { name: 'Inactive 2' })).toBeTruthy();
  });

  it('ACC-U01 TC4 takes the server version from a stale revoke, names who changed it and keeps the device active', async () => {
    const api = makeApi({
      revokeDevice: vi.fn<DeviceApi['revokeDevice']>().mockResolvedValue({
        ok: false,
        failure: {
          code: 'WRITE-003',
          message: 'Someone else changed this device.',
          conflict: {
            version: 2,
            changedBy: { type: 'user', displayName: 'Asha Rao' },
            changedAt: '2026-12-18T08:55:00.000Z',
            server: device({ version: 2, lastSeenAt: '2026-12-18T08:50:00.000Z' }),
          },
        },
      }),
    });
    renderScreen(api);
    const dialog = await openRevoke('Line 2');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Revoke device' }));
    expect(await within(dialog).findByText(/Asha Rao changed this device/)).toBeTruthy();
    expect(within(await gridRow(ACTIVE_ID)).getByText('10 minutes ago')).toBeTruthy();
    expect(screen.getByRole('tab', { name: 'Active 2' })).toBeTruthy();
    expect(screen.queryByText('The device was revoked.')).toBeNull();
  });

  it('ACC-U01 TC4 keeps the enrol dialog open and shows no credential when enrolment fails', async () => {
    const api = makeApi({
      enrolDevice: vi.fn<DeviceApi['enrolDevice']>().mockResolvedValue({
        ok: false,
        failure: { code: 'AUTH-006', message: 'Branch is outside your scope.' },
      }),
    });
    renderScreen(api);
    const dialog = await openEnrol();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Add a device' }));
    expect(await within(dialog).findByText('Branch is outside your scope.')).toBeTruthy();
    expect(screen.queryByText(CREDENTIAL)).toBeNull();
  });

  it('ACC-U01 TC5 reaches every action by keyboard and keeps focus inside the dialog', async () => {
    renderScreen(makeApi());
    await gridRow(ACTIVE_ID);
    const enrolButton = screen.getByRole('button', { name: 'Add a device' });
    const menuButton = screen.getByRole('button', { name: 'Row actions for Line 2' });
    for (const button of [enrolButton, menuButton]) {
      expect(button.tagName).toBe('BUTTON');
      expect(button.getAttribute('tabindex')).not.toBe('-1');
    }
    const dialog = await openRevoke('Line 2');
    expect(dialog.getAttribute('aria-modal')).toBe('true');
    expect(document.activeElement && dialog.contains(document.activeElement)).toBe(true);
    expect(within(dialog).getByRole('button', { name: 'Cancel' })).toBeTruthy();
  });

  it('ACC-U01 TC5 offers no enrol or revoke action without the save and edit keys', async () => {
    renderScreen(makeApi(), VIEW_ONLY);
    await gridRow(ACTIVE_ID);
    expect(screen.queryByRole('button', { name: 'Add a device' })).toBeNull();
    expect(screen.queryByRole('button', { name: /Row actions/ })).toBeNull();
  });
});
