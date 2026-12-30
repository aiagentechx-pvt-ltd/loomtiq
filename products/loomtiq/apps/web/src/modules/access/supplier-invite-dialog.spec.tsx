import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import axe from 'axe-core';
import { vi } from 'vitest';
import { UiKitProvider } from '@loomtiq/ui/shell';
import { SupplierInviteDialog, type SupplierInviteApi } from '@loomtiq/access/ui';
import { supplierUserErrors } from '@loomtiq/contracts';

const SUPPLIER_ID = '77777777-7777-4777-8777-777777777771';
const ROLE_ID = '11111111-1111-4111-8111-111111111111';
const ALPHA = '55555555-5555-4555-8555-555555555551';
const BETA = '55555555-5555-4555-8555-555555555552';
const USER_ID = '22222222-2222-4222-8222-222222222222';
const COMMAND_ID = '0199b2a0-7c31-7abc-8def-000000000001';
const SUPPLIERS = [{ id: SUPPLIER_ID, code: 'SUP-0001', name: 'First Supplier' }];
const PASSWORD = 'k7Pq-4mXw-Zt92';
const BRANCHES = 'Branches the supplier delivers to';

function inviteApi(invite: SupplierInviteApi['inviteSupplierUser']): SupplierInviteApi {
  return {
    inviteSupplierUser: invite,
    resetPassword: vi.fn(async () => ({ ok: true as const, ['data']: null })),
    listRoles: vi.fn(async () => ({
      ok: true as const,
      ['data']: {
        rows: [
          {
            id: ROLE_ID,
            code: 'supplier-portal',
            name: 'Supplier portal',
            active: true,
            version: 1,
            updatedAt: '2026-10-26T03:44:00.000Z',
            permissionKeys: [],
          },
        ],
        total: 1,
        activeCount: 1,
        inactiveCount: 0,
      },
    })),
    listPlaces: vi.fn(async () => ({
      ok: true as const,
      ['data']: [
        { id: ALPHA, code: 'ALP', name: 'Branch Alpha', companyId: 'c', companyName: 'North' },
        { id: BETA, code: 'BET', name: 'Branch Beta', companyId: 'c', companyName: 'North' },
      ],
    })),
  };
}

const issuedResult = {
  ok: true as const,
  ['data']: {
    commandId: COMMAND_ID,
    userId: USER_ID,
    loginId: 'SUP-0001.asha',
    issued: { temporaryPassword: PASSWORD, expiresAt: '2026-12-18T10:00:00.000Z' },
  },
};

function renderDialog(api: SupplierInviteApi, onClose = vi.fn(), canResetPassword = false) {
  const view = render(
    <UiKitProvider timeZone="Asia/Kolkata">
      <SupplierInviteDialog
        open
        api={api}
        suppliers={SUPPLIERS}
        canResetPassword={canResetPassword}
        onClose={onClose}
      />
    </UiKitProvider>,
  );
  return { ...view, onClose };
}

async function choose(label: string, option: string) {
  fireEvent.mouseDown(await screen.findByRole('combobox', { name: label }));
  // The Branches list can still be in the page, so the list just opened is the last match.
  const matches = await screen.findAllByTitle(option);
  fireEvent.click(matches[matches.length - 1] ?? matches[0]);
}

async function chooseBranches(names: string[]) {
  fireEvent.mouseDown(await screen.findByRole('combobox', { name: BRANCHES }));
  for (const name of names) {
    fireEvent.click(await screen.findByTitle(name));
  }
}

function type(label: string, value: string) {
  fireEvent.change(screen.getByRole('textbox', { name: new RegExp(`^${label}`) }), {
    target: { value },
  });
}

async function fillForm(loginId = 'SUP-0001.asha', branches = ['Branch Alpha', 'Branch Beta']) {
  await choose('Supplier', 'SUP-0001 First Supplier');
  type('Login ID', loginId);
  type('Name', 'Asha');
  await choose('Role', 'Supplier portal');
  await chooseBranches(branches);
  await choose('Default branch', 'Branch Alpha');
  await choose('How identity was checked', 'Video call');
  type('Checked by', 'Ravi');
  type('When', '2 Jan 2020, 10:30');
}

