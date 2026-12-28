// @vitest-environment jsdom
import { createElement } from 'react';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import axe from 'axe-core';
import { dockDoorErrors } from '@loomtiq/contracts';
import { newCommandId } from '@loomtiq/ui/form';
import { UiKitProvider } from '@loomtiq/ui/shell';
import { DockDoorScreen } from './dock-door-screen';
import { gateSampleIds } from './gate-sample';
import { MemoryGateApi } from './memory-gate-api';

afterEach(cleanup);

/** Three doors, with the sample vehicle on Dock 2. */
async function doorsApi(): Promise<MemoryGateApi> {
  const api = new MemoryGateApi({ withSampleVisit: true, withSampleDoors: true });
  await api.assignDockDoor({
    commandId: newCommandId(),
    businessDate: '2026-12-01',
    gateVisitId: gateSampleIds.visit,
    dockDoorId: gateSampleIds.dockDoorOther,
  });
  return api;
}

function renderDoors(api: MemoryGateApi, canSave = true, colorScheme: 'light' | 'dark' = 'light') {
  return render(
    createElement(UiKitProvider, {
      timeZone: 'UTC',
      colorScheme,
      children: createElement(DockDoorScreen, { api, canSave }),
    }),
  );
}

const doorTable = () => screen.findByRole('table', { name: 'Dock doors' });

async function openDrawer(button: string): Promise<HTMLElement> {
  await doorTable();
  fireEvent.click(screen.getByRole('button', { name: button }));
  return screen.findByRole('dialog');
}

function type(drawer: HTMLElement, name: RegExp, value: string) {
  fireEvent.change(within(drawer).getByRole('textbox', { name }), { target: { value } });
}

function save(drawer: HTMLElement) {
  fireEvent.click(within(drawer).getByRole('button', { name: /(Create|Save)$/ }));
}

