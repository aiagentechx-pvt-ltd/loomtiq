import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { useState } from 'react';
import { afterEach, vi } from 'vitest';
import { UiKitProvider } from '@loomtiq/ui/shell';
import { RoleScreen, type PermissionChoice, type RoleAdminApi } from '@loomtiq/access/ui';
import type { RoleData } from '@loomtiq/contracts';

afterEach(cleanup);

const PLANT_ID = '11111111-1111-4111-8111-111111111111';
const STORES_ID = '22222222-2222-4222-8222-222222222222';
const RETIRED_ID = '33333333-3333-4333-8333-333333333333';

const editRoles = [{ module: 'access', menu: 'roles', actions: ['view', 'save', 'edit'] }];
const viewRoles = [{ module: 'access', menu: 'roles', actions: ['view'] }];
const saveRoles = [{ module: 'access', menu: 'roles', actions: ['view', 'save'] }];

function choice(
  module: string,
  moduleLabel: string,
  menu: string,
  menuLabel: string,
  group: PermissionChoice['group'],
  action: string,
): PermissionChoice {
  return {
    key: `${module}.${menu}.${action}`,
    label: `${action} ${menu}`,
    module,
    menu,
    action,
    group,
    moduleLabel,
    menuLabel,
  };
}

const catalogue: PermissionChoice[] = [
  ...['save', 'view', 'edit', 'print', 'export'].map((action) =>
    choice('workforce', 'People', 'employee', 'Employee', 'master', action),
  ),
  ...['save', 'view', 'edit', 'cancel', 'approve'].map((action) =>
    choice('workforce', 'People', 'separation', 'Separation', 'transaction', action),
  ),
  ...['view', 'print', 'export'].map((action) =>
    choice('workforce', 'People', 'headcount', 'Headcount', 'report', action),
  ),
  ...['view', 'save', 'edit'].map((action) =>
    choice('access', 'Administration', 'roles', 'Roles and permissions', 'setup', action),
  ),
];

function role(
  id: string,
  name: string,
  keys: string[],
  userCount: number,
  active = true,
): RoleData {
  return {
    id,
    code: name.toLowerCase().replace(/\s+/g, '-'),
    name,
    active,
    version: 3,
    updatedAt: '2026-10-26T03:44:00.000Z',
    permissionKeys: keys,
    userCount,
  };
}

const plant = role(
  PLANT_ID,
  'Plant manager',
  ['workforce.employee.view', 'workforce.separation.view', 'workforce.headcount.view'],
  6,
);
const stores = role(STORES_ID, 'Stores officer', ['workforce.employee.view'], 21);
const retired = role(RETIRED_ID, 'Old auditor', ['workforce.headcount.view'], 0, false);

function page(rows: RoleData[]) {
  return {
    ok: true as const,
    data: { rows, total: rows.length, activeCount: rows.length, inactiveCount: 0 },
  };
}

function api(overrides: Partial<RoleAdminApi> = {}): RoleAdminApi {
  const all = [plant, stores, retired];
  return {
    listRoles: vi.fn(async (query) =>
      page(all.filter((item) => item.active === (query.status === 'active'))),
    ),
    getRole: vi.fn(async (id) => {
      const found = all.find((item) => item.id === id);
      return found
        ? { ok: true as const, data: found }
        : { ok: false as const, failure: { code: 'WRITE-002', message: 'Not found.' } };
    }),
    listRolePeople: vi.fn(async () => ({
      ok: true as const,
      data: {
        total: 6,
        people: [
          { id: 'u1', displayName: 'Priya Nair', employeeCode: 'EMP-0101' },
          { id: 'u2', displayName: 'Suresh Patil', employeeCode: 'EMP-0102' },
          { id: 'u3', displayName: 'Anita Gaikwad', employeeCode: 'EMP-0103' },
        ],
      },
    })),
    listPermissions: vi.fn(async () => ({ ok: true as const, data: catalogue })),
    createRole: vi.fn(async (body) => ({
      ok: true as const,
      data: { ...plant, id: 'new-role', ...(body as object) },
    })),
    updateRole: vi.fn(async () => ({ ok: true as const, data: plant })),
    deactivateRole: vi.fn(async () => ({ ok: true as const, data: { ...plant, active: false } })),
    reactivateRole: vi.fn(async () => ({ ok: true as const, data: retired })),
    ...overrides,
  };
}

