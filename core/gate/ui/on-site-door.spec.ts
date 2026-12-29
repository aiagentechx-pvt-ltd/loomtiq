// @vitest-environment jsdom
import { act, cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import axe from 'axe-core';
import { recordGateInSchema, type DockDoor } from '@loomtiq/contracts';
import { newCommandId } from '@loomtiq/ui/form';
import { gateSampleIds, heldReceiptChoice } from './gate-sample';
import { renderGateStops, typeInto } from './gate-screen-fixture';
import { MemoryGateApi } from './memory-gate-api';
import { WAITING_REFRESH_MS } from './use-refresh-while-visible';

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  localStorage.clear();
});

const dock2 = 'DOCK-2 Dock 2 (free)';

const newApi = () => new MemoryGateApi({ withSampleVisit: true, withSampleDoors: true });

const assignTo = (dockDoorId: string) => ({
  commandId: newCommandId(),
  businessDate: '2026-12-01',
  gateVisitId: gateSampleIds.visit,
  dockDoorId,
});

const gateInOn = (dockDoorId: string) =>
  recordGateInSchema.parse({
    commandId: newCommandId(),
    businessDate: '2026-12-01',
    vehicleRef: 'TRK-9001',
    driverName: 'Asha',
    expectedReceiptIds: [heldReceiptChoice.expectedReceiptId],
    dockDoorId,
  });

/** The gate screen with the doors as they are now, which it does not read again itself. */
async function renderDoors(
  api: MemoryGateApi,
  props: Partial<Parameters<typeof renderGateStops>[0]> = {},
  scheme: 'light' | 'dark' = 'light',
) {
  const { rows: dockDoors } = await api.dockDoors({ status: 'active' });
  const onRefreshDoors = vi.fn();
  const container = renderGateStops(
    {
      api,
      dockDoors,
      canAssignDoor: true,
      canHold: false,
      canTurnAway: false,
      onRefreshDoors,
      ...props,
    },
    scheme,
  );
  return { container, onRefreshDoors, row: await vehicleRow('TRK-4471') };
}

async function vehicleRow(vehicleRef: string): Promise<HTMLElement> {
  const row = (await screen.findByRole('button', { name: vehicleRef })).closest('tr');
  if (!row) throw new Error(`${vehicleRef} is not in a row of the vehicles on site`);
  return row;
}

/** Opens the select and gives the doors it offers. */
async function offeredDoors(select: HTMLElement): Promise<string[]> {
  fireEvent.mouseDown(select);
  await screen.findAllByRole('option');
  return screen
    .queryAllByTitle(/^DOCK-/)
    .filter((entry) => entry.closest('[role="combobox"]') === null)
    .map((entry) => entry.getAttribute('title') ?? '');
}

async function openDialog(row: HTMLElement, action: string): Promise<HTMLElement> {
  fireEvent.click(within(row).getByRole('button', { name: action }));
  return screen.findByRole('dialog', { name: action });
}

const dockField = (dialog: HTMLElement) => within(dialog).getByRole('combobox', { name: /^Dock/ });

async function chooseDoor(dialog: HTMLElement, title: string) {
  fireEvent.mouseDown(dockField(dialog));
  fireEvent.click(await screen.findByTitle(title));
}

function pressAssign(dialog: HTMLElement) {
  fireEvent.click(within(dialog).getByRole('button', { name: /Assign dock$/ }));
}

