import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type { DeviceApi } from '@loomtiq/access/ui';
import type { DeviceData } from '@loomtiq/contracts';
import {
  ACTIVE_ID,
  BRANCH_ID,
  CREDENTIAL,
  UNUSED_ID,
  device,
  gridRow,
  installDeviceScreenHarness,
  makeApi,
  openEnrol,
  openRevoke,
  renderScreen,
} from './device-screen-fixtures';

installDeviceScreenHarness();

const NEW_ID = '0191a0a0-0000-7000-8000-0000000000d3';
const CLOSED_BRANCH_ID = '0191a0a0-0000-7000-8000-000000000009';
const LOCATION_LIMIT = 60;

const staleConflict = (server: unknown) => ({
  code: 'WRITE-003',
  message: 'Someone else changed this device.',
  conflict: {
    version: 2,
    changedBy: { type: 'user' as const, displayName: 'Asha Rao' },
    changedAt: '2026-12-18T08:55:00.000Z',
    server,
  },
});

/** Once a request has run, antd leaves a loading icon in the button, so its name is matched by its text. */
async function clickAction(dialog: HTMLElement, name: string) {
  fireEvent.click(await within(dialog).findByRole('button', { name: new RegExp(name) }));
}

/** jsdom has no animations, so the dialog's leave motion ends only when told to. */
async function finishClosing(dialog: HTMLElement) {
  await waitFor(() => {
    for (const element of [
      dialog,
      dialog.parentElement,
      dialog.parentElement?.previousElementSibling,
    ]) {
      if (element) {
        fireEvent.animationEnd(element);
        fireEvent.transitionEnd(element);
      }
    }
    expect(dialog).not.toBeVisible();
  });
}

/** The dialog sits in a wrap that fills the screen: a click on the wrap itself is a click outside the dialog. */
function clickBackdrop(dialog: HTMLElement) {
  const wrap = dialog.parentElement;
  if (!wrap) {
    throw new Error('the dialog has no wrap');
  }
  fireEvent.mouseDown(wrap);
  fireEvent.mouseUp(wrap);
  fireEvent.click(wrap);
}

const clickEnrol = (dialog: HTMLElement) => clickAction(dialog, 'Add a device');
const clickRevoke = (dialog: HTMLElement) => clickAction(dialog, 'Revoke device');

