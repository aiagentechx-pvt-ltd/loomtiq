import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { useState } from 'react';
import { vi } from 'vitest';
import { UiKitProvider } from '@loomtiq/ui/shell';
import { UserScreen, type UserAdminApi } from '@loomtiq/access/ui';
import type { ResetPasswordInput, RoleData, UserData } from '@loomtiq/contracts';
import { allows, allowsScreen } from '../registry';
import type { MenuResponse } from '../../session/menu';

vi.mock('../../../../../../../platform/ui/src/grid/data-grid', () => ({
  DataGrid: ({
    rows,
    onSelectedChange,
  }: {
    rows?: Array<{
      id: string;
      displayName?: string;
      email?: string;
      code?: string;
      name?: string;
    }>;
    onSelectedChange?: (selected: unknown[]) => void;
  }) => {
    return (
      <div>
        {(rows ?? []).map((row) => (
          <div key={row.id}>
            <span>{row.displayName ?? row.name}</span>
            <span>{row.email ?? row.code}</span>
          </div>
        ))}
        <button type="button" onClick={() => onSelectedChange?.(rows ?? [])}>
          Select rows
        </button>
      </div>
    );
  },
}));

const LOCK_OUT = 'The tenant must keep an active user who can keep managing users.';
const ROLE_ID = '11111111-1111-4111-8111-111111111111';
const OTHER_ROLE_ID = '33333333-3333-4333-8333-333333333333';
const USER_ID = '22222222-2222-4222-8222-222222222222';
const INACTIVE_USER_ID = '44444444-4444-4444-8444-444444444444';

const ISSUED = { temporaryPassword: 'ABCD-EFGH-JKLM', expiresAt: '2026-11-22T10:00:00.000Z' };

const viewUsers = [{ module: 'access', menu: 'users', actions: ['view'] }];
const manageUsers = [{ module: 'access', menu: 'users', actions: ['view', 'save', 'edit'] }];

function role(id: string, name: string): RoleData {
  return {
    id,
    code: name.toLowerCase().replace(/\s+/g, '-'),
    name,
    active: true,
    version: 1,
    updatedAt: '2026-10-26T03:44:00.000Z',
    permissionKeys: ['access.users.view'],
  };
}

function user(id: string, name: string, active = true): UserData {
  return {
    id,
    employeeCode: `EMP-${id.slice(0, 4)}`,
    email: `${id.slice(0, 8)}@example.com`,
    displayName: name,
    active,
    version: 2,
    updatedAt: '2026-10-26T03:44:00.000Z',
    userClass: 'CO',
    defaultBranchId: null,
    accessState: active ? 'active' : 'inactive',
    lastSignInAt: null,
    employee: null,
    assignments: [
      {
        id: `assignment-${id}`,
        level: 'corporate',
        roleId: ROLE_ID,
        roleCode: 'planner',
        roleName: 'Planner',
        branchId: null,
        companyId: null,
        unitId: null,
        unitLevel: null,
        unitCode: null,
        unitName: null,
      },
    ],
  };
}

function page<T>(rows: T[], counts?: { activeCount: number; inactiveCount: number }) {
  return {
    ok: true as const,
    data: {
      rows,
      total: rows.length,
      activeCount: counts?.activeCount ?? rows.length,
      inactiveCount: counts?.inactiveCount ?? 0,
    },
  };
}

const RIVERSIDE = '55555555-5555-4555-8555-555555555551';
const OAKDALE = '55555555-5555-4555-8555-555555555552';
const NORTH = '66666666-6666-4666-8666-666666666661';
const METALS = '66666666-6666-4666-8666-666666666662';

const PLACES = [
  {
    id: RIVERSIDE,
    code: 'RIV',
    name: 'Riverside plant',
    companyId: NORTH,
    companyName: 'Northwind',
  },
  { id: OAKDALE, code: 'OAK', name: 'Oakdale mill', companyId: NORTH, companyName: 'Northwind' },
  {
    id: '55555555-5555-4555-8555-555555555553',
    code: 'LKS',
    name: 'Lakeside plant',
    companyId: METALS,
    companyName: 'Metals',
  },
];