describe('the door of a vehicle on site', () => {
  it('#2025 TC1 says that a vehicle waits for a door, and offers to assign one', async () => {
    const { row } = await renderDoors(newApi());

    expect(within(row).getByText('Waiting for a door')).not.toBeNull();
    expect(within(row).getByRole('button', { name: 'Assign dock to TRK-4471' })).not.toBeNull();
  });

  it('#2025 TC2 shows the door of a vehicle, and does not offer it as a change', async () => {
    const api = newApi();
    await api.assignDockDoor(assignTo(gateSampleIds.dockDoor));
    const { row } = await renderDoors(api);
    expect(within(row).getByText('Dock DOCK-1')).not.toBeNull();

    const dialog = await openDialog(row, 'Change dock of TRK-4471');
    expect(await offeredDoors(dockField(dialog))).toEqual([dock2, 'DOCK-3 Dock 3 (free)']);
  });

  it('#2025 TC3 offers a waiting vehicle only the doors without a vehicle', async () => {
    const api = newApi();
    const onDoor: DockDoor['vehicleOnDoor'] = {
      gateVisitId: gateSampleIds.stop,
      vehicleRef: 'TRK-8000',
    };
    const { rows } = await api.dockDoors();
    const dockDoors = rows
      .slice(0, 2)
      .map((door) => (door.code === 'DOCK-1' ? { ...door, vehicleOnDoor: onDoor } : door));
    const { row } = await renderDoors(api, { dockDoors });

    const dialog = await openDialog(row, 'Assign dock to TRK-4471');
    expect(await offeredDoors(dockField(dialog))).toEqual([dock2]);
  });

  it('#2025 TC4 puts the vehicle on the chosen door, and asks for the doors again', async () => {
    const api = newApi();
    const { row, onRefreshDoors } = await renderDoors(api);
    const dialog = await openDialog(row, 'Assign dock to TRK-4471');
    await chooseDoor(dialog, dock2);
    pressAssign(dialog);

    expect(await within(row).findByText('Dock DOCK-2')).not.toBeNull();
    expect((await api.visit(gateSampleIds.visit))?.dockDoor?.id).toBe(gateSampleIds.dockDoorOther);
    expect(onRefreshDoors).toHaveBeenCalled();
  });

  it('#2025 TC5 says that the door was taken meanwhile, and asks for the doors again', async () => {
    const api = newApi();
    const { row, onRefreshDoors } = await renderDoors(api);
    const dialog = await openDialog(row, 'Assign dock to TRK-4471');
    await chooseDoor(dialog, dock2);
    const other = await api.recordGateIn(gateInOn(gateSampleIds.dockDoorOther));
    expect(other.ok).toBe(true);
    pressAssign(dialog);

    expect(
      await within(dialog).findByText(/^Dock DOCK-2 was given to another vehicle meanwhile/),
    ).not.toBeNull();
    expect(onRefreshDoors).toHaveBeenCalled();
    // The list was read again too, so the door is no longer offered.
    await vehicleRow('TRK-9001');
    expect(await offeredDoors(dockField(dialog))).not.toContain(dock2);
  });

  it('#2025 asks for a door before anything is sent', async () => {
    const api = newApi();
    const assignDockDoor = vi.spyOn(api, 'assignDockDoor');
    const { row } = await renderDoors(api);
    const dialog = await openDialog(row, 'Assign dock to TRK-4471');
    pressAssign(dialog);

    expect(await within(dialog).findByText('Choose a dock.')).not.toBeNull();
    expect(assignDockDoor).not.toHaveBeenCalled();
  });

  it('#2025 TC7 offers no action to a person who may not assign', async () => {
    const { row } = await renderDoors(newApi(), { canAssignDoor: false });

    expect(within(row).getByText('Waiting for a door')).not.toBeNull();
    expect(within(row).queryByRole('button', { name: /dock/i })).toBeNull();
  });

  it('#2025 TC8 sends the same assignment again after a lost answer', async () => {
    const api = newApi();
    const assignDockDoor = vi
      .spyOn(api, 'assignDockDoor')
      .mockRejectedValueOnce(new TypeError('Failed to fetch'));
    const { row } = await renderDoors(api);
    const dialog = await openDialog(row, 'Assign dock to TRK-4471');
    await chooseDoor(dialog, dock2);
    pressAssign(dialog);
    await within(dialog).findByRole('alert');
    pressAssign(dialog);

    expect(await within(row).findByText('Dock DOCK-2')).not.toBeNull();
    const [first, second] = assignDockDoor.mock.calls;
    expect(second).toEqual(first);
  });

  it('#2025 says nothing of a door while the branch has no doors', async () => {
    const { row } = await renderDoors(newApi(), { dockDoors: [] });

    expect(within(row).queryByText('Waiting for a door')).toBeNull();
    expect(within(row).getByText('Waiting')).not.toBeNull();
  });

  it('#2273 TC5 tells a person who only gives doors that the doors cannot be read, with a retry', async () => {
    const { container, onRefreshDoors } = await renderDoors(newApi(), {
      dockDoors: [],
      hasDoorsReadFailed: true,
      canRecordGateIn: false,
    });
    expect(screen.getByText(/^The dock doors could not be read/)).not.toBeNull();
    onRefreshDoors.mockClear();

    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(onRefreshDoors).toHaveBeenCalledTimes(1);
    const results = await axe.run(container, { resultTypes: ['violations'] });
    expect(results.violations).toEqual([]);
  });

  it('#2025 says once that a vehicle waits, and names its door next to the waiting figures', async () => {
    const api = newApi();
    const { row } = await renderDoors(api);
    expect(within(row).queryByText('Waiting')).toBeNull();
    cleanup();

    await api.assignDockDoor(assignTo(gateSampleIds.dockDoor));
    const withDoor = (await renderDoors(api)).row;
    expect(within(withDoor).getByText('Waiting')).not.toBeNull();
    expect(within(withDoor).getByText('Dock DOCK-1')).not.toBeNull();
  });

  it('#2025 TC9 names the vehicle on its action and gives it the keyboard focus', async () => {
    const { row } = await renderDoors(newApi());
    const action = within(row).getByRole('button', { name: 'Assign dock to TRK-4471' });
    action.focus();

    expect(document.activeElement).toBe(action);
    expect(row.textContent).toContain('Waiting for a door');
  });

  it('#2025 keeps the dialog and what it says when a refresh drops the vehicle from the list', async () => {
    const api = newApi();
    const { row } = await renderDoors(api);
    const dialog = await openDialog(row, 'Assign dock to TRK-4471');
    await chooseDoor(dialog, dock2);
    await api.recordGateIn(gateInOn(gateSampleIds.dockDoorOther));
    vi.spyOn(api, 'onSite').mockResolvedValue({ rows: [], nextPageToken: null, total: 0 });
    pressAssign(dialog);

    expect(await screen.findByText('No vehicles on site')).not.toBeNull();
    expect(within(dialog).getByText(/^Dock DOCK-2 was given to another vehicle/)).not.toBeNull();
  });

  it('#2025 asks for the doors again on the interval of the waiting figures', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const { onRefreshDoors } = await renderDoors(newApi());
    await act(() => vi.advanceTimersByTimeAsync(WAITING_REFRESH_MS));

    expect(onRefreshDoors).toHaveBeenCalledTimes(1);
  });

  it.each(['light', 'dark'] as const)('#2025 TC9 has no axe violations in %s', async (scheme) => {
    const { container } = await renderDoors(newApi(), { canRecordGateIn: true }, scheme);
    const results = await axe.run(container, { resultTypes: ['violations'] });
    expect(results.violations).toEqual([]);
  });
});

