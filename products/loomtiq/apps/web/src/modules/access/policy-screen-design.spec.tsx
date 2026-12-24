import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { vi } from 'vitest';
import { UiKitProvider } from '@loomtiq/ui/shell';
import { PolicyScreen, type PolicyApi, type PolicyView } from '@loomtiq/access/ui';

const EDIT = [{ module: 'access', menu: 'policy', actions: ['view', 'edit'] }];
const VIEW_ONLY = [{ module: 'access', menu: 'policy', actions: ['view'] }];

function view(application: PolicyView['application'] = null): PolicyView {
  return {
    application,
    version: 7,
    values: {
      idleMinutes: { value: 30, source: 'customer' },
      absoluteHours: { value: 12, source: 'default' },
      warnSeconds: { value: 60, source: 'default' },
      singleSessionPerChannel: { value: true, source: 'default' },
      keepSignedInAllowed: { value: false, source: 'customer' },
      rememberEmployeeAllowed: { value: true, source: 'default' },
      'password.minLength': { value: 10, source: 'customer' },
      'password.upper': { value: true, source: 'default' },
      'password.lower': { value: false, source: 'default' },
      'password.digit': { value: true, source: 'default' },
      'password.special': { value: false, source: 'default' },
      'password.historyCount': { value: 5, source: 'default' },
      'password.temporaryHours': { value: 24, source: 'default' },
      'throttle.attempts': { value: 5, source: 'default' },
      'throttle.windowMinutes': { value: 15, source: 'default' },
      'mfa.requiredForPrivileged': { value: true, source: 'default' },
      'pin.length': { value: 4, source: 'default' },
      'floor.recentShown': { value: true, source: 'default' },
      'floor.recentCount': { value: 3, source: 'default' },
      'floor.codePinAllowed': { value: true, source: 'default' },
      'floor.signInsPerAddress': { value: 30, source: 'default' },
      'badge.lifetimeDays': { value: 365, source: 'customer' },
    },
  };
}

/** A successful answer. The result's value field is named by the API contract; the name is not ours to pick. */
function succeeded<T>(value: T): { ok: true; ['data']: T } {
  return { ok: true, ['data']: value };
}

function makeApi(): PolicyApi {
  return {
    readPolicy: vi
      .fn<PolicyApi['readPolicy']>()
      .mockImplementation((application) => Promise.resolve(succeeded(view(application)))),
    savePolicy: vi.fn<PolicyApi['savePolicy']>().mockResolvedValue(succeeded(view())),
    listApplications: vi.fn<PolicyApi['listApplications']>().mockResolvedValue(
      succeeded([
        { id: 'web', name: 'Web' },
        { id: 'mobile', name: 'Mobile' },
      ]),
    ),
  };
}

async function renderReady(api: PolicyApi = makeApi(), grants = EDIT) {
  render(
    <UiKitProvider>
      <PolicyScreen api={api} grants={grants} />
    </UiKitProvider>,
  );
  await screen.findByRole('group', { name: 'Minimum length' });
}

function row(name: string): HTMLElement {
  const found = document.querySelector<HTMLElement>(`[data-field="${name}"]`);
  if (!found) {
    throw new Error(`no row for ${name}`);
  }
  return found;
}

