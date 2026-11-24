import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { vi } from 'vitest';
import type { AccessRequestItem } from '@loomtiq/contracts';
import { UiKitProvider } from '@loomtiq/ui/shell';
import {
  AccessRequestScreen,
  type AccessRequestApi,
  type AccessRequestResult,
} from '@loomtiq/access/ui';

const ROLE = '11111111-1111-4111-8111-111111111111';
const BRANCH = '22222222-2222-4222-8222-222222222222';

function request(overrides: Partial<AccessRequestItem> = {}): AccessRequestItem {
  return {
    id: 'req-1',
    status: 'open',
    employee: {
      code: 'E-1001',
      name: 'Asha Menon',
      designation: 'Accountant',
      companyId: 'c1',
      homeBranchId: BRANCH,
      status: 'active',
    },
    note: null,
    requestedBy: 'Ravi Workforce',
    requestedAt: '2026-11-20T09:30:00Z',
    ...overrides,
  };
}

type Fulfil = Awaited<ReturnType<AccessRequestApi['fulfil']>>;

function build(list: AccessRequestResult<AccessRequestItem[]>[], fulfil: Fulfil[] = []) {
  const listOpen = vi.fn<AccessRequestApi['listOpen']>();
  for (const result of list) {
    listOpen.mockResolvedValueOnce(result);
  }
  const fulfilFn = vi.fn<AccessRequestApi['fulfil']>();
  for (const result of fulfil) {
    fulfilFn.mockResolvedValueOnce(result);
  }
  return { api: { listOpen, fulfil: fulfilFn } satisfies AccessRequestApi, fulfilFn };
}

function renderScreen(api: AccessRequestApi) {
  return render(
    <UiKitProvider>
      <AccessRequestScreen
        api={api}
        roles={[{ value: ROLE, label: 'Accounts clerk' }]}
        branches={[{ value: BRANCH, label: 'Riverside plant' }]}
        companies={[]}
        units={[]}
      />
    </UiKitProvider>,
  );
}

/** Opens the dialog and fills it as a branch user. */
async function fillDialog() {
  fireEvent.click(await screen.findByRole('button', { name: 'Give access to Asha Menon' }));
  const dialog = await screen.findByRole('dialog');
  const pick = async (label: string, option: string) => {
    fireEvent.mouseDown(within(dialog).getByRole('combobox', { name: new RegExp(label) }));
    fireEvent.click(await screen.findByTitle(option));
  };
  await pick('User class', 'Branch (BR)');
  await pick('Role', 'Accounts clerk');
  await pick('Branch', 'Riverside plant');
  fireEvent.change(within(dialog).getByRole('textbox', { name: /Checked by/ }), {
    target: { value: 'Desk' },
  });
  await pick('How identity was checked', 'ID card seen');
  return dialog;
}

const ok = (data: AccessRequestItem[]): AccessRequestResult<AccessRequestItem[]> => ({
  ok: true,
  data,
});

describe('Access requests from Workforce', () => {
  it('lists the open requests, and says so when there are none', async () => {
    renderScreen(build([ok([request()])]).api);
    expect(await screen.findByText('Asha Menon')).toBeTruthy();
    expect(screen.getByText('E-1001')).toBeTruthy();
    expect(screen.getByText('Accountant')).toBeTruthy();
  });

  it('shows an empty state when nothing is open', async () => {
    renderScreen(build([ok([])]).api);
    expect(await screen.findByText('No open access requests.')).toBeTruthy();
  });

  it('shows an error with no rows, and Retry loads again', async () => {
    const { api } = build([
      { ok: false, failure: { code: 'AUTH-005', message: 'Missing permission.' } },
      ok([request()]),
    ]);
    renderScreen(api);
    expect(await screen.findByText(/Code AUTH-005/)).toBeTruthy();
    expect(screen.queryByText('Asha Menon')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByText('Asha Menon')).toBeTruthy();
  });

  it('will not offer access to an employee who is inactive in Workforce', async () => {
    const inactive = request({ employee: { ...request().employee, status: 'inactive' } });
    renderScreen(build([ok([inactive])]).api);
    expect(await screen.findByText('Inactive in Workforce')).toBeTruthy();
    const button = screen.getByRole('button', { name: 'Give access to Asha Menon' });
    expect(button.hasAttribute('disabled')).toBe(true);
  });

  it('gives access, sends the contract body, shows the password once and removes the row', async () => {
    const { api, fulfilFn } = build(
      [ok([request()])],
      [
        {
          ok: true,
          data: {
            data: {} as never,
            issued: { temporaryPassword: 'Tmp-Pass-123', expiresAt: '2026-11-23T09:30:00Z' },
          },
        },
      ],
    );
    renderScreen(api);
    const dialog = await fillDialog();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Give access' }));
    expect(await screen.findByText('Tmp-Pass-123')).toBeTruthy();
    const [id, body] = fulfilFn.mock.calls[0] ?? [];
    expect(id).toBe('req-1');
    expect(body).toMatchObject({
      userClass: 'BR',
      assignments: [{ level: 'branch', roleId: ROLE, branchId: BRANCH }],
      defaultBranchId: null,
      email: null,
      identityCheck: { checkedBy: 'Desk', method: 'id-card-seen' },
    });
    await waitFor(() => expect(screen.queryByText('Asha Menon')).toBeNull());
  });

  it('names the limit when the plan is full, and keeps the request open', async () => {
    const { api } = build(
      [ok([request()])],
      [
        {
          ok: false,
          failure: {
            code: 'ENT-001',
            message: 'Your plan allows 50 named-user.',
            kind: 'named-user',
            limit: 50,
            inUse: 50,
          },
        },
      ],
    );
    renderScreen(api);
    const dialog = await fillDialog();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Give access' }));
    expect(await screen.findByText(/allows 50 Named users, and 50 are in use/)).toBeTruthy();
    expect(screen.getByText('Asha Menon')).toBeTruthy();
  });

  it('says a suspended plan blocks new users', async () => {
    const { api } = build(
      [ok([request()])],
      [{ ok: false, failure: { code: 'ENT-002', message: 'Plan suspended.', kind: 'named-user' } }],
    );
    renderScreen(api);
    const dialog = await fillDialog();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Give access' }));
    expect(await screen.findByText(/plan is not active/)).toBeTruthy();
  });

  it('shows the field message when Workforce says the employee is inactive', async () => {
    const { api } = build(
      [ok([request()])],
      [
        {
          ok: false,
          failure: {
            code: 'WRITE-001',
            message: 'The request is not valid.',
            fields: [{ field: 'employee', message: 'The employee is not active in Workforce.' }],
          },
        },
      ],
    );
    renderScreen(api);
    const dialog = await fillDialog();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Give access' }));
    expect(await screen.findByText('The employee is not active in Workforce.')).toBeTruthy();
  });

  it('explains a repeated fulfil, which returns the user and no password', async () => {
    const { api } = build(
      [ok([request()])],
      [{ ok: true, data: { data: {} as never, issued: null } }],
    );
    renderScreen(api);
    const dialog = await fillDialog();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Give access' }));
    expect(await screen.findByText(/already has access/)).toBeTruthy();
    expect(screen.queryByText('Temporary password')).toBeNull();
  });

  it('keeps the confirm button off until the class, role, scope and identity check are filled', async () => {
    renderScreen(build([ok([request()])]).api);
    fireEvent.click(await screen.findByRole('button', { name: 'Give access to Asha Menon' }));
    const dialog = await screen.findByRole('dialog');
    const confirm = within(dialog).getByRole('button', { name: 'Give access' });
    expect(confirm.hasAttribute('disabled')).toBe(true);
  });
});