function renderScreen(
  roleApi: RoleAdminApi,
  grants: typeof editRoles,
  start: string | null = PLANT_ID,
) {
  const dirty = vi.fn();
  function Harness() {
    const [edit, setEdit] = useState(start);
    return (
      <UiKitProvider timeZone="Asia/Kolkata">
        <RoleScreen
          api={roleApi}
          grants={grants}
          edit={edit}
          onEdit={setEdit}
          onDirtyChange={dirty}
        />
      </UiKitProvider>
    );
  }
  render(<Harness />);
  return { dirty };
}

async function ready() {
  await screen.findByRole('heading', { name: 'Plant manager' });
  fireEvent.click(await screen.findByRole('tab', { name: 'People' }));
  await screen.findByRole('checkbox', { name: 'Employee, Save' });
}

function box(screenName: string, action: string, changed = false) {
  return screen.getByRole('checkbox', {
    name: `${screenName}, ${action}${changed ? ', changed, not saved' : ''}`,
  });
}

describe('role matrix screen', () => {
  it('lists the roles with their user counts, and the saved role is selected', async () => {
    renderScreen(api(), editRoles);
    await ready();
    const list = screen.getByRole('navigation', { name: 'Roles' });
    expect(within(list).getByRole('button', { name: /Plant manager.*6 users/ })).toHaveAttribute(
      'aria-current',
      'page',
    );
    expect(within(list).getByRole('button', { name: /Stores officer.*21 users/ })).toBeVisible();
    expect(within(list).getByRole('button', { name: /Old auditor.*0 users/ })).toBeVisible();
    expect(
      within(screen.getByRole('region', { name: 'Plant manager' })).getByText('6 users'),
    ).toBeVisible();
  });

  it('shows only the registered modules as tabs, and the menu line', async () => {
    renderScreen(api(), editRoles);
    await ready();
    const tabs = screen.getAllByRole('tab').map((tab) => tab.textContent);
    expect(tabs).toEqual(['Administration', 'People']);
    expect(screen.getByText('A screen with no box ticked is hidden from the menu.')).toBeVisible();
  });

  it('groups screens as Master, Transaction, Reports and marks report cells as not applying', async () => {
    renderScreen(api(), editRoles);
    await ready();
    const headings = screen
      .getAllByRole('rowheader')
      .filter((cell) => cell.getAttribute('scope') === 'rowgroup')
      .map((cell) => cell.textContent);
    expect(headings).toEqual(['Master', 'Transaction', 'Reports']);
    const columns = screen.getAllByRole('columnheader').map((cell) => cell.textContent);
    expect(columns).toEqual([
      'Screen',
      'Save',
      'View',
      'Edit',
      'Cancel',
      'Approve or reject',
      'Print',
      'Export',
    ]);
    for (const action of ['Save', 'Edit', 'Cancel', 'Approve or reject']) {
      expect(
        screen.getByRole('img', { name: `Headcount, ${action}: Does not apply` }),
      ).toBeVisible();
    }
    expect(screen.queryByRole('checkbox', { name: 'Headcount, Save' })).not.toBeInTheDocument();
    expect(box('Headcount', 'View')).toBeChecked();
  });

  it('marks a changed box, counts the unsaved changes, and clears them when undone', async () => {
    const { dirty } = renderScreen(api(), editRoles);
    await ready();
    expect(screen.queryByRole('status')).not.toBeInTheDocument();
    fireEvent.click(box('Separation', 'Approve or reject'));
    fireEvent.click(box('Headcount', 'Export'));
    expect(screen.getByRole('status')).toHaveTextContent('2 changes not saved');
    expect(box('Separation', 'Approve or reject', true)).toBeChecked();
    expect(box('Headcount', 'Export', true)).toBeChecked();
    expect(dirty).toHaveBeenLastCalledWith(true);
    fireEvent.click(box('Headcount', 'Export', true));
    expect(screen.getByRole('status')).toHaveTextContent('1 change not saved');
    fireEvent.click(box('Separation', 'Approve or reject', true));
    expect(screen.queryByRole('status')).not.toBeInTheDocument();
    expect(dirty).toHaveBeenLastCalledWith(false);
  });

  it('flags a screen with no box ticked as hidden from the menu', async () => {
    renderScreen(api(), editRoles);
    await ready();
    const row = screen.getByRole('row', { name: /Employee/ });
    expect(within(row).queryByText('Hidden from the menu')).not.toBeInTheDocument();
    fireEvent.click(box('Employee', 'View'));
    expect(
      within(screen.getByRole('row', { name: /Employee/ })).getByText('Hidden from the menu'),
    ).toBeVisible();
  });

  it('confirms before saving, listing each change and the people affected', async () => {
    const roleApi = api();
    renderScreen(roleApi, editRoles);
    await ready();
    fireEvent.click(box('Separation', 'Approve or reject'));
    fireEvent.click(box('Headcount', 'Export'));
    fireEvent.click(screen.getByRole('button', { name: 'Save changes' }));
    const dialog = await screen.findByRole('dialog', { name: 'Save 2 changes to Plant manager?' });
    await within(dialog).findByText(/This changes what 6 people can do/);
    expect(within(dialog).getByText(/Adds approve or reject/)).toBeInTheDocument();
    expect(within(dialog).getByText(/Adds export/)).toBeInTheDocument();
    expect(within(dialog).getByText('Priya Nair, EMP-0101')).toBeInTheDocument();
    expect(within(dialog).getByText('3 more')).toBeInTheDocument();
    expect(
      within(dialog).getByText(
        'Written to the audit log as a user access change, with the rights before and after.',
      ),
    ).toBeInTheDocument();
    expect(within(dialog).getByRole('button', { name: 'Keep editing' })).toBeInTheDocument();
    expect(roleApi.updateRole).not.toHaveBeenCalled();

    fireEvent.click(within(dialog).getByRole('button', { name: 'Save for 6 people' }));
    await waitFor(() => {
      expect(roleApi.updateRole).toHaveBeenCalledWith(PLANT_ID, {
        name: 'Plant manager',
        version: 3,
        permissionKeys: [
          'workforce.employee.view',
          'workforce.headcount.export',
          'workforce.headcount.view',
          'workforce.separation.view',
          'workforce.separation.approve',
        ].sort(),
      });
    });
  });

  it('joins several actions from the message catalogue', async () => {
    renderScreen(api(), editRoles);
    await ready();
    fireEvent.click(box('Employee', 'Save'));
    fireEvent.click(box('Employee', 'Edit'));
    fireEvent.click(box('Employee', 'Print'));
    fireEvent.click(screen.getByRole('button', { name: 'Save changes' }));
    const dialog = await screen.findByRole('dialog', { name: 'Save 3 changes to Plant manager?' });
    expect(within(dialog).getByText(/Adds save, edit and print/)).toBeInTheDocument();
  });

  it('holds the confirm button until the people are counted', async () => {
    let release: (value: Awaited<ReturnType<RoleAdminApi['listRolePeople']>>) => void = () =>
      undefined;
    const roleApi = api({
      listRolePeople: vi.fn(
        () =>
          new Promise<Awaited<ReturnType<RoleAdminApi['listRolePeople']>>>((resolve) => {
            release = resolve;
          }),
      ),
    });
    renderScreen(roleApi, editRoles);
    await ready();
    fireEvent.click(box('Employee', 'Edit'));
    fireEvent.click(screen.getByRole('button', { name: 'Save changes' }));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByRole('button', { name: 'Save changes' })).toBeDisabled();
    release({ ok: true, data: { total: 6, people: [] } });
    expect(await within(dialog).findByRole('button', { name: 'Save for 6 people' })).toBeEnabled();
  });

  it('still saves when the people list is refused, and says so', async () => {
    const roleApi = api({
      listRolePeople: vi.fn(async () => ({
        ok: false as const,
        failure: { code: 'AUTH-005', message: 'Missing permission access.users.view.' },
      })),
    });
    renderScreen(roleApi, editRoles);
    await ready();
    fireEvent.click(box('Employee', 'Edit'));
    fireEvent.click(screen.getByRole('button', { name: 'Save changes' }));
    const dialog = await screen.findByRole('dialog');
    expect(await within(dialog).findByText("You can't see who is affected.")).toBeInTheDocument();
    expect(within(dialog).queryByText(/Priya/)).not.toBeInTheDocument();
    fireEvent.click(await within(dialog).findByRole('button', { name: 'Save for 6 people' }));
    await waitFor(() => {
      expect(roleApi.updateRole).toHaveBeenCalled();
    });
  });

  it('still saves when the people list cannot be fetched', async () => {
    const roleApi = api({
      listRolePeople: vi.fn(() => Promise.reject(new TypeError('Failed to fetch'))),
    });
    renderScreen(roleApi, editRoles);
    await ready();
    fireEvent.click(box('Employee', 'Edit'));
    fireEvent.click(screen.getByRole('button', { name: 'Save changes' }));
    const dialog = await screen.findByRole('dialog');
    expect(await within(dialog).findByText("You can't see who is affected.")).toBeInTheDocument();
    fireEvent.click(await within(dialog).findByRole('button', { name: 'Save for 6 people' }));
    await waitFor(() => {
      expect(roleApi.updateRole).toHaveBeenCalled();
    });
  });

  it('names removals and uses the singular for one change', async () => {
    renderScreen(api(), editRoles);
    await ready();
    fireEvent.click(box('Headcount', 'View'));
    fireEvent.click(screen.getByRole('button', { name: 'Save changes' }));
    const dialog = await screen.findByRole('dialog', { name: 'Save 1 change to Plant manager?' });
    expect(within(dialog).getByText(/Removes view/)).toBeInTheDocument();
  });

  it('keeps the edits when the person chooses Keep editing', async () => {
    const roleApi = api();
    renderScreen(roleApi, editRoles);
    await ready();
    fireEvent.click(box('Separation', 'Approve or reject'));
    fireEvent.click(screen.getByRole('button', { name: 'Save changes' }));
    const dialog = await screen.findByRole('dialog');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Keep editing' }));
    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Save changes' })).toBeEnabled();
    });
    expect(roleApi.updateRole).not.toHaveBeenCalled();
    expect(box('Separation', 'Approve or reject', true)).toBeChecked();
  });

  it('shows the lock-out message when the save is refused', async () => {
    const lockOut = 'The tenant must keep an active user who can keep managing users.';
    renderScreen(
      api({
        updateRole: vi.fn(async () => ({
          ok: false as const,
          failure: {
            code: 'WRITE-001',
            message: 'The request is not valid.',
            fields: [{ field: 'permissionKeys', message: lockOut }],
          },
        })),
      }),
      editRoles,
    );
    await ready();
    fireEvent.click(box('Employee', 'View'));
    fireEvent.click(screen.getByRole('button', { name: 'Save changes' }));
    const dialog = await screen.findByRole('dialog');
    fireEvent.click(await within(dialog).findByRole('button', { name: /^Save for/ }));
    expect(await screen.findByRole('alert')).toHaveTextContent(lockOut);
  });

  it('offers a reload when someone else changed the role', async () => {
    renderScreen(
      api({
        updateRole: vi.fn(async () => ({
          ok: false as const,
          failure: {
            code: 'WRITE-003',
            message: 'Changed.',
            conflict: {
              version: 4,
              changedBy: { type: 'user' as const, displayName: 'Suresh Patil' },
              changedAt: '2026-10-26T05:00:00.000Z',
              server: {},
            },
          },
        })),
      }),
      editRoles,
    );
    await ready();
    fireEvent.click(box('Employee', 'Edit'));
    fireEvent.click(screen.getByRole('button', { name: 'Save changes' }));
    const dialog = await screen.findByRole('dialog');
    fireEvent.click(await within(dialog).findByRole('button', { name: /^Save for/ }));
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Suresh Patil changed this role while you were editing.',
    );
    expect(screen.getByRole('button', { name: 'Reload role' })).toBeVisible();
  });

  it('asks before leaving a role with unsaved changes', async () => {
    renderScreen(api(), editRoles);
    await ready();
    fireEvent.click(box('Employee', 'Edit'));
    fireEvent.click(screen.getByRole('button', { name: /Stores officer/ }));
    const guard = await screen.findByRole('dialog', { name: 'Unsaved changes' });
    fireEvent.click(within(guard).getByRole('button', { name: 'Discard' }));
    await screen.findByRole('heading', { name: 'Stores officer' });
    expect(screen.queryByRole('status')).not.toBeInTheDocument();
  });

  it('creates a role from scratch', async () => {
    const roleApi = api();
    renderScreen(roleApi, editRoles);
    await ready();
    fireEvent.click(screen.getByRole('button', { name: 'New role' }));
    fireEvent.change(await screen.findByRole('textbox', { name: 'Code' }), {
      target: { value: 'auditor' },
    });
    fireEvent.change(screen.getByRole('textbox', { name: 'Name' }), {
      target: { value: 'Auditor' },
    });
    fireEvent.click(await screen.findByRole('checkbox', { name: 'Headcount, View' }));
    fireEvent.click(screen.getByRole('button', { name: 'Create role' }));
    await waitFor(() => {
      expect(roleApi.createRole).toHaveBeenCalledWith({
        code: 'auditor',
        name: 'Auditor',
        permissionKeys: ['workforce.headcount.view'],
      });
    });
  });

  it('copies a role as a new role with its boxes ticked', async () => {
    const roleApi = api();
    renderScreen(roleApi, editRoles);
    await ready();
    fireEvent.click(screen.getByRole('button', { name: 'Copy as new role' }));
    expect(await screen.findByRole('textbox', { name: 'Code' })).toHaveValue('plant-manager-copy');
    expect(screen.getByRole('textbox', { name: 'Name' })).toHaveValue('Copy of Plant manager');
    expect(await screen.findByRole('checkbox', { name: /Separation, View/ })).toBeChecked();
    fireEvent.click(screen.getByRole('button', { name: 'Create role' }));
    await waitFor(() => {
      expect(roleApi.createRole).toHaveBeenCalledWith({
        code: 'plant-manager-copy',
        name: 'Copy of Plant manager',
        permissionKeys: ['workforce.employee.view', 'workforce.headcount.view', 'workforce.separation.view'],
      });
    });
  });

  it('deactivates a role after confirming, and reactivates an inactive one', async () => {
    const roleApi = api();
    renderScreen(roleApi, editRoles);
    await ready();
    fireEvent.click(screen.getByRole('button', { name: 'Deactivate role' }));
    const dialog = await screen.findByRole('dialog');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Deactivate role' }));
    await waitFor(() => {
      expect(roleApi.deactivateRole).toHaveBeenCalledWith(PLANT_ID, { version: 3 });
    });
    fireEvent.click(screen.getByRole('button', { name: /Old auditor/ }));
    fireEvent.click(await screen.findByRole('button', { name: 'Reactivate role' }));
    await waitFor(() => {
      expect(roleApi.reactivateRole).toHaveBeenCalledWith(RETIRED_ID, { version: 3 });
    });
  });

  it('shows a view-only grant as a read-only matrix', async () => {
    renderScreen(api(), viewRoles);
    await ready();
    for (const item of screen.getAllByRole('checkbox')) {
      expect(item).toBeDisabled();
    }
    for (const name of ['New role', 'Copy as new role', 'Save changes', 'Deactivate role']) {
      expect(screen.queryByRole('button', { name })).not.toBeInTheDocument();
    }
  });

  it('lets save create a role but not change one, and edit change but not create', async () => {
    renderScreen(api(), saveRoles);
    await ready();
    expect(screen.getByRole('button', { name: 'New role' })).toBeVisible();
    expect(screen.getByRole('button', { name: 'Copy as new role' })).toBeVisible();
    expect(screen.queryByRole('button', { name: 'Save changes' })).not.toBeInTheDocument();
    for (const item of screen.getAllByRole('checkbox')) {
      expect(item).toBeDisabled();
    }
    cleanup();
    renderScreen(api(), [{ module: 'access', menu: 'roles', actions: ['view', 'edit'] }]);
    await ready();
    expect(screen.queryByRole('button', { name: 'New role' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Copy as new role' })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Save changes' })).toBeDisabled();
    expect(box('Employee', 'Save')).toBeEnabled();
  });

  async function confirmedSave(roleApi: RoleAdminApi, attempt = 1) {
    fireEvent.click(screen.getByRole('button', { name: 'Save changes' }));
    await waitFor(() => {
      expect(roleApi.listRolePeople).toHaveBeenCalledTimes(attempt);
    });
    // A closed dialog lingers in the test DOM while it leaves and a reopened one starts hidden,
    // so take the newest confirm text rather than a button by its accessible name.
    const confirmTexts = await screen.findAllByText(/^Save for/);
    fireEvent.click(confirmTexts[confirmTexts.length - 1]);
  }

  function savedReply(saved: RoleData) {
    return { ok: true as const, ['data']: saved };
  }

  const approved = [...plant.permissionKeys, 'workforce.separation.approve'];

  it('PERF-F12 TC1 a permission save does not reload the roles', async () => {
    const saved = { ...plant, version: 4, permissionKeys: approved, userCount: 0 };
    const roleApi = api({ updateRole: vi.fn(async () => savedReply(saved)) });
    renderScreen(roleApi, editRoles);
    await ready();
    fireEvent.click(box('Separation', 'Approve or reject'));
    await confirmedSave(roleApi);
    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Save changes' })).toBeDisabled();
    });
    expect(roleApi.listRoles).toHaveBeenCalledTimes(2);
    const list = screen.getByRole('navigation', { name: 'Roles' });
    const names = within(list)
      .getAllByRole('button')
      .map((item) => item.textContent);
    expect(names).toEqual([
      expect.stringMatching(/Plant manager.*6 users/),
      expect.stringMatching(/Stores officer.*21 users/),
      expect.stringMatching(/Old auditor.*0 users/),
    ]);
  });

  it('PERF-F12 TC2 the next save sends the version the first save returned', async () => {
    const saved = { ...plant, version: 4, permissionKeys: approved };
    const updateRole = vi.fn(async () => savedReply(saved));
    const roleApi = api({ updateRole });
    renderScreen(roleApi, editRoles);
    await ready();
    fireEvent.click(box('Separation', 'Approve or reject'));
    await confirmedSave(roleApi);
    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Save changes' })).toBeDisabled();
    });
    fireEvent.click(box('Headcount', 'Export'));
    await confirmedSave(roleApi, 2);
    await waitFor(() => {
      expect(updateRole).toHaveBeenCalledTimes(2);
    });
    expect(updateRole).toHaveBeenLastCalledWith(PLANT_ID, expect.objectContaining({ version: 4 }));
  });

  it('PERF-F12 TC3 a conflict on save neither replaces nor reloads the roles', async () => {
    const roleApi = api({
      updateRole: vi.fn(async () => ({
        ok: false as const,
        failure: {
          code: 'WRITE-003',
          message: 'Changed.',
          conflict: {
            version: 4,
            changedBy: { type: 'user' as const, displayName: 'Suresh Patil' },
            changedAt: '2026-10-26T05:00:00.000Z',
            server: {},
          },
        },
      })),
    });
    renderScreen(roleApi, editRoles);
    await ready();
    fireEvent.click(box('Employee', 'Edit'));
    await confirmedSave(roleApi);
    await screen.findByRole('alert');
    expect(roleApi.listRoles).toHaveBeenCalledTimes(2);
    const list = screen.getByRole('navigation', { name: 'Roles' });
    expect(within(list).getByRole('button', { name: /Plant manager.*6 users/ })).toBeVisible();
  });

  it('PERF-F12 TC6 a save after a reload of a changed role reads the roles again', async () => {
    let changedElsewhere = false;
    const changed = { ...plant, active: false, version: 4 };
    const all = () => [changedElsewhere ? changed : plant, stores, retired];
    const conflict = {
      ok: false as const,
      failure: {
        code: 'WRITE-003',
        message: 'Changed.',
        conflict: {
          version: 4,
          changedBy: { type: 'user' as const, displayName: 'Suresh Patil' },
          changedAt: '2026-10-26T05:00:00.000Z',
          server: {},
        },
      },
    };
    const updateRole = vi
      .fn()
      .mockImplementationOnce(async () => {
        changedElsewhere = true;
        return conflict;
      })
      .mockImplementation(async () => savedReply({ ...changed, version: 5 }));
    const roleApi = api({
      updateRole,
      listRoles: vi.fn(async (query) =>
        page(all().filter((item) => item.active === (query.status === 'active'))),
      ),
      getRole: vi.fn(async (id) => {
        const found = all().find((item) => item.id === id);
        return found
          ? { ok: true as const, ['data']: found }
          : { ok: false as const, failure: { code: 'WRITE-002', message: 'Not found.' } };
      }),
    });
    renderScreen(roleApi, editRoles);
    await ready();
    fireEvent.click(box('Employee', 'Edit'));
    await confirmedSave(roleApi);
    fireEvent.click(await screen.findByRole('button', { name: 'Reload role' }));
    await waitFor(() => {
      expect(roleApi.getRole).toHaveBeenCalledTimes(2);
    });
    fireEvent.click(await screen.findByRole('checkbox', { name: 'Employee, Edit' }));
    await confirmedSave(roleApi, 2);
    await waitFor(() => {
      expect(roleApi.listRoles).toHaveBeenCalledTimes(4);
    });
    expect(updateRole).toHaveBeenLastCalledWith(PLANT_ID, expect.objectContaining({ version: 4 }));
    const inactive = await roleApi.listRoles({
      page: 1,
      pageSize: 100,
      sortField: 'name',
      sortDirection: 'asc',
      status: 'inactive',
    });
    expect(inactive.ok && inactive.data.rows.map((row) => row.id)).toContain(PLANT_ID);
  });

  it('PERF-F12 TC4 create, deactivate and reactivate read the roles again', async () => {
    const roleApi = api();
    renderScreen(roleApi, editRoles);
    await ready();
    fireEvent.click(screen.getByRole('button', { name: 'New role' }));
    fireEvent.change(await screen.findByRole('textbox', { name: 'Code' }), {
      target: { value: 'auditor' },
    });
    fireEvent.change(screen.getByRole('textbox', { name: 'Name' }), {
      target: { value: 'Auditor' },
    });
    fireEvent.click(await screen.findByRole('checkbox', { name: 'Headcount, View' }));
    fireEvent.click(screen.getByRole('button', { name: 'Create role' }));
    await waitFor(() => {
      expect(roleApi.listRoles).toHaveBeenCalledTimes(4);
    });
    fireEvent.click(await screen.findByRole('button', { name: /Plant manager/ }));
    fireEvent.click(await screen.findByRole('button', { name: 'Deactivate role' }));
    const dialog = await screen.findByRole('dialog');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Deactivate role' }));
    await waitFor(() => {
      expect(roleApi.listRoles).toHaveBeenCalledTimes(6);
    });
    fireEvent.click(screen.getByRole('button', { name: /Old auditor/ }));
    fireEvent.click(await screen.findByRole('button', { name: 'Reactivate role' }));
    await waitFor(() => {
      expect(roleApi.listRoles).toHaveBeenCalledTimes(8);
    });
  });

  it('PERF-F12 TC5 a saved role found in neither list reads the roles again', async () => {
    const others = [stores, retired];
    const roleApi = api({
      listRoles: vi.fn(async (query) =>
        page(others.filter((item) => item.active === (query.status === 'active'))),
      ),
    });
    renderScreen(roleApi, editRoles);
    await ready();
    fireEvent.click(box('Separation', 'Approve or reject'));
    await confirmedSave(roleApi);
    await waitFor(() => {
      expect(roleApi.listRoles).toHaveBeenCalledTimes(4);
    });
  });
});