async function submit() {
  // The busy spinner lingers in the button while antd's leave motion runs, so find it by its text.
  const button = (await screen.findByText('Invite')).closest('button');
  if (!button || button.disabled) {
    throw new Error('The Invite button is missing or disabled.');
  }
  fireEvent.click(button);
}

/** The dialog frame has its own close icon named Close; the footer Close is the one with text. */
function footerClose() {
  const buttons = screen
    .getAllByRole('button', { name: 'Close' })
    .filter((button) => button.textContent === 'Close');
  return buttons;
}

describe('SUP-W04 supplier invite dialog', () => {
  it('SUP-W04 TC1 sends the form, shows the password once, and clears it when the dialog closes', async () => {
    const invite = vi.fn(async () => issuedResult);
    const { rerender, onClose } = renderDialog(inviteApi(invite));
    await fillForm();
    await submit();
    expect(await screen.findByText(PASSWORD)).toBeTruthy();
    expect(screen.getByText('Copy it now. It will not be shown again.')).toBeTruthy();
    expect(invite).toHaveBeenCalledTimes(1);
    expect(invite).toHaveBeenCalledWith({
      commandId: expect.stringMatching(/^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-/),
      partyId: SUPPLIER_ID,
      loginId: 'SUP-0001.asha',
      displayName: 'Asha',
      roleId: ROLE_ID,
      branchIds: [ALPHA, BETA],
      defaultBranchId: ALPHA,
      identityCheck: {
        checkedBy: 'Ravi',
        method: 'video-call',
        checkedAt: '2020-01-02T05:00:00.000Z',
      },
    });

    fireEvent.click(footerClose()[0]);
    expect(onClose).toHaveBeenCalled();
    expect(screen.queryByText(PASSWORD)).toBeNull();

    const reopened = (open: boolean) => (
      <UiKitProvider timeZone="Asia/Kolkata">
        <SupplierInviteDialog
          open={open}
          api={inviteApi(invite)}
          suppliers={SUPPLIERS}
          canResetPassword={false}
          onClose={onClose}
        />
      </UiKitProvider>
    );
    rerender(reopened(false));
    rerender(reopened(true));
    expect(await screen.findByRole('textbox', { name: /^Name/ })).toHaveProperty('value', '');
    expect(screen.queryByText(PASSWORD)).toBeNull();
  });

  it.each([
    { field: 'partyId', label: 'Supplier', error: supplierUserErrors.partyNotActiveSupplier },
    { field: 'loginId', label: 'Login ID', error: supplierUserErrors.loginIdNeedsSupplierCode },
    { field: 'loginId', label: 'Login ID', error: supplierUserErrors.loginIdIsEmployeeCode },
    { field: 'roleId', label: 'Role', error: supplierUserErrors.supplierRoleTooWide },
  ])('SUP-W04 TC2 shows $error.code at the $field field', async ({ field, label, error }) => {
    const invite = vi.fn(async () => ({
      ok: false as const,
      failure: {
        code: error.code,
        message: error.message,
        fields: [{ field, message: `${error.message} (value)` }],
      },
    }));
    renderDialog(inviteApi(invite));
    await fillForm();
    await submit();
    const refusal = await screen.findByText(error.message);
    expect(refusal.getAttribute('role')).toBe('alert');
    const control = screen.getByRole(label === 'Login ID' ? 'textbox' : 'combobox', {
      name: new RegExp(`^${label}`),
    });
    expect(control.getAttribute('aria-invalid')).toBe('true');
    expect(refusal.closest('.lq-field')?.contains(control)).toBe(true);
  });

  it('SUP-W04 TC2 shows a taken login at the login field and a branch outside scope above the form', async () => {
    const invite = vi
      .fn<SupplierInviteApi['inviteSupplierUser']>()
      .mockResolvedValueOnce({
        ok: false,
        failure: {
          code: 'WRITE-001',
          message: 'The request is not valid.',
          fields: [{ field: 'loginId', message: 'Login SUP-0001.asha is already in use.' }],
        },
      })
      .mockResolvedValueOnce({
        ok: false,
        failure: { code: 'AUTH-006', message: `Branch ${BETA} is outside your scope.` },
      });
    renderDialog(inviteApi(invite));
    await fillForm();
    await submit();
    expect(await screen.findByText('Login SUP-0001.asha is already in use.')).toBeTruthy();
    await submit();
    const outside = await screen.findByText(`Branch ${BETA} is outside your scope.`);
    expect(outside.getAttribute('role')).toBe('alert');
  });

  it('SUP-W04 TC2 keeps the command id on a retry of the same form', async () => {
    const invite = vi
      .fn<SupplierInviteApi['inviteSupplierUser']>()
      .mockResolvedValueOnce({ ok: false, failure: { code: 'AUTH-006', message: 'Outside.' } })
      .mockResolvedValueOnce(issuedResult);
    renderDialog(inviteApi(invite));
    await fillForm();
    await submit();
    await screen.findByText('Outside.');
    await submit();
    await screen.findByText(PASSWORD);
    const [first, second] = invite.mock.calls.map(([body]) => body);
    expect(first).toEqual(second);
  });

  it('SUP-W04 TC3 says the password was shown before on a repeat and why the buyer may not reset it', async () => {
    const invite = vi.fn(async () => ({
      ok: true as const,
      ['data']: { ...issuedResult.data, issued: null },
    }));
    renderDialog(inviteApi(invite));
    await fillForm();
    await submit();
    expect(
      await screen.findByText(
        'This person was invited before. The password was shown then and is not stored.',
      ),
    ).toBeTruthy();
    const reason = screen.getByText(
      'You may not reset a password. Ask a corporate user who may edit users.',
    );
    const reset = screen.getByRole('button', { name: 'Reset password' });
    expect(reset).toHaveProperty('disabled', true);
    expect(reset.getAttribute('aria-describedby')).toBe(reason.id);
    expect(screen.queryByText(PASSWORD)).toBeNull();
  });

  it('#826 TC1 shows the password once with a single Close after a successful invitation', async () => {
    renderDialog(inviteApi(vi.fn(async () => issuedResult)));
    await fillForm();
    await submit();
    expect(await screen.findAllByText(PASSWORD)).toHaveLength(1);
    expect(footerClose()).toHaveLength(1);
    expect(screen.queryByRole('button', { name: 'Cancel' })).toBeNull();
  });

  it('#826 TC2 turns Reset password off on a repeat and ties it to its reason, with no password', async () => {
    const invite = vi.fn(async () => ({
      ok: true as const,
      ['data']: { ...issuedResult.data, issued: null },
    }));
    renderDialog(inviteApi(invite));
    await fillForm();
    await submit();
    const reset = await screen.findByRole('button', { name: 'Reset password' });
    const reason = screen.getByText(
      'You may not reset a password. Ask a corporate user who may edit users.',
    );
    expect(reset).toHaveProperty('disabled', true);
    expect(reset.getAttribute('aria-describedby')).toBe(reason.id);
    expect(screen.queryByText(PASSWORD)).toBeNull();
    expect(screen.queryByRole('button', { name: 'Copy password' })).toBeNull();
    expect(footerClose()).toHaveLength(1);
    expect(screen.queryByRole('button', { name: 'Cancel' })).toBeNull();
  });

  it('#826 TC6 the password view and the repeat view have no axe violations', async () => {
    const repeat = vi.fn(async () => ({
      ok: true as const,
      ['data']: { ...issuedResult.data, issued: null },
    }));
    const views = [
      { invite: vi.fn(async () => issuedResult), shown: () => screen.findByText(PASSWORD) },
      {
        invite: repeat,
        shown: () => screen.findByRole('button', { name: 'Reset password' }),
      },
    ];
    for (const view of views) {
      const { unmount } = renderDialog(inviteApi(view.invite));
      await fillForm();
      await submit();
      // Wait for what only this view draws: the frame's close icon is there in every view.
      await view.shown();
      const results = await axe.run(screen.getByRole('dialog'), { resultTypes: ['violations'] });
      expect(results.violations.map((violation) => violation.id)).toEqual([]);
      unmount();
    }
  });

  it('SUP-W04 TC1 ignores Cancel and Escape while the invitation is being sent, and shows the password when it resolves', async () => {
    let resolve: (value: typeof issuedResult) => void = () => undefined;
    const invite = vi.fn(
      () =>
        new Promise<typeof issuedResult>((done) => {
          resolve = done;
        }),
    );
    const { onClose } = renderDialog(inviteApi(invite));
    await fillForm();
    await submit();
    await waitFor(() => {
      expect(invite).toHaveBeenCalledTimes(1);
    });
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    fireEvent.keyDown(screen.getByRole('dialog'), { key: 'Escape', code: 'Escape', keyCode: 27 });
    expect(onClose).not.toHaveBeenCalled();
    resolve(issuedResult);
    expect(await screen.findByText(PASSWORD)).toBeTruthy();
    fireEvent.click(footerClose()[0]);
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('SUP-W04 TC2 shows a taken login, which IAM reports on employeeCode, at the Login ID field', async () => {
    const invite = vi.fn(async () => ({
      ok: false as const,
      failure: {
        code: 'WRITE-001',
        message: 'The request is not valid.',
        fields: [{ field: 'employeeCode', message: 'Login SUP-0001.asha is already in use.' }],
      },
    }));
    renderDialog(inviteApi(invite));
    await fillForm();
    await submit();
    const refusal = await screen.findByText('Login SUP-0001.asha is already in use.');
    const control = screen.getByRole('textbox', { name: /^Login ID/ });
    expect(refusal.closest('.lq-field')?.contains(control)).toBe(true);
  });

  it.each(['30 Feb 2026, 10:00', '2 Jan 2020, 25:00', '2 Jan 2020, 10:60', '2 Jan 2020 10:30'])(
    'SUP-W04 TC2 refuses the impossible time %s at the When field instead of shifting it',
    async (when) => {
      const invite = vi.fn(async () => issuedResult);
      renderDialog(inviteApi(invite));
      await fillForm();
      type('When', when);
      await submit();
      const refusal = await screen.findByText('Enter when the check was made.');
      const control = screen.getByRole('textbox', { name: /^When/ });
      expect(refusal.closest('.lq-field')?.contains(control)).toBe(true);
      expect(invite).not.toHaveBeenCalled();
    },
  );

  it('SUP-W04 TC1 starts When at the current branch time in the format the hint names', async () => {
    renderDialog(inviteApi(vi.fn(async () => issuedResult)));
    const when = await screen.findByRole('textbox', { name: /^When/ });
    expect(when).toHaveProperty(
      'value',
      expect.stringMatching(/^\d{1,2} [A-Z][a-z]{2} \d{4}, \d{2}:\d{2}$/),
    );
    expect(screen.getByText(/such as 26 Oct 2026, 09:14/)).toBeTruthy();
  });

  it('SUP-W04 TC4 gives every field a name a screen reader can say, and the password panel a keyboard path', async () => {
    const invite = vi.fn(async () => issuedResult);
    renderDialog(inviteApi(invite));
    const dialog = await screen.findByRole('dialog', { name: 'Invite supplier user' });
    for (const name of [
      'Supplier',
      'Login ID',
      'Name',
      'Role',
      'Default branch',
      'How identity was checked',
      'Checked by',
      'When',
    ]) {
      expect(within(dialog).getAllByLabelText(new RegExp(`^${name}`)).length).toBeGreaterThan(0);
    }
    expect(within(dialog).getByRole('combobox', { name: BRANCHES })).toBeTruthy();
    fireEvent.mouseDown(within(dialog).getByRole('combobox', { name: BRANCHES }));
    expect(await screen.findByTitle('Branch Alpha')).toBeTruthy();

    await fillForm();
    await submit();
    const copy = await screen.findByRole('button', { name: 'Copy password' });
    expect(copy.getAttribute('tabindex')).not.toBe('-1');
    copy.focus();
    await waitFor(() => {
      expect(document.activeElement).toBe(copy);
    });
  });

  it('#825 TC1 lays out the fields in order, with Name and Role on one row and Branches as chips', async () => {
    renderDialog(inviteApi(vi.fn(async () => issuedResult)));
    const dialog = await screen.findByRole('dialog', { name: 'Invite supplier user' });
    const order = [
      'Supplier',
      'Login ID',
      'Name',
      'Role',
      BRANCHES,
      'Default branch',
      'How identity was checked',
      'Checked by',
      'When',
    ].map((name) => within(dialog).getAllByLabelText(new RegExp(`^${name}`))[0]);
    order.reduce((before, next) => {
      expect(before?.compareDocumentPosition(next as Node) ?? 0).toBe(
        Node.DOCUMENT_POSITION_FOLLOWING,
      );
      return next;
    });
    const name = within(dialog).getByRole('textbox', { name: /^Name/ });
    const row = name.closest('.lq-field-row');
    expect(row?.contains(within(dialog).getByRole('combobox', { name: 'Role' }))).toBe(true);
    expect(within(dialog).getByText('Add a branch…')).toBeTruthy();
    expect(within(dialog).getByText('Choose at least one')).toBeTruthy();
  });

  it('#825 TC2 sends the branches in the order they were chosen', async () => {
    const invite = vi.fn(async () => issuedResult);
    renderDialog(inviteApi(invite));
    await fillForm();
    await submit();
    await screen.findByText(PASSWORD);
    expect(invite).toHaveBeenCalledWith(expect.objectContaining({ branchIds: [ALPHA, BETA] }));
  });

  it('#825 TC2 keeps the chosen order when Beta is chosen before Alpha', async () => {
    const invite = vi.fn(async () => issuedResult);
    renderDialog(inviteApi(invite));
    await fillForm('SUP-0001.asha', ['Branch Beta', 'Branch Alpha']);
    await submit();
    await screen.findByText(PASSWORD);
    expect(invite).toHaveBeenCalledWith(expect.objectContaining({ branchIds: [BETA, ALPHA] }));
  });

  it('#825 TC6 asks how identity was checked before who checked it', async () => {
    renderDialog(inviteApi(vi.fn(async () => issuedResult)));
    const dialog = await screen.findByRole('dialog', { name: 'Invite supplier user' });
    const method = within(dialog).getAllByLabelText(/^How identity was checked/)[0];
    const checkedBy = within(dialog).getByRole('textbox', { name: /^Checked by/ });
    expect(method?.compareDocumentPosition(checkedBy)).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
  });

  it('#825 TC3 clears Default branch when its chip is removed', async () => {
    renderDialog(inviteApi(vi.fn(async () => issuedResult)));
    await fillForm();
    const dialog = screen.getByRole('dialog');
    const defaultField = within(dialog)
      .getByRole('combobox', { name: 'Default branch' })
      .closest<HTMLElement>('.lq-field');
    if (!defaultField) {
      throw new Error('The Default branch field is missing.');
    }
    expect(within(defaultField).getByTitle('Branch Alpha')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Remove Branch Alpha' }));
    await waitFor(() => {
      expect(screen.queryByRole('button', { name: 'Remove Branch Alpha' })).toBeNull();
    });
    expect(screen.getByRole('button', { name: 'Remove Branch Beta' })).toBeTruthy();
    expect(within(defaultField).queryByTitle('Branch Alpha')).toBeNull();
  });

  it('#825 TC4 shows a branchIds refusal inside the Branches field', async () => {
    const invite = vi.fn(async () => ({
      ok: false as const,
      failure: {
        code: 'WRITE-001',
        message: 'The request is not valid.',
        fields: [{ field: 'branchIds', message: 'Choose at least one branch.' }],
      },
    }));
    renderDialog(inviteApi(invite));
    await fillForm();
    await submit();
    const refusal = await screen.findByText('Choose at least one branch.');
    const control = screen.getByRole('combobox', { name: BRANCHES });
    expect(refusal.getAttribute('role')).toBe('alert');
    expect(control.getAttribute('aria-invalid')).toBe('true');
    expect(refusal.closest('.lq-field')?.contains(control)).toBe(true);
  });

  it('#825 TC5 starts the login with the supplier code', async () => {
    renderDialog(inviteApi(vi.fn(async () => issuedResult)));
    await choose('Supplier', 'SUP-0001 First Supplier');
    expect(screen.getByRole('textbox', { name: /^Login ID/ })).toHaveProperty('value', 'SUP-0001.');
  });

  it('#825 TC5 keeps a typed login when the supplier changes', async () => {
    const suppliers = [...SUPPLIERS, { id: BETA, code: 'SUP-0002', name: 'Second Supplier' }];
    render(
      <UiKitProvider timeZone="Asia/Kolkata">
        <SupplierInviteDialog
          open
          api={inviteApi(vi.fn(async () => issuedResult))}
          suppliers={suppliers}
          canResetPassword={false}
          onClose={vi.fn()}
        />
      </UiKitProvider>,
    );
    await choose('Supplier', 'SUP-0001 First Supplier');
    type('Login ID', 'SUP-0001.asha');
    await choose('Supplier', 'SUP-0002 Second Supplier');
    expect(screen.getByRole('textbox', { name: /^Login ID/ })).toHaveProperty(
      'value',
      'SUP-0001.asha',
    );
  });

  it('#825 TC8 the filled form has no axe violations', async () => {
    renderDialog(inviteApi(vi.fn(async () => issuedResult)));
    await fillForm();
    const dialog = screen.getByRole('dialog');
    const results = await axe.run(dialog, { resultTypes: ['violations'] });
    expect(results.violations.map((violation) => violation.id)).toEqual([]);
  });
});

describe('#1818 reset password for a person who was invited before', () => {
  const NEW_PASSWORD = 'the second password';
  const newPassword = {
    ok: true as const,
    ['data']: { temporaryPassword: NEW_PASSWORD, expiresAt: '2026-12-19T10:00:00.000Z' },
  };
  type Reset = SupplierInviteApi['resetPassword'];

  /** The answer to a repeated invitation, with the reset the test is about. */
  async function openRepeat(reset: Reset, canResetPassword = true) {
    const repeat = vi.fn(async () => ({
      ok: true as const,
      ['data']: { ...issuedResult.data, issued: null },
    }));
    const view = renderDialog(
      { ...inviteApi(repeat), resetPassword: reset },
      vi.fn(),
      canResetPassword,
    );
    await fillForm();
    await submit();
    await screen.findByRole('button', { name: 'Reset password' });
    return view;
  }

  async function openCheck() {
    fireEvent.click(screen.getByRole('button', { name: 'Reset password' }));
    await choose('How identity was checked', 'Video call');
    type('Checked by', 'Ravi');
  }

  const issueButton = () => screen.getByRole('button', { name: /Issue temporary password$/ });

  it('#1818 TC1 resets after the identity check', async () => {
    const reset = vi.fn<Reset>(async () => newPassword);
    await openRepeat(reset);
    fireEvent.click(screen.getByRole('button', { name: 'Reset password' }));
    fireEvent.click(issueButton());
    expect((await screen.findByRole('alert')).textContent).toMatch(/\S/);
    expect(reset).not.toHaveBeenCalled();

    await choose('How identity was checked', 'Video call');
    type('Checked by', 'Ravi');
    fireEvent.click(issueButton());

    expect(await screen.findAllByText(NEW_PASSWORD)).toHaveLength(1);
    expect(reset).toHaveBeenCalledExactlyOnceWith(USER_ID, {
      commandId: expect.any(String),
      identityCheck: { checkedBy: 'Ravi', method: 'video-call', checkedAt: expect.any(String) },
    });
    expect(screen.queryByRole('button', { name: /Issue temporary password$/ })).toBeNull();
  });

  it('#1818 TC2 needs the reset permission', async () => {
    const reset = vi.fn<Reset>(async () => newPassword);
    await openRepeat(reset, false);
    const button = screen.getByRole('button', { name: 'Reset password' });
    const reason = screen.getByText(
      'You may not reset a password. Ask a corporate user who may edit users.',
    );

    expect(button).toHaveProperty('disabled', true);
    expect(button.getAttribute('aria-describedby')).toBe(reason.id);
  });

  it('#1818 TC3 resets once when the answer was lost', async () => {
    const reset = vi
      .fn<Reset>()
      .mockRejectedValueOnce(new TypeError('Failed to fetch'))
      .mockResolvedValueOnce({ ok: true, ['data']: null })
      .mockResolvedValueOnce(newPassword);
    await openRepeat(reset);
    await openCheck();
    fireEvent.click(issueButton());
    await screen.findByText('No password came back. Try again.');
    fireEvent.click(issueButton());
    await screen.findByText(/may already have been issued/);

    const [first, second] = reset.mock.calls.map(([, body]) => body);
    expect(second).toEqual(first);

    fireEvent.click(issueButton());
    await screen.findByText(NEW_PASSWORD);
    expect(reset.mock.calls[2]?.[1]).not.toMatchObject({
      commandId: (first as { commandId: string }).commandId,
    });
  });

  it('#1818 TC3 stays open while a password is on its way', async () => {
    let answer: (value: typeof newPassword) => void = () => undefined;
    const { onClose } = await openRepeat(
      () =>
        new Promise((resolve) => {
          answer = resolve;
        }),
    );
    await openCheck();
    fireEvent.click(issueButton());
    fireEvent.click(issueButton());
    fireEvent.click(footerClose()[0]);
    expect(onClose).not.toHaveBeenCalled();

    answer(newPassword);
    expect(await screen.findByText(NEW_PASSWORD)).toBeTruthy();
  });

  it('#1818 TC4 forgets the password', async () => {
    const logs = (['log', 'info', 'warn', 'error', 'debug'] as const).map((level) =>
      vi.spyOn(console, level).mockImplementation(() => undefined),
    );
    const { onClose, rerender } = await openRepeat(async () => newPassword);
    await openCheck();
    fireEvent.click(issueButton());
    await screen.findByText(NEW_PASSWORD);
    fireEvent.click(footerClose()[0]);
    expect(onClose).toHaveBeenCalledTimes(1);
    rerender(<UiKitProvider timeZone="Asia/Kolkata">{null}</UiKitProvider>);

    const kept = [
      window.location.href,
      JSON.stringify(window.history.state),
      JSON.stringify({ ...window.localStorage }),
      JSON.stringify({ ...window.sessionStorage }),
      ...logs.flatMap((log) => log.mock.calls.map((call) => call.join(' '))),
      document.body.textContent,
    ];
    for (const log of logs) {
      log.mockRestore();
    }
    expect(kept.filter((text) => text?.includes(NEW_PASSWORD))).toEqual([]);
  });

  it('#1818 the identity check has no axe violations', async () => {
    await openRepeat(async () => newPassword);
    await openCheck();
    const results = await axe.run(screen.getByRole('dialog'), { resultTypes: ['violations'] });
    expect(results.violations.map((violation) => violation.id)).toEqual([]);
  });
});