function userApi(options?: {
  onDeactivate?: UserAdminApi['deactivateUser'];
  onUpdate?: UserAdminApi['updateUser'];
  onCreate?: UserAdminApi['createUser'];
  places?: UserAdminApi['listPlaces'];
  /** The open user's one assignment, in place of the corporate one. */
  assignment?: Partial<UserData['assignments'][number]>;
}): UserAdminApi {
  const base = user(USER_ID, 'Demo Admin');
  const first = base.assignments[0];
  const ada =
    options?.assignment && first
      ? { ...base, assignments: [{ ...first, ...options.assignment }] }
      : base;
  const grace = user(INACTIVE_USER_ID, 'Demo Reviewer', false);
  const active = [ada];
  const inactive = [grace];
  const roles = [role(ROLE_ID, 'Planner'), role(OTHER_ROLE_ID, 'Auditor')];
  return {
    listUsers: vi.fn(async (query) =>
      page(query.status === 'active' ? active : inactive, {
        activeCount: active.length,
        inactiveCount: inactive.length,
      }),
    ),
    getUser: vi.fn(async (id) => {
      const found = [...active, ...inactive].find((row) => row.id === id);
      return found
        ? { ok: true as const, data: found }
        : { ok: false as const, failure: { code: 'WRITE-002', message: 'Not found.' } };
    }),
    listRoles: vi.fn(async () => page(roles)),
    listPlaces: options?.places ?? vi.fn(async () => ({ ok: true as const, data: PLACES })),
    createUser:
      options?.onCreate ??
      vi.fn(async () => ({ ok: true as const, data: { user: ada, issued: ISSUED } })),
    resetPassword: vi.fn(async () => ({ ok: true as const, data: ISSUED })),
    inviteSupplierUser: vi.fn(async () => ({
      ok: false as const,
      failure: { code: 'WRITE-001', message: 'Not used here.' },
    })),
    updateUser: options?.onUpdate ?? vi.fn(async () => ({ ok: true as const, data: ada })),
    deactivateUser:
      options?.onDeactivate ??
      vi.fn(async () => ({ ok: true as const, data: { ...ada, active: false } })),
    reactivateUser: vi.fn(async () => ({ ok: true as const, data: { ...grace, active: true } })),
  };
}

function renderUsers(api: UserAdminApi, grants: typeof manageUsers, edit: string | null = null) {
  function Harness() {
    const [current, setCurrent] = useState(edit);
    return (
      <UiKitProvider timeZone="Asia/Kolkata">
        <UserScreen api={api} grants={grants} edit={current} onEdit={setCurrent} />
        <button type="button" onClick={() => setCurrent(edit)}>
          Open again
        </button>
        <button type="button" onClick={() => setCurrent(INACTIVE_USER_ID)}>
          Open the other user
        </button>
      </UiKitProvider>
    );
  }
  return render(<Harness />);
}

function menu(grants: MenuResponse['menus']): MenuResponse {
  return {
    user: { id: 'user-1', loginId: 'EMP-0001', tenantId: 'tenant-1' },
    activeBranchId: null,
    assignment: { level: 'corporate' },
    branches: [],
    menus: grants,
    accessExpiresAt: null,
  };
}

async function chooseRole(name: string) {
  fireEvent.mouseDown(screen.getByRole('combobox', { name: 'Role' }));
  fireEvent.click(await screen.findByTitle(name));
}

async function confirmSelection(action: 'Deactivate' | 'Reactivate') {
  fireEvent.click(screen.getByRole('button', { name: 'Select rows' }));
  const bulk = await waitFor(() => {
    const label = screen.getByText(/^\d+ selected$/);
    const bar = label.closest('.lq-bulk-bar');
    if (!bar) {
      throw new Error('bulk bar not ready');
    }
    return bar as HTMLElement;
  });
  fireEvent.click(within(bulk).getByRole('button', { name: action }));
  // Title names the action so a closed modal from the other action is not mistaken for this one.
  const title =
    action === 'Deactivate'
      ? await screen.findByText(/^Deactivate user /)
      : await screen.findByText(/^Reactivate user /);
  const dialog = title.closest('[role="dialog"]');
  if (!(dialog instanceof HTMLElement)) {
    throw new Error(`${action} dialog not found`);
  }
  const confirmBtn = within(dialog).getAllByText(action).at(-1);
  if (!confirmBtn) {
    throw new Error(`${action} control not found in dialog`);
  }
  fireEvent.click(confirmBtn);
}

