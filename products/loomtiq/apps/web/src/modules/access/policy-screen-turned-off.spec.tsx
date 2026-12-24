import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import axe from 'axe-core';
import { describe, expect, it, vi } from 'vitest';
import { UiKitProvider } from '@loomtiq/ui/shell';
import { PolicyScreen, type PolicyApi, type PolicyView } from '@loomtiq/access/ui';

const EDIT = [{ module: 'access', menu: 'policy', actions: ['view', 'edit'] }];
const REASON = 'Two-step sign-in is not built yet';

const SAVED_VALUES: ReadonlyArray<readonly [string, number | boolean]> = [
  ['idleMinutes', 30],
  ['absoluteHours', 12],
  ['warnSeconds', 60],
  ['singleSessionPerChannel', true],
  ['keepSignedInAllowed', false],
  ['rememberEmployeeAllowed', true],
  ['password.minLength', 10],
  ['password.upper', true],
  ['password.lower', false],
  ['password.digit', true],
  ['password.special', false],
  ['password.historyCount', 5],
  ['password.temporaryHours', 24],
  ['throttle.attempts', 5],
  ['throttle.windowMinutes', 15],
  ['mfa.requiredForPrivileged', true],
  ['pin.length', 4],
  ['floor.recentShown', true],
  ['floor.recentCount', 3],
  ['floor.codePinAllowed', true],
  ['floor.signInsPerAddress', 30],
  ['badge.lifetimeDays', 365],
];

const SAVED_VIEW: PolicyView = {
  application: null,
  version: 7,
  values: Object.fromEntries(
    SAVED_VALUES.map(([name, value]) => [name, { value, source: 'customer' as const }]),
  ),
};

const API: PolicyApi = {
  readPolicy: () => Promise.resolve(answer(SAVED_VIEW)),
  savePolicy: vi.fn<PolicyApi['savePolicy']>(() => Promise.resolve(answer(SAVED_VIEW))),
  listApplications: () => Promise.resolve(answer([])),
};

/** A successful result; the field that holds the value is named by the API contract. */
function answer<T>(payload: T): { ok: true; ['data']: T } {
  return { ok: true, ['data']: payload };
}

async function renderReady() {
  const { container } = render(
    <UiKitProvider>
      <PolicyScreen api={API} grants={EDIT} />
    </UiKitProvider>,
  );
  await screen.findByRole('group', { name: 'Minimum length' });
  return container;
}

function mfaRow(): HTMLElement {
  const found = document.querySelector<HTMLElement>('[data-field="mfa.requiredForPrivileged"]');
  if (!found) {
    throw new Error('no row for mfa.requiredForPrivileged');
  }
  return found;
}

describe('two-step sign-in setting while nothing reads it', () => {
  it('#831 TC1 turns the setting off and ties its reason to the switch', async () => {
    await renderReady();
    const toggle = within(mfaRow()).getByRole('switch');
    const reason = within(mfaRow()).getByText(REASON);
    expect(toggle).toBeDisabled();
    expect(toggle.getAttribute('aria-describedby')?.split(' ')).toContain(reason.id);
    fireEvent.click(toggle);
    expect(toggle.getAttribute('aria-checked')).toBe('true');
  });

  it('#831 TC2 leaves the stored value unchanged when another setting is saved', async () => {
    vi.mocked(API.savePolicy).mockClear();
    await renderReady();
    const toggle = within(mfaRow()).getByRole('switch');
    fireEvent.click(toggle);
    fireEvent.keyDown(toggle, { key: 'ArrowLeft', code: 'ArrowLeft' });
    fireEvent.keyDown(toggle, { key: 'ArrowRight', code: 'ArrowRight' });
    expect(within(mfaRow()).queryByRole('button', { name: 'Use the default' })).toBeNull();
    fireEvent.click(
      within(document.body).getByRole('switch', { name: 'At least one capital letter' }),
    );
    fireEvent.click(screen.getByRole('button', { name: 'Save settings' }));
    await waitFor(() => {
      expect(API.savePolicy).toHaveBeenCalledWith({
        application: null,
        version: 7,
        values: { password: { upper: false } },
      });
    });
  });

  it('#831 TC3 has no axe violations', async () => {
    const container = await renderReady();
    const { violations } = await axe.run(container, { resultTypes: ['violations'] });
    expect(violations).toEqual([]);
  });
});