describe('the door at gate-in', () => {
  /** Types a gate-in of the receipt that is not on site. */
  async function startGateIn(api: MemoryGateApi) {
    const recordGateIn = vi.spyOn(api, 'recordGateIn');
    const view = await renderDoors(api, { canRecordGateIn: true });
    fireEvent.click(screen.getByRole('checkbox', { name: /ER-7702/ }));
    typeInto(/^Vehicle/, 'TRK-9001');
    typeInto(/^Driver name/, 'Asha');
    return { ...view, recordGateIn };
  }

  const pressGateIn = () => fireEvent.click(screen.getByRole('button', { name: /Gate in$/ }));

  async function chooseGateInDoor() {
    fireEvent.mouseDown(screen.getByRole('combobox', { name: 'Assign dock' }));
    fireEvent.click(await screen.findByTitle(dock2));
  }

  it('#2025 TC6 carries the chosen door, and the vehicle shows it', async () => {
    const { recordGateIn } = await startGateIn(newApi());
    await chooseGateInDoor();
    pressGateIn();

    expect(await within(await vehicleRow('TRK-9001')).findByText('Dock DOCK-2')).not.toBeNull();
    expect(recordGateIn).toHaveBeenCalledWith(
      expect.objectContaining({ dockDoorId: gateSampleIds.dockDoorOther }),
    );
  });

  it('#2025 TC6 carries no door when none was chosen', async () => {
    const { recordGateIn } = await startGateIn(newApi());
    pressGateIn();

    await vehicleRow('TRK-9001');
    expect(recordGateIn.mock.calls[0]?.[0]).not.toHaveProperty('dockDoorId');
  });

  it('#2025 says that the door was taken meanwhile, and keeps what was typed', async () => {
    const api = newApi();
    const { onRefreshDoors } = await startGateIn(api);
    await chooseGateInDoor();
    await api.assignDockDoor(assignTo(gateSampleIds.dockDoorOther));
    pressGateIn();

    expect(
      await screen.findByText(/^Dock DOCK-2 was given to another vehicle meanwhile/),
    ).not.toBeNull();
    expect(screen.getByRole<HTMLInputElement>('textbox', { name: /^Vehicle/ }).value).toBe(
      'TRK-9001',
    );
    expect(onRefreshDoors).toHaveBeenCalled();
  });

  it('#2025 shows the door of a gate-in without a known result, and sends it again', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const api = newApi();
    const record = api.recordGateIn.bind(api);
    const { container, recordGateIn } = await startGateIn(api);
    recordGateIn.mockImplementationOnce(async (command) => {
      await record(command);
      throw new TypeError('Failed to fetch');
    });
    await chooseGateInDoor();
    pressGateIn();
    await screen.findByRole('alert');
    await act(() => vi.advanceTimersByTimeAsync(WAITING_REFRESH_MS));
    await vehicleRow('TRK-9001');
    expect(within(container).getByTitle(dock2)).not.toBeNull();
    pressGateIn();

    await waitFor(() => expect(recordGateIn).toHaveBeenCalledTimes(2));
    expect(recordGateIn.mock.calls[1]).toEqual(recordGateIn.mock.calls[0]);
  });

  it('#2025 says that the chosen door was taken while the guard typed, and drops it', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const api = newApi();
    const { recordGateIn } = await startGateIn(api);
    await chooseGateInDoor();
    await api.assignDockDoor(assignTo(gateSampleIds.dockDoorOther));
    await act(() => vi.advanceTimersByTimeAsync(WAITING_REFRESH_MS));

    expect(
      await screen.findByText(
        'Dock DOCK-2 was given to another vehicle meanwhile. Choose another dock.',
      ),
    ).not.toBeNull();
    pressGateIn();
    await vehicleRow('TRK-9001');
    expect(recordGateIn.mock.calls[0]?.[0]).not.toHaveProperty('dockDoorId');
  });
});
