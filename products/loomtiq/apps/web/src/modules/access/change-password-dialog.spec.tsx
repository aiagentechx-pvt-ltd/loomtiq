import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { vi } from 'vitest';
import { UiKitProvider } from '@loomtiq/ui/shell';
import {
  ChangePasswordDialog,
  type ChangePasswordResult,
  type PasswordApi,
  type PasswordRules,
} from '@loomtiq/access/ui';

const RULES: PasswordRules = {
  minLength: 10,
  upper: true,
  lower: true,
  digit: true,
  special: true,
  historyCount: 3,
};

function api(
  change: ChangePasswordResult[] = [{ ok: true }],
  rules: Awaited<ReturnType<PasswordApi['readRules']>> = { ok: true, data: RULES },
) {
  const changePassword = vi.fn<PasswordApi['changePassword']>();
  for (const result of change) {
    changePassword.mockResolvedValueOnce(result);
  }
  return {
    readRules: vi.fn<PasswordApi['readRules']>().mockResolvedValue(rules),
    changePassword,
  };
}

function renderDialog(passwordApi: PasswordApi, onChanged = vi.fn(), onClose = vi.fn()) {
  render(
    <UiKitProvider>
      <ChangePasswordDialog open api={passwordApi} onChanged={onChanged} onClose={onClose} />
    </UiKitProvider>,
  );
  return { onChanged, onClose };
}

function type(label: string, value: string) {
  fireEvent.change(screen.getByLabelText(label), { target: { value } });
}

function submit() {
  fireEvent.click(screen.getByRole('button', { name: 'Change password' }));
}

function chip(name: RegExp): HTMLElement {
  const rules = screen.getByRole('list', { name: 'Password rules' });
  return within(rules).getByText(name).closest('li') as HTMLElement;
}