describe('#661 enrolling a device', () => {
  it('#661 TC1 says the code cannot be shown again when a repeat of the enrolment answers without it', async () => {
    const api = makeApi({
      enrolDevice: vi.fn<DeviceApi['enrolDevice']>().mockResolvedValue({
        ok: true,
        ['data']: { ...device({ id: NEW_ID, locationLabel: 'Gate 1' }), deviceCredential: null },
      }),
    });
    renderScreen(api);
    const dialog = await openEnrol();
    await clickEnrol(dialog);
    const notice = await screen.findByText(/was added earlier and its code cannot be shown again/);
    expect(notice.textContent).toContain('Main branch, Gate 1');
    expect(screen.queryByText(CREDENTIAL)).toBeNull();
    await waitFor(() => {
      expect(screen.queryByRole('dialog')).toBeNull();
    });
  });

  it('#661 TC1 does not claim nothing was added when the answer is lost, and a retry reuses the commandId', async () => {
    const enrolDevice = vi
      .fn<DeviceApi['enrolDevice']>()
      .mockRejectedValueOnce(new Error('network'))
      .mockResolvedValueOnce({
        ok: true,
        ['data']: { ...device({ id: NEW_ID }), deviceCredential: CREDENTIAL },
      });
    renderScreen(makeApi({ enrolDevice }));
    const dialog = await openEnrol();
    await clickEnrol(dialog);
    const lost = await within(dialog).findByText(/may already be added/);
    expect(lost.textContent).not.toContain('was not added');

    await clickEnrol(dialog);
    expect(await screen.findByText(CREDENTIAL)).toBeTruthy();
    expect(enrolDevice).toHaveBeenCalledTimes(2);
    const [first, second] = enrolDevice.mock.calls.map(([body]) => body.commandId);
    expect(first).toBeTruthy();
    expect(second).toBe(first);
  });

  it('#661 TC1 reuses the commandId after the dialog is closed and opened again with the same inputs', async () => {
    const enrolDevice = vi
      .fn<DeviceApi['enrolDevice']>()
      .mockRejectedValueOnce(new Error('network'))
      .mockResolvedValueOnce({
        ok: true,
        ['data']: { ...device({ id: NEW_ID }), deviceCredential: CREDENTIAL },
      });
    const api = makeApi({ enrolDevice });
    renderScreen(api);
    const first = await openEnrol();
    await clickEnrol(first);
    await within(first).findByText(/may already be added/);
    fireEvent.click(within(first).getByRole('button', { name: 'Cancel' }));
    await waitFor(() => {
      expect(api.listDevices).toHaveBeenCalledTimes(2);
    });

    const second = await openEnrol();
    await clickEnrol(second);
    expect(await screen.findByText(CREDENTIAL)).toBeTruthy();
    const [firstId, secondId] = enrolDevice.mock.calls.map(([body]) => body.commandId);
    expect(firstId).toBeTruthy();
    expect(secondId).toBe(firstId);
  });

  it('#661 TC4 shows a field refusal on the field it names', async () => {
    const api = makeApi({
      enrolDevice: vi.fn<DeviceApi['enrolDevice']>().mockResolvedValue({
        ok: false,
        failure: {
          code: 'WRITE-001',
          message: 'The request is not valid.',
          fields: [{ field: 'locationLabel', message: 'That place name is already used.' }],
        },
      }),
    });
    renderScreen(api);
    const dialog = await openEnrol();
    await clickEnrol(dialog);
    expect(await within(dialog).findByText('That place name is already used.')).toBeTruthy();
  });

  it('#661 TC4 refuses a place label over the limit before asking', async () => {
    const api = makeApi();
    renderScreen(api);
    const dialog = await openEnrol();
    fireEvent.change(within(dialog).getByLabelText('Where it is kept', { exact: false }), {
      target: { value: 'x'.repeat(LOCATION_LIMIT + 1) },
    });
    expect(within(dialog).getByText(`Use at most ${LOCATION_LIMIT} characters.`)).toBeTruthy();
    const confirm = within(dialog).getByRole('button', { name: 'Add a device' });
    expect(confirm.hasAttribute('disabled')).toBe(true);
    expect(api.enrolDevice).not.toHaveBeenCalled();
  });

  it('#661 TC7 offers only active branches, and still names a device at an inactive one', async () => {
    const closed = {
      id: CLOSED_BRANCH_ID,
      code: 'B9',
      name: 'Closed site',
      companyId: 'c1',
      companyName: 'Co',
      active: false,
    };
    const api = makeApi({
      listPlaces: vi.fn<DeviceApi['listPlaces']>().mockResolvedValue({
        ok: true,
        ['data']: [
          { id: BRANCH_ID, code: 'B1', name: 'Main branch', companyId: 'c1', companyName: 'Co' },
          closed,
        ],
      }),
      listDevices: vi.fn<DeviceApi['listDevices']>().mockResolvedValue({
        ok: true,
        ['data']: [
          device(),
          device({ id: NEW_ID, branchId: CLOSED_BRANCH_ID, locationLabel: null }),
        ],
      }),
    });
    renderScreen(api);
    const row = await gridRow(NEW_ID);
    expect(within(row).getAllByText('Closed site').length).toBeGreaterThan(0);

    fireEvent.click(screen.getByRole('button', { name: 'Add a device' }));
    const dialog = await screen.findByRole('dialog');
    fireEvent.mouseDown(within(dialog).getByRole('combobox'));
    expect(await screen.findByTitle('Main branch')).toBeTruthy();
    expect(screen.queryByTitle('Closed site')).toBeNull();
  });

  it('#661 TC9 says Across 2 branches for two branches and Across 1 branch for one', async () => {
    const other = device({ id: NEW_ID, branchId: CLOSED_BRANCH_ID });
    const two = makeApi({
      listDevices: vi
        .fn<DeviceApi['listDevices']>()
        .mockResolvedValue({ ok: true, ['data']: [device(), other] }),
    });
    renderScreen(two);
    expect(await screen.findByText('Across 2 branches')).toBeTruthy();
    cleanup();
    renderScreen(makeApi());
    expect(await screen.findByText('Across 1 branch')).toBeTruthy();
  });

  it('#661 TC9 keeps the search text after a device is added', async () => {
    const api = makeApi();
    renderScreen(api);
    await gridRow(ACTIVE_ID);
    const search = screen.getByPlaceholderText('Search devices or branches');
    fireEvent.change(search, { target: { value: 'weigh' } });
    const dialog = await openEnrol();
    await clickEnrol(dialog);
    expect(await screen.findByText(CREDENTIAL)).toBeTruthy();
    await waitFor(() => {
      expect(api.listDevices).toHaveBeenCalledTimes(2);
    });
    expect(screen.getByPlaceholderText<HTMLInputElement>('Search devices or branches').value).toBe(
      'weigh',
    );
  });
});

