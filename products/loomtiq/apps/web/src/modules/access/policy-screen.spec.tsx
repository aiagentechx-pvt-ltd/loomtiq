import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { vi } from 'vitest';
import { UiKitProvider } from '@loomtiq/ui/shell';
import { PolicyScreen, type PolicyApi, type PolicyView } from '@loomtiq/access/ui';

const EDIT = [{ module: 'access', menu: 'policy', actions: ['view', 'edit'] }];
const VIEW_ONLY = [{ module: 'access', menu: 'policy', actions: ['view'] }];

function view(
  application: PolicyView['application'] = null,
  overrides: PolicyView['values'] = {},
  version = 7,
): PolicyView {
  const own = application ? 'application' : 'customer';
  return {
    application,
    version,
    values: {
      idleMinutes: { value: 30, source: own },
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
      'pin.length': { value: 4, source: application ? 'application' : 'default' },
      'floor.recentShown': { value: true, source: 'default' },
      'floor.recentCount': { value: 3, source: 'default' },
      'floor.codePinAllowed': { value: true, source: 'default' },
      'floor.signInsPerAddress': { value: 30, source: 'default' },
      'badge.lifetimeDays': { value: 365, source: 'customer' },
      ...overrides,
    },
  };
}

function makeApi(overrides: Partial<PolicyApi> = {}): PolicyApi {
  return {
    readPolicy: vi
      .fn<PolicyApi['readPolicy']>()
      .mockImplementation((application) => Promise.resolve({ ok: true, data: view(application) })),
    savePolicy: vi.fn<PolicyApi['savePolicy']>().mockResolvedValue({
      ok: true,
      data: view(null, { idleMinutes: { value: 45, source: 'customer' } }, 8),
    }),
    listApplications: vi.fn<PolicyApi['listApplications']>().mockResolvedValue({
      ok: true,
      data: [
        { id: 'web', name: 'Web' },
        { id: 'mobile', name: 'Mobile' },
      ],
    }),
    ...overrides,
  };
}

function renderScreen(api: PolicyApi, grants = EDIT) {
  return render(
    <UiKitProvider>
      <PolicyScreen api={api} grants={grants} />
    </UiKitProvider>,
  );
}

function row(name: string): HTMLElement {
  const found = document.querySelector<HTMLElement>(`[data-field="${name}"]`);
  if (!found) {
    throw new Error(`no row for ${name}`);
  }
  return found;
}

function numberInput(label: string): HTMLInputElement {
  return screen.getByLabelText(label, { exact: false, selector: 'input' });
}

function setNumber(label: string, value: string) {
  fireEvent.change(numberInput(label), { target: { value } });
}

function saveButton(): HTMLButtonElement {
  return screen.getByRole('button', { name: 'Save settings' });
}

async function ready() {
  await screen.findByRole('group', { name: 'Minimum length' });
}