describe('Change password dialog', () => {
  it('shows the three fields and the rules from the policy', async () => {
    renderDialog(api());
    expect(screen.getByRole('dialog', { name: 'Change password' })).toBeTruthy();
    expect(screen.getByLabelText('Current password').getAttribute('autocomplete')).toBe(
      'current-password',
    );
    expect(screen.getByLabelText('New password').getAttribute('autocomplete')).toBe('new-password');
    expect(screen.getByLabelText('Confirm new password')).toBeTruthy();
    expect(await screen.findByText(/10\+ characters/)).toBeTruthy();
    const rules = screen.getByRole('list', { name: 'Password rules' });
    expect(
      within(rules)
        .getAllByRole('listitem')
        .map((item) => item.textContent),
    ).toEqual([
      'To do: 10+ characters',
      'To do: Uppercase',
      'To do: Lowercase',
      'To do: Number',
      'To do: Symbol',
      'To do: Not the current one',
    ]);
  });

  it('shows only the character rules the policy asks for', async () => {
    renderDialog(
      api(undefined, {
        ok: true,
        data: { ...RULES, minLength: 8, upper: false, special: false },
      }),
    );
    await screen.findByText(/8\+ characters/);
    const rules = screen.getByRole('list', { name: 'Password rules' });
    expect(within(rules).queryByText(/Uppercase/)).toBeNull();
    expect(within(rules).queryByText(/Symbol/)).toBeNull();
    expect(within(rules).getByText(/Lowercase/)).toBeTruthy();
  });

  it('ticks rules off as the new password is typed', async () => {
    renderDialog(api());
    await screen.findByText(/10\+ characters/);
    type('Current password', 'Bb2@Bb2@');
    type('New password', 'aaaa');
    expect(chip(/Lowercase/).textContent).toBe('Done: ✓ Lowercase');
    expect(chip(/Not the current one/).textContent).toBe('Done: ✓ Not the current one');
    expect(chip(/Uppercase/).textContent).toBe('To do: Uppercase');
    type('New password', 'Aa1!Aa1!Aa1!');
    for (const rule of [/10\+/, /Uppercase/, /Lowercase/, /Number/, /Symbol/]) {
      expect(chip(rule).textContent?.startsWith('Done: ')).toBe(true);
    }
  });

  it('does not count a space as a symbol', async () => {
    renderDialog(api());
    await screen.findByText(/Symbol/);
    type('New password', 'Aa1 Aa1 Aa1 ');
    expect(chip(/Symbol/).textContent).toBe('To do: Symbol');
  });

  it('does not count a combining mark as a symbol', async () => {
    renderDialog(api());
    await screen.findByText(/Symbol/);
    type('New password', 'Aae\u0301Aa1Aa1');
    expect(chip(/Symbol/).textContent).toBe('To do: Symbol');
  });

  it('marks the new password as the same as the current one', async () => {
    renderDialog(api());
    await screen.findByText(/10\+ characters/);
    type('Current password', 'Aa1!Aa1!Aa1!');
    type('New password', 'Aa1!Aa1!Aa1!');
    expect(chip(/Not the current one/).textContent).toBe('Not met: ✕ Not the current one');
  });

  it('refuses a confirmation that does not match, without calling the server', async () => {
    const passwordApi = api();
    renderDialog(passwordApi);
    await screen.findByText(/10\+ characters/);
    type('Current password', 'Bb2@Bb2@');
    type('New password', 'Aa1!Aa1!Aa1!');
    type('Confirm new password', 'Aa1!Aa1!Aa1?');
    submit();
    expect(await screen.findByText('Enter the same password again.')).toBeTruthy();
    expect(screen.getByLabelText('Confirm new password').getAttribute('aria-invalid')).toBe('true');
    expect(passwordApi.changePassword).not.toHaveBeenCalled();
  });

  it('asks for the current and new passwords when they are empty', async () => {
    const passwordApi = api();
    renderDialog(passwordApi);
    await screen.findByText(/10\+ characters/);
    submit();
    expect(await screen.findByText('Enter your current password.')).toBeTruthy();
    expect(screen.getByText('Enter a new password.')).toBeTruthy();
    expect(passwordApi.changePassword).not.toHaveBeenCalled();
  });

  it('sends the passwords, then closes and reports the change', async () => {
    const passwordApi = api();
    const { onChanged } = renderDialog(passwordApi);
    await screen.findByText(/10\+ characters/);
    type('Current password', 'Bb2@Bb2@');
    type('New password', 'Aa1!Aa1!Aa1!');
    type('Confirm new password', 'Aa1!Aa1!Aa1!');
    submit();
    await waitFor(() => expect(onChanged).toHaveBeenCalledTimes(1));
    expect(passwordApi.changePassword).toHaveBeenCalledWith({
      currentPassword: 'Bb2@Bb2@',
      newPassword: 'Aa1!Aa1!Aa1!',
    });
  });

  it('shows a wrong current password under that field', async () => {
    const { onChanged } = renderDialog(
      api([
        {
          ok: false,
          kind: 'invalid',
          fields: [{ field: 'currentPassword', message: 'access.password.error.current' }],
        },
      ]),
    );
    await screen.findByText(/10\+ characters/);
    type('Current password', 'xxxx');
    type('New password', 'Aa1!Aa1!Aa1!');
    type('Confirm new password', 'Aa1!Aa1!Aa1!');
    submit();
    expect(await screen.findByText('The current password is not correct.')).toBeTruthy();
    expect(screen.getByLabelText('Current password').getAttribute('aria-invalid')).toBe('true');
    expect(onChanged).not.toHaveBeenCalled();
  });

  it('lists every rule the server says the new password fails, and ignores unknown keys', async () => {
    renderDialog(
      api([
        {
          ok: false,
          kind: 'invalid',
          fields: [
            { field: 'newPassword', message: 'access.password.rule.tooShort' },
            { field: 'newPassword', message: 'access.password.rule.recentlyUsed' },
            { field: 'newPassword', message: 'shell.signIn.title' },
          ],
        },
      ]),
    );
    await screen.findByText(/10\+ characters/);
    type('Current password', 'Bb2@Bb2@');
    type('New password', 'Aa1!Aa1!Aa1!');
    type('Confirm new password', 'Aa1!Aa1!Aa1!');
    submit();
    const error = await screen.findByText(/The password must be at least 10 characters\./);
    expect(error.textContent).toContain('Choose a password you have not used recently.');
    expect(error.textContent).toContain('The password does not meet the rules.');
    expect(screen.getByLabelText('New password').getAttribute('aria-invalid')).toBe('true');
  });

  it('says to try again when the server is busy, and keeps what was typed', async () => {
    renderDialog(api([{ ok: false, kind: 'busy' }]));
    await screen.findByText(/10\+ characters/);
    type('Current password', 'Bb2@Bb2@');
    type('New password', 'Aa1!Aa1!Aa1!');
    type('Confirm new password', 'Aa1!Aa1!Aa1!');
    submit();
    expect(
      await screen.findByText(
        'Too many password checks are running. Try again in a moment. Your password is unchanged.',
      ),
    ).toBeTruthy();
    expect((screen.getByLabelText('New password') as HTMLInputElement).value).toBe('Aa1!Aa1!Aa1!');
  });

  it('shows the failure code of any other failure', async () => {
    renderDialog(api([{ ok: false, kind: 'failed', code: 'AUTH-007' }]));
    await screen.findByText(/10\+ characters/);
    type('Current password', 'Bb2@Bb2@');
    type('New password', 'Aa1!Aa1!Aa1!');
    type('Confirm new password', 'Aa1!Aa1!Aa1!');
    submit();
    expect(
      await screen.findByText('The password could not be changed. Code AUTH-007'),
    ).toBeTruthy();
  });

  it('still lets the change go ahead when the rules cannot be read', async () => {
    const passwordApi = api(undefined, {
      ok: false,
      failure: { code: 'WRITE-001', message: 'The request is not valid.' },
    });
    const { onChanged } = renderDialog(passwordApi);
    expect(
      await screen.findByText(
        'The password rules could not be loaded. The new password is still checked when you change it.',
      ),
    ).toBeTruthy();
    expect(screen.queryByRole('list', { name: 'Password rules' })).toBeNull();
    type('Current password', 'Bb2@Bb2@');
    type('New password', 'Aa1!Aa1!Aa1!');
    type('Confirm new password', 'Aa1!Aa1!Aa1!');
    submit();
    await waitFor(() => expect(onChanged).toHaveBeenCalledTimes(1));
  });

  it('closes on Cancel without sending anything', async () => {
    const passwordApi = api();
    const { onClose } = renderDialog(passwordApi);
    await screen.findByText(/10\+ characters/);
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(passwordApi.changePassword).not.toHaveBeenCalled();
  });
});