describe('#661 the code stays until Done', () => {
  it('#661 TC3 keeps the credential on screen when the backdrop is clicked or Esc is pressed', async () => {
    renderScreen(makeApi());
    const dialog = await openEnrol();
    await clickEnrol(dialog);
    expect(await screen.findByText(CREDENTIAL)).toBeTruthy();
    clickBackdrop(screen.getByRole('dialog'));
    fireEvent.keyDown(screen.getByRole('dialog'), { key: 'Escape', keyCode: 27 });
    expect(screen.getByText(CREDENTIAL)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Done' }));
    await waitFor(() => {
      expect(screen.queryByText(CREDENTIAL)).toBeNull();
    });
  });
});

describe('#661 revoking a device', () => {
  it('#661 TC2 refreshes a stale device, names who changed it and revokes with the new version', async () => {
    const current = device({ version: 2, lastSeenAt: '2026-12-18T08:50:00.000Z' });
    const revokeDevice = vi
      .fn<DeviceApi['revokeDevice']>()
      .mockResolvedValueOnce({ ok: false, failure: staleConflict(current) })
      .mockResolvedValueOnce({
        ok: true,
        ['data']: {
          ...current,
          state: 'revoked',
          revokedAt: '2026-12-18T09:00:00.000Z',
          version: 3,
        },
      });
    renderScreen(makeApi({ revokeDevice }));
    const dialog = await openRevoke('Line 2');
    await clickRevoke(dialog);
    expect(await within(dialog).findByText(/Asha Rao changed this device/)).toBeTruthy();

    await clickRevoke(dialog);
    expect(await screen.findByText('The device was revoked.')).toBeTruthy();
    expect(revokeDevice.mock.calls.map(([, body]) => body.version)).toEqual([1, 2]);
    const [first, second] = revokeDevice.mock.calls.map(([, body]) => body.commandId);
    expect(second).not.toBe(first);
  });

  it('#661 TC2 closes the dialog and shows who changed it when the device is already revoked', async () => {
    const gone = device({
      state: 'revoked',
      revokedAt: '2026-12-18T08:59:00.000Z',
      version: 2,
    });
    const revokeDevice = vi
      .fn<DeviceApi['revokeDevice']>()
      .mockResolvedValue({ ok: false, failure: staleConflict(gone) });
    renderScreen(makeApi({ revokeDevice }));
    const dialog = await openRevoke('Line 2');
    await clickRevoke(dialog);
    expect(await screen.findByText(/Asha Rao changed this device/)).toBeTruthy();
    expect(screen.getByRole('tab', { name: 'Inactive 2' })).toBeTruthy();
    expect(screen.getByRole('tab', { name: 'Active 1' })).toBeTruthy();
    await finishClosing(dialog);
  });

  it('#661 TC2 shows the failure message when the conflict body is not a device', async () => {
    const revokeDevice = vi
      .fn<DeviceApi['revokeDevice']>()
      .mockResolvedValue({ ok: false, failure: staleConflict({ id: 'nope' }) });
    renderScreen(makeApi({ revokeDevice }));
    const dialog = await openRevoke('Line 2');
    await clickRevoke(dialog);
    expect(await within(dialog).findByText('Someone else changed this device.')).toBeTruthy();
    expect(screen.getByRole('tab', { name: 'Active 2' })).toBeTruthy();
  });

  it('#661 TC2 ignores a conflict body that describes another device', async () => {
    const other = device({ id: NEW_ID, version: 2 });
    const revokeDevice = vi
      .fn<DeviceApi['revokeDevice']>()
      .mockResolvedValue({ ok: false, failure: staleConflict(other) });
    renderScreen(makeApi({ revokeDevice }));
    const dialog = await openRevoke('Line 2');
    await clickRevoke(dialog);
    expect(await within(dialog).findByText('Someone else changed this device.')).toBeTruthy();
    expect(screen.queryByText(/Asha Rao changed this device/)).toBeNull();
  });

  it('#661 TC3 does not let a read that was already running undo a revoke', async () => {
    const original = [
      device(),
      device({ id: UNUSED_ID, locationLabel: 'Weighbridge', lastSeenAt: null }),
    ];
    let release: (rows: DeviceData[]) => void = () => undefined;
    const slow = new Promise<DeviceData[]>((resolve) => {
      release = resolve;
    });
    const listDevices = vi
      .fn<DeviceApi['listDevices']>()
      .mockResolvedValueOnce({ ok: true, ['data']: original })
      .mockImplementationOnce(async () => ({ ok: true, ['data']: await slow }));
    renderScreen(makeApi({ listDevices }));
    const enrol = await openEnrol();
    fireEvent.click(within(enrol).getByRole('button', { name: 'Cancel' }));
    await waitFor(() => {
      expect(listDevices).toHaveBeenCalledTimes(2);
    });

    const dialog = await openRevoke('Line 2');
    await clickRevoke(dialog);
    expect(await screen.findByText('The device was revoked.')).toBeTruthy();
    release(original);
    await waitFor(() => {
      expect(screen.getByRole('tab', { name: 'Inactive 1' })).toBeTruthy();
    });
    expect(screen.getByRole('tab', { name: 'Active 1' })).toBeTruthy();
  });

  it('#661 TC3 keeps the list and says it may be out of date when a read after a change fails', async () => {
    const listDevices = vi
      .fn<DeviceApi['listDevices']>()
      .mockResolvedValueOnce({
        ok: true,
        ['data']: [
          device(),
          device({ id: UNUSED_ID, locationLabel: 'Weighbridge', lastSeenAt: null }),
        ],
      })
      .mockResolvedValueOnce({ ok: false, failure: { code: 'AUTH-006', message: 'No access.' } });
    renderScreen(makeApi({ listDevices }));
    const enrol = await openEnrol();
    fireEvent.click(within(enrol).getByRole('button', { name: 'Cancel' }));
    expect(
      await screen.findByText('The list could not be refreshed, so it may be out of date.'),
    ).toBeTruthy();
    expect(screen.getByRole('tab', { name: 'Active 2' })).toBeTruthy();
  });

  it('#661 TC4 shows a field message from a refused revoke', async () => {
    const revokeDevice = vi.fn<DeviceApi['revokeDevice']>().mockResolvedValue({
      ok: false,
      failure: {
        code: 'WRITE-001',
        message: 'The request is not valid.',
        fields: [{ field: 'version', message: 'The version is out of date.' }],
      },
    });
    renderScreen(makeApi({ revokeDevice }));
    const dialog = await openRevoke('Line 2');
    await clickRevoke(dialog);
    expect(await within(dialog).findByText('The version is out of date.')).toBeTruthy();
  });

  it('#661 TC8 names the device in the question through the catalogue', async () => {
    renderScreen(makeApi());
    const dialog = await openRevoke('Line 2');
    expect(
      within(dialog).getByText(
        'Main branch, Line 2. It stops working at once. Anyone signed in on it is signed out.',
      ),
    ).toBeTruthy();
  });

  it('#661 TC9 puts focus on the screen content after a revoke, because the row that opened the dialog is gone', async () => {
    renderScreen(makeApi());
    await gridRow(ACTIVE_ID);
    const menu = screen.getByRole('button', { name: 'Row actions for Line 2' });
    menu.focus();
    fireEvent.click(menu);
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Revoke device' }));
    const dialog = await screen.findByRole('dialog');
    await clickRevoke(dialog);
    expect(await screen.findByText('The device was revoked.')).toBeTruthy();
    await finishClosing(dialog);
    await waitFor(() => {
      expect(document.activeElement?.getAttribute('tabindex')).toBe('-1');
    });
    expect(document.activeElement).not.toBe(document.body);
  });
});

describe('#661 the branch lookup', () => {
  it('#661 TC5 shows an alert with a retry when the branches do not load', async () => {
    const listPlaces = vi
      .fn<DeviceApi['listPlaces']>()
      .mockRejectedValueOnce(new Error('network'))
      .mockResolvedValueOnce({
        ok: true,
        ['data']: [
          { id: BRANCH_ID, code: 'B1', name: 'Main branch', companyId: 'c1', companyName: 'Co' },
        ],
      });
    renderScreen(makeApi({ listPlaces }));
    expect(await screen.findByText('The branches could not be loaded.')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    await waitFor(() => {
      expect(screen.queryByText('The branches could not be loaded.')).toBeNull();
    });
    expect(listPlaces).toHaveBeenCalledTimes(2);
    await waitFor(async () => {
      expect((await gridRow(ACTIVE_ID)).textContent).toContain('Main branch');
    });
  });

  it('#661 TC5 shows the alert when the lookup is refused', async () => {
    renderScreen(
      makeApi({
        listPlaces: vi.fn<DeviceApi['listPlaces']>().mockResolvedValue({
          ok: false,
          failure: { code: 'AUTH-006', message: 'No access.' },
        }),
      }),
    );
    expect(await screen.findByText('The branches could not be loaded.')).toBeTruthy();
  });
});