describe('Security settings screen design', () => {
  it('#656 TC1 shows the subtitle and, for each group, its one-line description', async () => {
    await renderReady();
    expect(screen.getByText('Rules for passwords, sessions and wrong passwords.')).toBeTruthy();
    expect(screen.getByText('What a new password must contain')).toBeTruthy();
    expect(screen.getByText('How long people stay signed in')).toBeTruthy();
    expect(screen.getByText('Protects accounts from guessing')).toBeTruthy();
    fireEvent.click(await screen.findByRole('tab', { name: 'Field app' }));
    await waitFor(() => {
      expect(screen.queryByText('What a new password must contain')).toBeNull();
    });
  });

  it('#656 TC2 draws yes and no values as switches that a click turns on and off', async () => {
    await renderReady();
    const special = screen.getByRole('switch', {
      name: 'At least one special character, like @ # $',
    });
    expect(special.getAttribute('aria-checked')).toBe('false');
    expect(within(row('password.upper')).getByRole('switch').getAttribute('aria-checked')).toBe(
      'true',
    );
    fireEvent.click(special);
    expect(special.getAttribute('aria-checked')).toBe('true');
    expect(within(row('password.special')).getByText('Changed')).toBeTruthy();
    fireEvent.click(special);
    expect(special.getAttribute('aria-checked')).toBe('false');
    expect(within(row('password.special')).queryByText('Changed')).toBeNull();
    const upper = within(row('password.upper')).getByRole('switch');
    fireEvent.click(upper);
    expect(upper.getAttribute('aria-checked')).toBe('false');
  });

  it('#656 TC3 steps a number with its plus and minus buttons and saves the stepped value', async () => {
    const api = makeApi();
    await renderReady(api);
    fireEvent.click(screen.getByRole('button', { name: 'Increase Minimum length' }));
    expect(
      (screen.getByLabelText('Minimum length', { selector: 'input' }) as HTMLInputElement).value,
    ).toBe('11');
    fireEvent.click(screen.getByRole('button', { name: 'Decrease Minimum length' }));
    fireEvent.click(screen.getByRole('button', { name: 'Decrease Minimum length' }));
    expect(
      (screen.getByLabelText('Minimum length', { selector: 'input' }) as HTMLInputElement).value,
    ).toBe('9');
    fireEvent.click(screen.getByRole('button', { name: 'Save settings' }));
    await waitFor(() => {
      expect(api.savePolicy).toHaveBeenCalledWith({
        application: null,
        version: 7,
        values: { password: { minLength: 9 } },
      });
    });
  });

  it('#656 TC4 lists the always-on rules as text for all applications, and none on the Field app', async () => {
    await renderReady();
    expect(screen.getByText('Cannot reuse the current password')).toBeTruthy();
    expect(screen.getByText('First password is temporary')).toBeTruthy();
    expect(screen.getByText('Every sign-in attempt goes to the audit log')).toBeTruthy();
    expect(screen.getAllByText('Always on')).toHaveLength(3);
    expect(screen.queryByRole('switch', { name: 'Cannot reuse the current password' })).toBeNull();

    fireEvent.click(await screen.findByRole('tab', { name: 'Field app' }));
    await waitFor(() => {
      expect(screen.queryByText('Cannot reuse the current password')).toBeNull();
    });
    expect(screen.getByRole('group', { name: 'A temporary password works for' })).toBeTruthy();
    expect(screen.queryByText('Always on')).toBeNull();
  });

  it('#656 TC5 keeps the save state in a bar that says when nothing is changed', async () => {
    await renderReady();
    const bar = screen.getByRole('region', { name: 'Settings changes' });
    expect(within(bar).getByText('No unsaved changes')).toBeTruthy();
    expect(
      (within(bar).getByRole('button', { name: 'Save settings' }) as HTMLButtonElement).disabled,
    ).toBe(true);
    fireEvent.click(
      screen.getByRole('switch', { name: 'At least one special character, like @ # $' }),
    );
    expect(within(bar).getByText('Unsaved changes: 1')).toBeTruthy();
    fireEvent.click(within(bar).getByRole('button', { name: 'Discard changes' }));
    expect(within(bar).getByText('No unsaved changes')).toBeTruthy();
  });

  it('#656 TC6 shows the preview with a masked password field and each rule that is on', async () => {
    await renderReady();
    const preview = screen.getByRole('complementary', { name: 'Live preview' });
    expect(within(preview).getByText('New password')).toBeTruthy();
    const rules = within(preview).getByRole('list', { name: 'Your new password needs' });
    expect(
      within(rules)
        .getAllByRole('listitem')
        .map((item) => item.textContent),
    ).toEqual([
      'At least 10 characters',
      'At least one capital letter',
      'At least one number',
      'Not one of their last 5 passwords',
      'Not your current password',
    ]);
  });

  it('#656 TC7 shows no save bar and no way to change a value without edit rights', async () => {
    await renderReady(makeApi(), VIEW_ONLY);
    expect(screen.queryByRole('region', { name: 'Settings changes' })).toBeNull();
    expect(
      (screen.getByRole('button', { name: 'Increase Minimum length' }) as HTMLButtonElement)
        .disabled,
    ).toBe(true);
  });
});