describe('Security settings screen', () => {
  it('shows each value with where it comes from, in the design order', async () => {
    renderScreen(makeApi());
    expect(await screen.findByRole('heading', { name: 'Security settings' })).toBeTruthy();
    await ready();
    const legends = [...document.querySelectorAll('fieldset h2')].map(
      (legend) => legend.textContent,
    );
    expect(legends).toEqual([
      'Password rules',
      'Sessions',
      'Wrong passwords',
      'Two-step sign-in',
      'Floor sign-in',
    ]);
    expect(within(row('idleMinutes')).getByText('Set for all applications')).toBeTruthy();
    expect(within(row('absoluteHours')).getByText('Default')).toBeTruthy();
    expect(within(row('idleMinutes')).getByText('minutes')).toBeTruthy();
    expect(numberInput('Sign out after no activity for').value).toBe('30');
  });

  it('#647 TC14 shows how many floor sign-ins one network address may start', async () => {
    renderScreen(makeApi());
    await ready();
    expect(numberInput('Floor sign-ins from one network address').value).toBe('30');
    expect(within(row('floor.signInsPerAddress')).getByText('every 10 seconds')).toBeTruthy();
  });

  it('ACC-P01 TC1 shows the floor sign-in values with their ranges and sources', async () => {
    renderScreen(makeApi());
    await ready();
    const group = within(screen.getByRole('group', { name: 'Floor sign-in' }));
    expect(group.getAllByRole('group')).toHaveLength(6);
    expect(numberInput('PIN length').value).toBe('4');
    expect(within(row('pin.length')).getByText('digits')).toBeTruthy();
    expect(within(row('pin.length')).getByText('Default')).toBeTruthy();
    expect(numberInput('Recent people shown').value).toBe('3');
    expect(within(row('floor.recentCount')).getByText('people')).toBeTruthy();
    expect(numberInput('A badge works for').value).toBe('365');
    expect(within(row('badge.lifetimeDays')).getByText('days')).toBeTruthy();
    expect(within(row('badge.lifetimeDays')).getByText('Set for all applications')).toBeTruthy();
    expect(
      within(row('floor.recentShown'))
        .getByRole('switch', { name: 'Show recent people on the sign-in screen' })
        .getAttribute('aria-checked'),
    ).toBe('true');
    expect(
      within(row('floor.codePinAllowed')).getByRole('switch', {
        name: 'Allow employee code and PIN',
      }),
    ).toBeTruthy();
  });

  it('ACC-P01 TC2 shows the range message for a PIN length of 7 and does not save', async () => {
    const api = makeApi();
    renderScreen(api);
    await ready();
    setNumber('PIN length', '7');
    fireEvent.click(saveButton());
    expect(await screen.findByText('Enter a whole number from 4 to 6.')).toBeTruthy();
    expect(api.savePolicy).not.toHaveBeenCalled();
  });

  it('#659 TC7 sets floor values for the field app level', async () => {
    const api = makeApi();
    renderScreen(api);
    await ready();
    fireEvent.click(await screen.findByRole('tab', { name: 'Field app' }));
    await waitFor(() => {
      expect(api.readPolicy).toHaveBeenLastCalledWith('mobile');
    });
    await screen.findByText('Set for this application');
    setNumber('PIN length', '6');
    setNumber('Recent people shown', '5');
    fireEvent.click(saveButton());
    await waitFor(() => {
      expect(api.savePolicy).toHaveBeenCalledTimes(1);
    });
    expect(api.savePolicy).toHaveBeenCalledWith({
      application: 'mobile',
      version: 7,
      values: { pin: { length: 6 }, floor: { recentCount: 5 } },
    });
  });

  it('#659 TC3 shows every group for the customer, the floor group and the temporary-hours row for the Mobile app and a note for the Web app', async () => {
    const api = makeApi();
    renderScreen(api);
    await ready();
    const legends = () =>
      [...document.querySelectorAll('fieldset h2')].map((legend) => legend.textContent);
    expect(legends()).toHaveLength(5);

    fireEvent.click(await screen.findByRole('tab', { name: 'Field app' }));
    await screen.findByText('Set for this application');
    expect(legends()).toEqual(['Password rules', 'Floor sign-in']);
    expect(row('password.temporaryHours')).toBeTruthy();
    expect(document.querySelectorAll('[data-field^="password."]')).toHaveLength(1);
    expect(screen.queryByRole('group', { name: 'Minimum length' })).toBeNull();
    expect(screen.queryByRole('list', { name: 'Your new password needs' })).toBeNull();

    fireEvent.click(screen.getByRole('tab', { name: 'Web app' }));
    expect(
      await screen.findByText(
        'Nothing is set per application for this app yet. The customer values apply.',
      ),
    ).toBeTruthy();
    expect(legends()).toEqual([]);
    expect(document.querySelectorAll('[data-field]')).toHaveLength(0);
    expect(screen.queryByRole('button', { name: 'Save settings' })).toBeNull();
  });

  it('#659 TC4 saves only the changed floor value on the Mobile app tab', async () => {
    const api = makeApi();
    renderScreen(api);
    await ready();
    fireEvent.click(await screen.findByRole('tab', { name: 'Field app' }));
    await screen.findByText('Set for this application');
    setNumber('Recent people shown', '5');
    fireEvent.click(saveButton());
    await waitFor(() => {
      expect(api.savePolicy).toHaveBeenCalledTimes(1);
    });
    expect(api.savePolicy).toHaveBeenCalledWith({
      application: 'mobile',
      version: 7,
      values: { floor: { recentCount: 5 } },
    });
  });

  it('previews the password rules people are asked for', async () => {
    renderScreen(makeApi());
    await ready();
    const preview = screen.getByRole('list', { name: 'Your new password needs' });
    expect(within(preview).getByText('At least 10 characters')).toBeTruthy();
    expect(within(preview).getByText('At least one capital letter')).toBeTruthy();
    expect(within(preview).queryByText('At least one small letter')).toBeNull();
    expect(within(preview).getByText('Not one of their last 5 passwords')).toBeTruthy();
    setNumber('Minimum length', '12');
    expect(within(preview).getByText('At least 12 characters')).toBeTruthy();
  });

  it('names applications by id, and reads the application level', async () => {
    const api = makeApi();
    renderScreen(api);
    await ready();
    fireEvent.click(await screen.findByRole('tab', { name: 'Field app' }));
    await waitFor(() => {
      expect(api.readPolicy).toHaveBeenLastCalledWith('mobile');
    });
    expect(await screen.findByText('Set for this application')).toBeTruthy();
    expect(within(row('badge.lifetimeDays')).getByText('Set for all applications')).toBeTruthy();
  });

  it('drops a slow answer for a level that is no longer shown', async () => {
    let answerWeb: (value: Awaited<ReturnType<PolicyApi['readPolicy']>>) => void = () => undefined;
    const readPolicy = vi.fn<PolicyApi['readPolicy']>().mockImplementation((application) =>
      application === 'web'
        ? new Promise((resolve) => {
            answerWeb = resolve;
          })
        : Promise.resolve({ ok: true, data: view(application) }),
    );
    renderScreen(makeApi({ readPolicy }));
    await ready();
    fireEvent.click(await screen.findByRole('tab', { name: 'Web app' }));
    fireEvent.click(screen.getByRole('tab', { name: 'Field app' }));
    expect(await screen.findByText('Set for this application')).toBeTruthy();
    await act(async () => {
      answerWeb({
        ok: true,
        data: view('web', { 'pin.length': { value: 6, source: 'application' } }),
      });
      await Promise.resolve();
    });
    expect(numberInput('PIN length').value).toBe('4');
  });

  it('saves only the changed values, nested, with the version read', async () => {
    const api = makeApi();
    renderScreen(api);
    await ready();
    setNumber('Sign out after no activity for', '45');
    setNumber('Minimum length', '12');
    fireEvent.click(
      screen.getByRole('switch', { name: 'At least one special character, like @ # $' }),
    );
    expect(within(row('idleMinutes')).getByText('Changed')).toBeTruthy();
    fireEvent.click(saveButton());
    await waitFor(() => {
      expect(api.savePolicy).toHaveBeenCalledTimes(1);
    });
    expect(api.savePolicy).toHaveBeenCalledWith({
      application: null,
      version: 7,
      values: { idleMinutes: 45, password: { minLength: 12, special: true } },
    });
    expect(await screen.findByText('The settings were saved.')).toBeTruthy();
  });

  it('does not send a value set back to what was loaded', async () => {
    const api = makeApi();
    renderScreen(api);
    await ready();
    const special = screen.getByRole('switch', {
      name: 'At least one special character, like @ # $',
    });
    fireEvent.click(special);
    expect(saveButton().disabled).toBe(false);
    fireEvent.click(special);
    expect(within(row('password.special')).queryByText('Changed')).toBeNull();
    expect(saveButton().disabled).toBe(true);
    setNumber('Sign out after no activity for', '31');
    setNumber('Sign out after no activity for', '30');
    expect(saveButton().disabled).toBe(true);
    expect(api.savePolicy).not.toHaveBeenCalled();
  });

  it('removes an override with null so the level above applies', async () => {
    const api = makeApi();
    renderScreen(api);
    await ready();
    fireEvent.click(await screen.findByRole('tab', { name: 'Field app' }));
    await screen.findByText('Set for this application');
    fireEvent.click(
      within(row('pin.length')).getByRole('button', { name: 'Use the all-applications value' }),
    );
    expect(within(row('pin.length')).getByText('Inherited after saving')).toBeTruthy();
    fireEvent.click(saveButton());
    await waitFor(() => {
      expect(api.savePolicy).toHaveBeenCalledWith({
        application: 'mobile',
        version: 7,
        values: { pin: { length: null } },
      });
    });
  });

  it('offers no inherit button for a value set at another level', async () => {
    renderScreen(makeApi());
    await ready();
    expect(within(row('absoluteHours')).queryByRole('button', { name: /^Use the/ })).toBeNull();
    expect(
      within(row('idleMinutes')).getByRole('button', { name: 'Use the default' }),
    ).toBeTruthy();
  });

  it('refuses values outside the ranges, decimals included, and moves focus to the summary', async () => {
    const api = makeApi();
    renderScreen(api);
    await ready();
    setNumber('Sign out after no activity for', '481');
    setNumber('Minimum length', '7');
    setNumber('Pause sign-in after', '2.5');
    fireEvent.click(saveButton());
    expect(await screen.findByText('Enter a whole number from 1 to 480.')).toBeTruthy();
    expect(screen.getByText('Enter a whole number from 8 to 64.')).toBeTruthy();
    expect(screen.getByText('Enter a whole number from 1 to 20.')).toBeTruthy();
    const summary = screen.getByText('Some values need attention.');
    await waitFor(() => {
      expect(document.activeElement).toBe(summary);
    });
    expect(api.savePolicy).not.toHaveBeenCalled();
  });

  it('KIT-09 TC1 states the range on the stepper, stops + at the maximum and keeps a typed value out of range', async () => {
    renderScreen(makeApi());
    await ready();
    const input = numberInput('Minimum length');
    expect(input.getAttribute('aria-valuemin')).toBe('8');
    expect(input.getAttribute('aria-valuemax')).toBe('64');
    setNumber('Minimum length', '64');
    expect(
      screen.getByRole<HTMLButtonElement>('button', { name: 'Increase Minimum length' }).disabled,
    ).toBe(true);
    setNumber('Minimum length', '65');
    fireEvent.blur(input);
    expect(input.value).toBe('65');
    expect(input.getAttribute('aria-valuenow')).toBe('65');
    fireEvent.click(saveButton());
    expect(await screen.findByText('Enter a whole number from 8 to 64.')).toBeTruthy();
    expect(input.value).toBe('65');
  });

  it('shows a server message on the value it names, without the values. prefix', async () => {
    const api = makeApi({
      savePolicy: vi.fn<PolicyApi['savePolicy']>().mockResolvedValue({
        ok: false,
        failure: {
          code: 'WRITE-001',
          message: 'Invalid',
          fields: [{ field: 'values.throttle.attempts', message: 'Too many attempts allowed.' }],
        },
      }),
    });
    renderScreen(api);
    await ready();
    setNumber('Pause sign-in after', '19');
    fireEvent.click(saveButton());
    expect(
      await within(row('throttle.attempts')).findByText('Too many attempts allowed.'),
    ).toBeTruthy();
  });

  it('shows a server message no value owns in the summary', async () => {
    const api = makeApi({
      savePolicy: vi.fn<PolicyApi['savePolicy']>().mockResolvedValue({
        ok: false,
        failure: {
          code: 'WRITE-001',
          message: 'Invalid',
          fields: [{ field: 'values', message: 'Change at least one value.' }],
        },
      }),
    });
    renderScreen(api);
    await ready();
    setNumber('Pause sign-in after', '6');
    fireEvent.click(saveButton());
    expect(await screen.findByText('Change at least one value.')).toBeTruthy();
  });

  it('keeps a message no value owns when another message has a row', async () => {
    const api = makeApi({
      savePolicy: vi.fn<PolicyApi['savePolicy']>().mockResolvedValue({
        ok: false,
        failure: {
          code: 'WRITE-001',
          message: 'Invalid',
          fields: [
            { field: 'values.idleMinutes', message: 'Too long.' },
            { field: 'values', message: 'Change at least one value.' },
          ],
        },
      }),
    });
    renderScreen(api);
    await ready();
    setNumber('Sign out after no activity for', '45');
    fireEvent.click(saveButton());
    expect(await within(row('idleMinutes')).findByText('Too long.')).toBeTruthy();
    expect(screen.getByText('Change at least one value.')).toBeTruthy();
    expect(screen.queryByText('Some values need attention.')).toBeNull();
  });

  it('shows the settings even when the answer names the level differently', async () => {
    const readPolicy = vi
      .fn<PolicyApi['readPolicy']>()
      .mockResolvedValue({ ok: true, data: { ...view(), application: undefined as never } });
    renderScreen(makeApi({ readPolicy }));
    await ready();
  });

  it('sends one request when Save is clicked twice', async () => {
    let finish: () => void = () => undefined;
    const api = makeApi({
      savePolicy: vi.fn<PolicyApi['savePolicy']>().mockImplementation(
        () =>
          new Promise((resolve) => {
            finish = () => {
              resolve({ ok: true, data: view() });
            };
          }),
      ),
    });
    renderScreen(api);
    await ready();
    setNumber('Sign out after no activity for', '45');
    const form = screen.getByRole('form', { name: 'Security settings' });
    fireEvent.submit(form);
    fireEvent.submit(form);
    expect(api.savePolicy).toHaveBeenCalledTimes(1);
    await act(async () => {
      finish();
      await Promise.resolve();
    });
  });

  it('keeps the changes when someone else saved first, names them, and saves on their version', async () => {
    const readPolicy = vi
      .fn<PolicyApi['readPolicy']>()
      .mockResolvedValueOnce({ ok: true, data: view() })
      .mockResolvedValue({
        ok: true,
        data: view(null, { 'password.minLength': { value: 14, source: 'customer' } }, 8),
      });
    const savePolicy = vi
      .fn<PolicyApi['savePolicy']>()
      .mockResolvedValueOnce({
        ok: false,
        failure: {
          code: 'WRITE-003',
          message: 'Someone saved first',
          conflict: {
            version: 8,
            changedBy: { type: 'user', displayName: 'Ravi Kumar' },
            changedAt: '2026-11-22T05:00:00.000Z',
            server: null,
          },
        },
      })
      .mockResolvedValueOnce({ ok: true, data: view(null, {}, 9) });
    renderScreen(makeApi({ readPolicy, savePolicy }));
    await ready();
    setNumber('Sign out after no activity for', '45');
    fireEvent.click(saveButton());
    expect(await screen.findByText(/Ravi Kumar changed these settings/)).toBeTruthy();
    await waitFor(() => {
      expect(numberInput('Minimum length').value).toBe('14');
    });
    expect(numberInput('Sign out after no activity for').value).toBe('45');
    expect(within(row('idleMinutes')).getByText('Changed')).toBeTruthy();
    fireEvent.click(saveButton());
    await waitFor(() => {
      expect(savePolicy).toHaveBeenLastCalledWith({
        application: null,
        version: 8,
        values: { idleMinutes: 45 },
      });
    });
  });

  it('asks before leaving a level with unsaved changes', async () => {
    const api = makeApi();
    renderScreen(api);
    await ready();
    setNumber('Sign out after no activity for', '45');
    fireEvent.click(await screen.findByRole('tab', { name: 'Web app' }));
    expect(await screen.findByText('Unsaved changes')).toBeTruthy();
    expect(api.readPolicy).not.toHaveBeenCalledWith('web');
  });

  it('reports unsaved changes, and asks before the page is left', async () => {
    const onDirtyChange = vi.fn();
    const onLeavingStay = vi.fn();
    const onLeavingLeave = vi.fn();
    const api = makeApi();
    const props = { api, grants: EDIT, onDirtyChange, onLeavingStay, onLeavingLeave };
    const { rerender } = render(
      <UiKitProvider>
        <PolicyScreen {...props} />
      </UiKitProvider>,
    );
    await ready();
    setNumber('Sign out after no activity for', '45');
    expect(onDirtyChange).toHaveBeenLastCalledWith(true);
    rerender(
      <UiKitProvider>
        <PolicyScreen {...props} leaving />
      </UiKitProvider>,
    );
    fireEvent.click(await screen.findByRole('button', { name: 'Stay here' }));
    expect(onLeavingStay).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => {
      expect(onLeavingLeave).toHaveBeenCalledTimes(1);
    });
    expect(api.savePolicy).toHaveBeenCalledTimes(1);
    expect(onDirtyChange).toHaveBeenLastCalledWith(false);
  });

  it('leaves the title to the page frame when asked', async () => {
    render(
      <UiKitProvider>
        <PolicyScreen api={makeApi()} grants={EDIT} showHeader={false} />
      </UiKitProvider>,
    );
    await ready();
    expect(screen.queryByRole('heading', { name: 'Security settings' })).toBeNull();
    expect(saveButton()).toBeTruthy();
  });

  it('shows a value the API did not send as not available', async () => {
    const values = view().values;
    delete values['mfa.requiredForPrivileged'];
    renderScreen(
      makeApi({
        readPolicy: vi
          .fn<PolicyApi['readPolicy']>()
          .mockResolvedValue({ ok: true, data: { application: null, version: 7, values } }),
      }),
    );
    await ready();
    expect(
      within(row('mfa.requiredForPrivileged')).getByText(
        'Ask privileged roles for a second step: Not available',
      ),
    ).toBeTruthy();
    expect(
      screen.queryByRole('switch', { name: 'Ask privileged roles for a second step' }),
    ).toBeNull();
  });

  it('shows a retryable error when the settings cannot be read', async () => {
    const readPolicy = vi
      .fn<PolicyApi['readPolicy']>()
      .mockResolvedValueOnce({ ok: false, failure: { code: 'AUTH-005', message: 'no' } })
      .mockResolvedValueOnce({ ok: true, data: view() });
    renderScreen(makeApi({ readPolicy }));
    expect(await screen.findByText('The settings could not be loaded. Code AUTH-005')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    await ready();
  });

  it('without edit rights shows values and sources but no way to change them', async () => {
    renderScreen(makeApi(), VIEW_ONLY);
    await ready();
    expect(screen.queryByRole('button', { name: 'Save settings' })).toBeNull();
    expect(within(row('idleMinutes')).queryByRole('button', { name: /^Use the/ })).toBeNull();
    expect(within(row('idleMinutes')).getByText('Set for all applications')).toBeTruthy();
    expect(
      (
        screen.getByRole('switch', {
          name: 'At least one special character, like @ # $',
        }) as HTMLButtonElement
      ).disabled,
    ).toBe(true);
  });
});