describe('user admin screen', () => {
  it('lists users and sends the debounced search', async () => {
    const api = userApi();
    renderUsers(api, manageUsers);
    expect(await screen.findByText('Demo Admin')).toBeInTheDocument();
    fireEvent.change(screen.getByRole('textbox', { name: 'Search' }), { target: { value: 'ada' } });
    await waitFor(() => {
      expect(api.listUsers).toHaveBeenCalledWith(
        expect.objectContaining({
          search: 'ada',
          page: 1,
          status: 'active',
          sortField: 'name',
          sortDirection: 'asc',
        }),
      );
    });
  });

  async function fillIdentityCheck() {
    fireEvent.change(screen.getByRole('textbox', { name: /Checked by/ }), {
      target: { value: 'Desk Dev' },
    });
    fireEvent.mouseDown(screen.getByRole('combobox', { name: 'How identity was checked' }));
    fireEvent.click(await screen.findByTitle('ID card seen'));
  }

  it('creates a user with a role assignment and an identity check, with no password to type', async () => {
    const api = userApi();
    renderUsers(api, manageUsers);
    fireEvent.click(await screen.findByRole('button', { name: 'New user' }));
    fireEvent.change(screen.getByRole('textbox', { name: /Employee code/ }), {
      target: { value: 'EMP-0042' },
    });
    fireEvent.change(screen.getByRole('textbox', { name: /Email/ }), {
      target: { value: 'new.user@example.com' },
    });
    fireEvent.change(screen.getByRole('textbox', { name: /Name/ }), {
      target: { value: 'New User' },
    });
    expect(screen.queryByLabelText(/Password/)).toBeNull();
    await fillIdentityCheck();
    await chooseRole('Planner');
    fireEvent.click(screen.getByRole('button', { name: 'Create' }));
    await waitFor(() => {
      expect(api.createUser).toHaveBeenCalledWith(
        expect.objectContaining({
          employeeCode: 'EMP-0042',
          email: 'new.user@example.com',
          displayName: 'New User',
          identityCheck: expect.objectContaining({ checkedBy: 'Desk Dev', method: 'id-card-seen' }),
          assignments: [
            expect.objectContaining({
              level: 'corporate',
              roleId: ROLE_ID,
              branchId: null,
              companyId: null,
            }),
          ],
        }),
      );
    });
    expect(api.createUser).not.toHaveBeenCalledWith(
      expect.objectContaining({ password: expect.anything() }),
    );
  });

  it('shows the temporary password once, with a copy button and a warning', async () => {
    const writeText = vi.fn(async () => undefined);
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
    const api = userApi();
    renderUsers(api, manageUsers);
    fireEvent.click(await screen.findByRole('button', { name: 'New user' }));
    fireEvent.change(screen.getByRole('textbox', { name: /Employee code/ }), {
      target: { value: 'EMP-0042' },
    });
    fireEvent.change(screen.getByRole('textbox', { name: /Name/ }), {
      target: { value: 'New User' },
    });
    await fillIdentityCheck();
    await chooseRole('Planner');
    fireEvent.click(screen.getByRole('button', { name: 'Create' }));
    expect(await screen.findByText('ABCD-EFGH-JKLM')).toBeInTheDocument();
    expect(screen.getByText('Copy it now. It will not be shown again.')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Copy password' }));
    await waitFor(() => {
      expect(writeText).toHaveBeenCalledWith('ABCD-EFGH-JKLM');
    });
    expect(await screen.findByText('Copied')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Done' }));
    await waitFor(() => {
      expect(screen.queryByText('ABCD-EFGH-JKLM')).toBeNull();
    });
  });

  it('does not create a user without an identity check', async () => {
    const api = userApi();
    renderUsers(api, manageUsers);
    fireEvent.click(await screen.findByRole('button', { name: 'New user' }));
    fireEvent.change(screen.getByRole('textbox', { name: /Employee code/ }), {
      target: { value: 'EMP-0042' },
    });
    fireEvent.change(screen.getByRole('textbox', { name: /Name/ }), {
      target: { value: 'New User' },
    });
    await chooseRole('Planner');
    fireEvent.click(screen.getByRole('button', { name: 'Create' }));
    await waitFor(() => {
      expect(screen.getByRole('alert')).toBeInTheDocument();
    });
    expect(api.createUser).not.toHaveBeenCalled();
  });

  it('resets a password with an identity check and shows the new password once', async () => {
    const api = userApi();
    renderUsers(api, manageUsers, USER_ID);
    await screen.findByRole('textbox', { name: 'Name' });
    await fillIdentityCheck();
    fireEvent.click(screen.getByRole('button', { name: 'Issue temporary password' }));
    await waitFor(() => {
      expect(api.resetPassword).toHaveBeenCalledWith(USER_ID, {
        commandId: expect.any(String),
        identityCheck: expect.objectContaining({ checkedBy: 'Desk Dev', method: 'id-card-seen' }),
      });
    });
    expect(await screen.findByText('ABCD-EFGH-JKLM')).toBeInTheDocument();
  });

  it('#1027 TC4 keeps the temporary password open on Esc and an outside click, until Done', async () => {
    renderUsers(userApi(), manageUsers, USER_ID);
    await screen.findByRole('textbox', { name: 'Name' });
    await fillIdentityCheck();
    fireEvent.click(screen.getByRole('button', { name: 'Issue temporary password' }));
    const password = await screen.findByText('ABCD-EFGH-JKLM');
    const dialog = password.closest('[role="dialog"]');
    const outside = dialog?.parentElement;
    if (!(dialog instanceof HTMLElement) || !outside) {
      throw new Error('temporary password dialog not found');
    }

    fireEvent.keyDown(dialog, { key: 'Escape', keyCode: 27 });
    fireEvent.mouseDown(outside);
    fireEvent.mouseUp(outside);
    fireEvent.click(outside);
    expect(within(dialog).getByText('ABCD-EFGH-JKLM')).toBeInTheDocument();

    fireEvent.click(within(dialog).getByRole('button', { name: 'Done' }));
    await waitFor(() => {
      expect(screen.queryByText('ABCD-EFGH-JKLM')).toBeNull();
    });
  });

  /** Holds an answer back until the test lets it arrive. */
  function lateAnswer<T>(answer: T) {
    let arrive = () => {};
    const pending = new Promise<T>((resolve) => {
      arrive = () => resolve(answer);
    });
    return { pending, arrive: () => arrive() };
  }

  async function expectPasswordCloses() {
    expect(await screen.findByText('ABCD-EFGH-JKLM')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Done' }));
    await waitFor(() => {
      expect(screen.queryByText('ABCD-EFGH-JKLM')).toBeNull();
    });
  }

  it('#1027 TC5 closes a created password that arrives after the drawer was cancelled', async () => {
    const answer = lateAnswer({
      ok: true as const,
      ['data']: { user: user(USER_ID, 'New User'), issued: ISSUED },
    });
    const api = userApi({ onCreate: vi.fn(() => answer.pending) });
    renderUsers(api, manageUsers, 'new');
    fireEvent.change(await screen.findByRole('textbox', { name: /Employee code/ }), {
      target: { value: 'EMP-0042' },
    });
    fireEvent.change(screen.getByRole('textbox', { name: /Name/ }), {
      target: { value: 'New User' },
    });
    await fillIdentityCheck();
    await chooseRole('Planner');
    fireEvent.click(screen.getByRole('button', { name: 'Create' }));
    await waitFor(() => expect(api.createUser).toHaveBeenCalledOnce());
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Discard' }));
    answer.arrive();
    await expectPasswordCloses();
  });

  it('#1027 TC5 closes a reset password that arrives after the drawer was cancelled', async () => {
    const answer = lateAnswer({ ok: true as const, ['data']: ISSUED });
    const api = userApi();
    api.resetPassword = vi.fn(() => answer.pending);
    renderUsers(api, manageUsers, USER_ID);
    await screen.findByRole('textbox', { name: 'Name' });
    await fillIdentityCheck();
    fireEvent.click(screen.getByRole('button', { name: 'Issue temporary password' }));
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    answer.arrive();
    await expectPasswordCloses();
  });

  function pressIssue() {
    fireEvent.click(screen.getByRole('button', { name: 'Issue temporary password' }));
  }

  /** The bodies of the resets sent so far, in order. */
  function resetsSent(api: UserAdminApi) {
    return vi.mocked(api.resetPassword).mock.calls.map(([, body]) => body as ResetPasswordInput);
  }

  it('#1064 TC1 two fast presses send one command and show its password', async () => {
    const answer = lateAnswer({ ok: true as const, ['data']: ISSUED });
    const api = userApi();
    api.resetPassword = vi.fn(() => answer.pending);
    renderUsers(api, manageUsers, USER_ID);
    await screen.findByRole('textbox', { name: 'Name' });
    await fillIdentityCheck();
    pressIssue();
    pressIssue();
    answer.arrive();
    expect(await screen.findByText('ABCD-EFGH-JKLM')).toBeInTheDocument();
    expect(resetsSent(api)).toHaveLength(1);
  });

  it('#1064 TC1 a press after a lost answer sends the same command again', async () => {
    const api = userApi();
    api.resetPassword = vi
      .fn<UserAdminApi['resetPassword']>()
      .mockRejectedValueOnce(new TypeError('Failed to fetch'))
      .mockResolvedValueOnce({ ok: true, ['data']: null })
      .mockResolvedValueOnce({ ok: true, ['data']: ISSUED });
    renderUsers(api, manageUsers, USER_ID);
    await screen.findByRole('textbox', { name: 'Name' });
    await fillIdentityCheck();
    pressIssue();
    expect(await screen.findByText(/No password came back/)).toBeInTheDocument();
    pressIssue();
    expect(await screen.findByText(/may already have been issued/)).toBeInTheDocument();
    pressIssue();
    expect(await screen.findByText('ABCD-EFGH-JKLM')).toBeInTheDocument();

    const [lost, repeat, next] = resetsSent(api);
    expect(repeat).toEqual(lost);
    expect(next?.commandId).not.toBe(lost?.commandId);
  });

  it('#1064 TC4 a press after the record was closed on a lost answer is a new command', async () => {
    const api = userApi();
    api.resetPassword = vi
      .fn<UserAdminApi['resetPassword']>()
      .mockRejectedValueOnce(new TypeError('Failed to fetch'))
      .mockResolvedValueOnce({ ok: true, ['data']: ISSUED });
    renderUsers(api, manageUsers, USER_ID);
    await screen.findByRole('textbox', { name: 'Name' });
    await fillIdentityCheck();
    pressIssue();
    expect(await screen.findByText(/No password came back/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    fireEvent.click(screen.getByText('Open again'));
    await screen.findByRole('textbox', { name: 'Name' });
    expect(screen.queryByText(/No password came back/)).toBeNull();
    await fillIdentityCheck();
    pressIssue();
    expect(await screen.findByText('ABCD-EFGH-JKLM')).toBeInTheDocument();

    const [lost, next] = resetsSent(api);
    expect(next?.commandId).not.toBe(lost?.commandId);
  });

  const REFUSED = {
    ok: false as const,
    failure: { code: 'WRITE-001', message: 'The sign-in account was not found.' },
  };

  it('#1064 a press after a refusal sends the same command again', async () => {
    const api = userApi();
    api.resetPassword = vi.fn(async () => REFUSED);
    renderUsers(api, manageUsers, USER_ID);
    await screen.findByRole('textbox', { name: 'Name' });
    await fillIdentityCheck();
    pressIssue();
    await screen.findByText(REFUSED.failure.message);
    pressIssue();
    await waitFor(() => expect(resetsSent(api)).toHaveLength(2));
    const [refused, retry] = resetsSent(api);
    expect(retry).toEqual(refused);
  });

  it('#1064 a refusal that arrives after the record was closed is not shown on the next one', async () => {
    const answer = lateAnswer(REFUSED);
    const api = userApi();
    api.getUser = vi.fn(async (id) => ({ ok: true as const, ['data']: user(id, 'Demo Planner') }));
    api.resetPassword = vi.fn(() => answer.pending);
    renderUsers(api, manageUsers, USER_ID);
    await screen.findByRole('textbox', { name: 'Name' });
    await fillIdentityCheck();
    pressIssue();
    fireEvent.click(screen.getByText('Open the other user'));
    await waitFor(() => expect(api.getUser).toHaveBeenCalledWith(INACTIVE_USER_ID));
    answer.arrive();
    await act(async () => {
      await answer.pending;
    });
    expect(await screen.findByRole('textbox', { name: /Checked by/ })).toHaveValue('');
    expect(screen.queryByText(REFUSED.failure.message)).toBeNull();
  });

  it('#1064 says why a refused reset gave no password', async () => {
    const api = userApi();
    api.resetPassword = vi.fn(async () => REFUSED);
    renderUsers(api, manageUsers, USER_ID);
    await screen.findByRole('textbox', { name: 'Name' });
    await fillIdentityCheck();
    pressIssue();
    expect(await screen.findByText(REFUSED.failure.message)).toBeInTheDocument();
  });

  it('#1064 TC4 a press after the dialog is closed is a new command', async () => {
    const api = userApi();
    renderUsers(api, manageUsers, USER_ID);
    await screen.findByRole('textbox', { name: 'Name' });
    await fillIdentityCheck();
    pressIssue();
    await expectPasswordCloses();
    fireEvent.click(screen.getByText('Open again'));
    await screen.findByRole('textbox', { name: 'Name' });
    await fillIdentityCheck();
    pressIssue();
    await expectPasswordCloses();

    const [first, second] = resetsSent(api);
    expect(second?.commandId).toEqual(expect.any(String));
    expect(second?.commandId).not.toBe(first?.commandId);
  });

  it('saves an edited user and a changed role assignment', async () => {
    const api = userApi();
    renderUsers(api, manageUsers, USER_ID);
    const name = await screen.findByRole('textbox', { name: 'Name' });
    expect(name).toHaveValue('Demo Admin');
    await chooseRole('Auditor');
    fireEvent.change(name, { target: { value: 'Demo Editor' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => {
      expect(api.updateUser).toHaveBeenCalledWith(
        USER_ID,
        expect.objectContaining({
          email: '22222222@example.com',
          displayName: 'Demo Editor',
          version: 2,
          assignments: [expect.objectContaining({ roleId: OTHER_ROLE_ID, level: 'corporate' })],
        }),
      );
    });
  });

  it('picks a branch by name and saves its id', async () => {
    const api = userApi();
    renderUsers(api, manageUsers, USER_ID);
    await screen.findByRole('textbox', { name: 'Name' });
    fireEvent.mouseDown(screen.getByRole('combobox', { name: 'Scope 1' }));
    fireEvent.click(await screen.findByTitle('Branch'));
    fireEvent.mouseDown(await screen.findByRole('combobox', { name: 'Branch 1' }));
    fireEvent.click(await screen.findByTitle('Riverside plant · RIV'));
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => {
      expect(api.updateUser).toHaveBeenCalledWith(
        USER_ID,
        expect.objectContaining({
          assignments: [
            expect.objectContaining({ level: 'branch', branchId: RIVERSIDE, companyId: null }),
          ],
        }),
      );
    });
  });

  it('offers each company once, by name', async () => {
    renderUsers(userApi(), manageUsers, USER_ID);
    await screen.findByRole('textbox', { name: 'Name' });
    fireEvent.mouseDown(screen.getByRole('combobox', { name: 'Scope 1' }));
    fireEvent.click(await screen.findByTitle('Company'));
    fireEvent.mouseDown(await screen.findByRole('combobox', { name: 'Company 1' }));
    expect(await screen.findAllByTitle('Northwind')).toHaveLength(1);
    expect(screen.getAllByTitle('Metals')).toHaveLength(1);
  });

  it('shows a saved branch the list does not hold by its id', async () => {
    const old = '77777777-7777-4777-8777-777777777777';
    renderUsers(userApi({ assignment: { level: 'branch', branchId: old } }), manageUsers, USER_ID);
    expect(await screen.findByRole('combobox', { name: 'Branch 1' })).toBeInTheDocument();
    expect(screen.getByTitle(old)).toBeInTheDocument();
  });

  it('takes a typed branch id when the branches do not load', async () => {
    renderUsers(
      userApi({
        places: vi.fn(async () => ({
          ok: false as const,
          failure: { code: 'AUTH-005', message: 'No access.' },
        })),
        assignment: { level: 'branch', branchId: RIVERSIDE },
      }),
      manageUsers,
      USER_ID,
    );
    expect(await screen.findByRole('textbox', { name: 'Branch 1' })).toHaveValue(RIVERSIDE);
  });

  it('deactivates and reactivates a user', async () => {
    const api = userApi();
    renderUsers(api, manageUsers);
    expect(await screen.findByText('Demo Admin')).toBeInTheDocument();
    await confirmSelection('Deactivate');
    await waitFor(() => {
      expect(api.deactivateUser).toHaveBeenCalledWith(USER_ID, { version: 2 });
    });

    fireEvent.click(screen.getByRole('tab', { name: /Inactive/ }));
    expect(await screen.findByText('Demo Reviewer')).toBeInTheDocument();
    await confirmSelection('Reactivate');
    await waitFor(() => {
      expect(api.reactivateUser).toHaveBeenCalledWith(INACTIVE_USER_ID, { version: 2 });
    });
  });

  it('shows the lock-out WRITE-001 message when deactivation would remove the last manager', async () => {
    const api = userApi({
      onDeactivate: vi.fn(async () => ({
        ok: false as const,
        failure: {
          code: 'WRITE-001',
          message: 'The request is not valid.',
          fields: [{ field: 'active', message: LOCK_OUT }],
        },
      })),
    });
    renderUsers(api, manageUsers);
    expect(await screen.findByText('Demo Admin')).toBeInTheDocument();
    await confirmSelection('Deactivate');
    expect(await screen.findByRole('alert')).toHaveTextContent(LOCK_OUT);
  });

  it('shows AUTH-010 when the directory rejects an inactive user', async () => {
    const api = userApi({
      onUpdate: vi.fn(async () => ({
        ok: false as const,
        failure: { code: 'AUTH-010', message: 'This user is inactive.' },
      })),
    });
    renderUsers(api, manageUsers, USER_ID);
    fireEvent.click(await screen.findByRole('button', { name: 'Save' }));
    const notices = await screen.findAllByText('This user is inactive. Code AUTH-010');
    expect(notices.length).toBeGreaterThan(0);
  });

  it('titles the edit drawer with the person and their employee code', async () => {
    renderUsers(userApi(), manageUsers, USER_ID);
    expect(
      await screen.findByRole('dialog', { name: 'Demo Admin Employee code EMP-2222' }),
    ).toBeInTheDocument();
    // Initials sit beside the name in the list and the title, hidden from screen readers.
    const initials = screen.getAllByText('DA');
    expect(initials.length).toBeGreaterThan(0);
    for (const mark of initials) {
      expect(mark).toHaveAttribute('aria-hidden', 'true');
    }
    expect(screen.queryByText('Edit record')).not.toBeInTheDocument();
  });

  it('titles the create drawer New user', async () => {
    renderUsers(userApi(), manageUsers, 'new');
    expect(await screen.findByRole('dialog', { name: 'New user' })).toBeInTheDocument();
    expect(screen.queryByText('New record')).not.toBeInTheDocument();
  });

  it('keeps a view-only grant from creating, saving, or deactivating', async () => {
    const api = userApi();
    renderUsers(api, viewUsers, USER_ID);
    expect(await screen.findByText('You can view this record.')).toBeInTheDocument();
    // The name shows in the list row and, with the employee code, as the drawer's title.
    expect(await screen.findAllByText('Demo Admin')).toHaveLength(2);
    expect(screen.queryByRole('button', { name: 'New user' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Save' })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Select rows' }));
    expect(screen.queryByRole('button', { name: 'Deactivate' })).not.toBeInTheDocument();
  });
});

describe('administration permission gating', () => {
  it('opens the user and role nav for any action, and each action only for its own key', () => {
    const viewers = menu([
      { module: 'access', menu: 'users', actions: ['view'] },
      { module: 'access', menu: 'roles', actions: ['view'] },
    ]);
    const editors = menu([
      { module: 'access', menu: 'users', actions: ['view', 'save', 'edit'] },
      { module: 'access', menu: 'roles', actions: ['view', 'save', 'edit'] },
    ]);
    const saveOnly = menu([{ module: 'access', menu: 'users', actions: ['save'] }]);
    expect(allows(null, 'access.users.view')).toBe(false);
    expect(allows(viewers, 'access.users.view')).toBe(true);
    expect(allows(viewers, 'access.roles.view')).toBe(true);
    for (const key of ['save', 'edit']) {
      expect(allows(viewers, `access.users.${key}`)).toBe(false);
      expect(allows(viewers, `access.roles.${key}`)).toBe(false);
      expect(allows(editors, `access.users.${key}`)).toBe(true);
      expect(allows(editors, `access.roles.${key}`)).toBe(true);
    }
    expect(allows(saveOnly, 'access.users.view')).toBe(false);
    expect(allowsScreen(saveOnly, 'access.users.view')).toBe(true);
    expect(allowsScreen(saveOnly, 'access.roles.view')).toBe(false);
  });
});

describe('PERF-F13 swap a saved user into the list', () => {
  const SAVED_EMAIL = 'saved.user@example.com';

  function savedAs(patch: Partial<UserData>) {
    const saved = { ...user(USER_ID, 'Demo Admin'), version: 3, ...patch };
    return { onUpdate: vi.fn(async () => ({ ok: true as const, ['data']: saved })) };
  }

  /** Opens the user, waits for the first list read, edits the email and presses Save. */
  async function saveEmail(api: UserAdminApi) {
    renderUsers(api, manageUsers, USER_ID);
    const email = await screen.findByRole('textbox', { name: /Email/ });
    await waitFor(() => {
      expect(api.listUsers).toHaveBeenCalledTimes(1);
    });
    fireEvent.change(email, { target: { value: SAVED_EMAIL } });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => {
      expect(api.updateUser).toHaveBeenCalledTimes(1);
    });
  }

  it('PERF-F13 TC2 a user save does not reload the list', async () => {
    const { onUpdate } = savedAs({ email: SAVED_EMAIL });
    const api = userApi({ onUpdate });
    await saveEmail(api);
    expect(await screen.findByText(SAVED_EMAIL)).toBeInTheDocument();
    expect(api.listUsers).toHaveBeenCalledTimes(1);
  });

  it('PERF-F13 TC3 a changed display name reads the list again', async () => {
    const { onUpdate } = savedAs({ email: SAVED_EMAIL, displayName: 'Another Name' });
    const api = userApi({ onUpdate });
    await saveEmail(api);
    await waitFor(() => {
      expect(api.listUsers).toHaveBeenCalledTimes(2);
    });
  });

  it('PERF-F13 TC4 an active search reads the list again', async () => {
    const { onUpdate } = savedAs({ email: SAVED_EMAIL });
    const api = userApi({ onUpdate });
    renderUsers(api, manageUsers, USER_ID);
    const email = await screen.findByRole('textbox', { name: /Email/ });
    await waitFor(() => {
      expect(api.listUsers).toHaveBeenCalledTimes(1);
    });
    fireEvent.change(screen.getByRole('textbox', { name: 'Search' }), { target: { value: 'ada' } });
    await waitFor(() => {
      expect(api.listUsers).toHaveBeenCalledWith(expect.objectContaining({ search: 'ada' }));
    });
    const before = vi.mocked(api.listUsers).mock.calls.length;
    fireEvent.change(email, { target: { value: SAVED_EMAIL } });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => {
      expect(api.listUsers).toHaveBeenCalledTimes(before + 1);
    });
  });

  it('PERF-F13 TC5 a created user reads the list again', async () => {
    const created = userApi();
    renderUsers(created, manageUsers);
    await waitFor(() => {
      expect(created.listUsers).toHaveBeenCalledTimes(1);
    });
    fireEvent.click(await screen.findByRole('button', { name: 'New user' }));
    fireEvent.change(screen.getByRole('textbox', { name: /Employee code/ }), {
      target: { value: 'EMP-0042' },
    });
    fireEvent.change(screen.getByRole('textbox', { name: /Name/ }), {
      target: { value: 'New User' },
    });
    fireEvent.change(screen.getByRole('textbox', { name: /Checked by/ }), {
      target: { value: 'Desk Dev' },
    });
    fireEvent.mouseDown(screen.getByRole('combobox', { name: 'How identity was checked' }));
    fireEvent.click(await screen.findByTitle('ID card seen'));
    await chooseRole('Planner');
    fireEvent.click(screen.getByRole('button', { name: 'Create' }));
    await waitFor(() => {
      expect(created.listUsers).toHaveBeenCalledTimes(2);
    });
  });

  it('PERF-F13 TC5 deactivate and reactivate read the list again', async () => {
    const api = userApi();
    renderUsers(api, manageUsers);
    expect(await screen.findByText('Demo Admin')).toBeInTheDocument();
    await confirmSelection('Deactivate');
    await waitFor(() => {
      expect(api.listUsers).toHaveBeenCalledTimes(2);
    });
    fireEvent.click(screen.getByRole('tab', { name: /Inactive/ }));
    expect(await screen.findByText('Demo Reviewer')).toBeInTheDocument();
    const before = vi.mocked(api.listUsers).mock.calls.length;
    await confirmSelection('Reactivate');
    await waitFor(() => {
      expect(api.listUsers).toHaveBeenCalledTimes(before + 1);
    });
  });

  it('PERF-F13 TC6 a refused save neither swaps the row nor reads the list again', async () => {
    const failure = { code: 'WRITE-001', message: 'The request is not valid.' };
    const api = userApi({ onUpdate: vi.fn(async () => ({ ok: false as const, failure })) });
    await saveEmail(api);
    expect(await screen.findByRole('alert')).toBeInTheDocument();
    expect(screen.queryByText(SAVED_EMAIL)).not.toBeInTheDocument();
    expect(api.listUsers).toHaveBeenCalledTimes(1);
  });

  it('PERF-F13 TC6 a conflict neither swaps the row nor reads the list again', async () => {
    const failure = {
      code: 'WRITE-003',
      message: 'Changed by someone else.',
      conflict: {
        version: 3,
        server: { ...user(USER_ID, 'Demo Admin'), version: 3, email: 'other@example.com' },
        changedBy: { type: 'user' as const, displayName: 'Suresh Patil' },
        changedAt: '2026-10-26T05:00:00.000Z',
      },
    };
    const api = userApi({ onUpdate: vi.fn(async () => ({ ok: false as const, failure })) });
    await saveEmail(api);
    expect(await screen.findByText(/Updated by Suresh Patil/)).toBeInTheDocument();
    expect(screen.getByText('22222222@example.com')).toBeInTheDocument();
    expect(api.listUsers).toHaveBeenCalledTimes(1);
  });

  describe('#698 the save-conflict view', () => {
    const conflicting = {
      code: 'WRITE-003',
      message: 'Changed by someone else.',
      conflict: {
        version: 3,
        server: { ...user(USER_ID, 'Demo Admin'), version: 3, email: 'other@example.com' },
        changedBy: { type: 'user' as const, displayName: 'Suresh Patil' },
        changedAt: '2026-10-26T05:00:00.000Z',
      },
    };

    function conflictingApi() {
      return userApi({
        onUpdate: vi.fn(async () => ({ ok: false as const, failure: conflicting })),
      });
    }

    it('#698 TC1 a conflict names who changed the user and the fields you edited', async () => {
      const api = conflictingApi();
      await saveEmail(api);
      expect(await screen.findByText(/Updated by Suresh Patil/)).toBeInTheDocument();
      const edits = screen.getByRole('complementary', { name: 'Your edits' });
      expect(within(edits).getByText('Email')).toBeInTheDocument();
      expect(within(edits).getByText(SAVED_EMAIL)).toBeInTheDocument();
    });

    it('#698 TC2 the conflict view stays and the user is not read again', async () => {
      const api = conflictingApi();
      await saveEmail(api);
      expect(await screen.findByText(/Updated by Suresh Patil/)).toBeInTheDocument();
      expect(screen.getAllByRole('button', { name: 'Save again' }).length).toBeGreaterThan(0);
      expect(api.getUser).toHaveBeenCalledTimes(1);
    });

    it('#698 TC3 discarding the conflict reads the user again', async () => {
      const api = conflictingApi();
      await saveEmail(api);
      expect(await screen.findByText(/Updated by Suresh Patil/)).toBeInTheDocument();
      fireEvent.click(screen.getAllByRole('button', { name: 'Close' }).at(-1) as HTMLElement);
      fireEvent.click(await screen.findByRole('button', { name: 'Discard' }));
      await waitFor(() => {
        expect(api.getUser).toHaveBeenCalledTimes(2);
      });
      await waitFor(() => {
        expect(screen.queryByText(/Updated by Suresh Patil/)).not.toBeInTheDocument();
      });
    });

    it('#698 TC4 a refused Save again keeps the conflict view and the re-applied value', async () => {
      const refused = {
        code: 'WRITE-001',
        message: 'The request is not valid.',
        fields: [{ field: 'email', message: 'This email is already used.' }],
      };
      const onUpdate = vi
        .fn<UserAdminApi['updateUser']>()
        .mockResolvedValueOnce({ ok: false, failure: conflicting })
        .mockResolvedValue({ ok: false, failure: refused });
      const api = userApi({ onUpdate });
      await saveEmail(api);
      expect(await screen.findByText(/Updated by Suresh Patil/)).toBeInTheDocument();
      fireEvent.click(screen.getByRole('button', { name: 'Re-apply all' }));
      fireEvent.click(screen.getAllByRole('button', { name: 'Save again' })[0] as HTMLElement);
      await waitFor(() => {
        expect(api.updateUser).toHaveBeenCalledTimes(2);
      });
      expect((await screen.findAllByText('This email is already used.')).length).toBeGreaterThan(0);
      expect(screen.getByText(/Updated by Suresh Patil/)).toBeInTheDocument();
      expect(screen.getByRole('textbox', { name: /Email/ })).toHaveValue(SAVED_EMAIL);
    });

    it('#698 TC5 discarding a conflict while leaving the page lets the navigation go ahead', async () => {
      const api = conflictingApi();
      const onLeavingLeave = vi.fn();
      function Harness({ leaving }: { leaving: boolean }) {
        return (
          <UiKitProvider timeZone="Asia/Kolkata">
            <UserScreen
              api={api}
              grants={manageUsers}
              edit={USER_ID}
              onEdit={vi.fn()}
              leaving={leaving}
              onLeavingLeave={onLeavingLeave}
            />
          </UiKitProvider>
        );
      }
      const { rerender } = render(<Harness leaving={false} />);
      const email = await screen.findByRole('textbox', { name: /Email/ });
      fireEvent.change(email, { target: { value: SAVED_EMAIL } });
      fireEvent.click(screen.getByRole('button', { name: 'Save' }));
      expect(await screen.findByText(/Updated by Suresh Patil/)).toBeInTheDocument();
      rerender(<Harness leaving />);
      fireEvent.click(await screen.findByRole('button', { name: 'Discard' }));
      await waitFor(() => {
        expect(onLeavingLeave).toHaveBeenCalledTimes(1);
      });
      expect(api.getUser).toHaveBeenCalledTimes(1);
    });
  });
});