describe('dock door screen', () => {
  it('#2024 TC1 lists every door, with the vehicle on its door', async () => {
    renderDoors(await doorsApi());

    const rows = within(await doorTable())
      .getAllByRole('row')
      .slice(1);
    expect(rows.map((row) => row.textContent)).toEqual([
      expect.stringContaining('DOCK-1'),
      expect.stringContaining('TRK-4471'),
      expect.stringContaining('DOCK-3'),
    ]);
  });

  it('#2024 TC2 adds a door and shows it in the list', async () => {
    const api = await doorsApi();
    renderDoors(api);
    const drawer = await openDrawer('Add door');
    type(drawer, /^Code/, 'DOCK-4');
    type(drawer, /^Name/, 'Dock 4');
    save(drawer);

    expect(await within(await doorTable()).findByText('DOCK-4')).not.toBeNull();
    expect((await api.dockDoors()).total).toBe(4);
  });

  it('#2024 TC3 shows on the code field that another door has the code', async () => {
    renderDoors(await doorsApi());
    const drawer = await openDrawer('Add door');
    type(drawer, /^Code/, 'dock-1');
    type(drawer, /^Name/, 'Another door');
    save(drawer);

    expect(
      await within(drawer).findAllByText(dockDoorErrors.dockDoorCodeTaken.message),
    ).toHaveLength(1);
    const code = within(drawer).getByRole('textbox', { name: /^Code/ });
    expect(code.getAttribute('aria-invalid')).toBe('true');
  });

  it('#2024 TC4 keeps a door in use while a vehicle is on it, and says why', async () => {
    const api = await doorsApi();
    renderDoors(api);
    const drawer = await openDrawer('Edit DOCK-2 Dock 2');
    fireEvent.click(within(drawer).getByRole('switch', { name: 'In use' }));
    save(drawer);

    expect(await within(drawer).findByText(dockDoorErrors.dockDoorInUse.message)).not.toBeNull();
    expect((await api.dockDoors({ status: 'active' })).total).toBe(3);
  });

  it('#2024 TC5 is read-only for a person who may not save', async () => {
    renderDoors(await doorsApi(), false);
    await doorTable();

    expect(screen.queryByRole('button', { name: /Add door|Edit/ })).toBeNull();
  });

  it('#2024 TC6 says that somebody else changed the door, and shows it as it is now', async () => {
    const api = await doorsApi();
    renderDoors(api);
    const drawer = await openDrawer('Edit DOCK-1 Dock 1');
    await api.saveDockDoor({
      commandId: newCommandId(),
      businessDate: '2026-12-01',
      dockDoorId: gateSampleIds.dockDoor,
      expectedVersion: 1,
      code: 'DOCK-1',
      name: 'North dock',
      status: 'active',
    });
    type(drawer, /^Name/, 'South dock');
    save(drawer);

    expect(
      await screen.findByText(/^Somebody else changed DOCK-1 Dock 1 meanwhile/),
    ).not.toBeNull();
    expect(await within(await doorTable()).findByText('North dock')).not.toBeNull();
  });

  it('#2024 TC7 sends the same save again after a lost answer', async () => {
    const api = await doorsApi();
    const saveDockDoor = vi
      .spyOn(api, 'saveDockDoor')
      .mockRejectedValueOnce(new TypeError('Failed to fetch'));
    renderDoors(api);
    const drawer = await openDrawer('Edit DOCK-1 Dock 1');
    type(drawer, /^Name/, 'North dock');
    save(drawer);
    await within(drawer).findByRole('alert');
    save(drawer);

    expect(await within(await doorTable()).findByText('North dock')).not.toBeNull();
    const [first, second] = saveDockDoor.mock.calls;
    expect(second).toEqual(first);
  });

  it('#2024 offers to try again when the doors cannot be read', async () => {
    const api = await doorsApi();
    vi.spyOn(api, 'dockDoors').mockRejectedValueOnce(new Error('offline'));
    renderDoors(api);
    fireEvent.click(await screen.findByRole('button', { name: /retry|try again/i }));

    expect(await doorTable()).not.toBeNull();
  });

  it('#2024 TC8 names the door in each row action, and says its status as text', async () => {
    const api = await doorsApi();
    await api.saveDockDoor({
      commandId: newCommandId(),
      businessDate: '2026-12-01',
      dockDoorId: gateSampleIds.dockDoor,
      expectedVersion: 1,
      code: 'DOCK-1',
      name: 'Dock 1',
      status: 'inactive',
    });
    renderDoors(api);

    const rows = within(await doorTable())
      .getAllByRole('row')
      .slice(1);
    const [first, second] = rows.map((row) => ({
      action: within(row).getByRole('button').getAttribute('aria-label'),
      words: row.textContent,
    }));
    expect(first?.action).toBe('Edit DOCK-1 Dock 1');
    expect(first?.words).toContain('Switched off');
    expect(second?.action).toBe('Edit DOCK-2 Dock 2');
    expect(second?.words).toContain('In use');
  });

  it('#2024 asks for a code and a name before anything is sent', async () => {
    const api = await doorsApi();
    const saveDockDoor = vi.spyOn(api, 'saveDockDoor');
    renderDoors(api);
    const drawer = await openDrawer('Add door');
    save(drawer);

    expect(await within(drawer).findByText('Enter a code.')).not.toBeNull();
    expect(within(drawer).getByText('Enter a name.')).not.toBeNull();
    expect(saveDockDoor).not.toHaveBeenCalled();
  });

  it('#2024 keeps the drawer open while a save has no answer yet', async () => {
    const api = await doorsApi();
    vi.spyOn(api, 'saveDockDoor').mockReturnValue(new Promise(() => undefined));
    renderDoors(api);
    const drawer = await openDrawer('Edit DOCK-1 Dock 1');
    type(drawer, /^Name/, 'North dock');
    save(drawer);
    fireEvent.click(within(drawer).getByRole('button', { name: 'Cancel' }));

    expect(within(drawer).getByRole('textbox', { name: /^Name/ })).toHaveProperty(
      'value',
      'North dock',
    );
  });

  it.each(['light', 'dark'] as const)('#2024 TC8 has no axe violations in %s', async (scheme) => {
    const { container } = renderDoors(await doorsApi(), true, scheme);
    await doorTable();
    const results = await axe.run(container, { resultTypes: ['violations'] });
    expect(results.violations).toEqual([]);
  });
});
