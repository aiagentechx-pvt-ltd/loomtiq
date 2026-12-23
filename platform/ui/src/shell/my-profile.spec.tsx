import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { UiKitProvider } from '../provider/ui-provider';
import { MyProfile, type MyProfileProps, type ProfileView } from './my-profile';

afterEach(cleanup);

const profile: ProfileView = {
  displayName: 'Priya Nair',
  employee: {
    code: '104382',
    name: 'Priya Nair',
    designation: 'Purchase officer',
    workEmail: 'priya.nair@example.com',
    status: 'active',
  },
  roles: [
    { id: 'r1', name: 'Purchase officer' },
    { id: 'r2', name: 'Stores viewer' },
  ],
  branches: [
    { id: 'riverside', code: '1001', name: 'Riverside plant' },
    { id: 'hillside', code: '1002', name: 'Hillside plant' },
  ],
  defaultBranchId: 'riverside',
  passwordChangedAt: '2026-10-02T06:30:00.000Z',
  lastSignInAt: '2026-11-17T12:34:00.000Z',
  otherSessions: 1,
};

function renderPage(props: Partial<MyProfileProps> = {}) {
  const handlers = {
    onRetry: vi.fn(),
    onTheme: vi.fn(),
    onDensity: vi.fn(),
    onStartOn: vi.fn(),
    onDefaultBranch: vi.fn(async () => ({ ok: true as const })),
    onChangePassword: vi.fn(),
    onSignOutEverywhere: vi.fn(async () => ({ ok: true as const, ended: 1 })),
  };
  render(
    <UiKitProvider timeZone="Asia/Kolkata">
      <MyProfile
        state={{ kind: 'ready', profile }}
        theme="light"
        density="comfortable"
        startOn={null}
        startOptions={[{ key: 'purchase-orders', label: 'Purchase orders' }]}
        {...handlers}
        {...props}
      />
    </UiKitProvider>,
  );
  return handlers;
}

const card = (name: string) => screen.getByRole('region', { name });

/** Under test antd gives every generated id the same value, so the dialog is found by role and title text. */
async function openDialog() {
  const dialog = await screen.findByRole('dialog');
  expect(dialog).toHaveTextContent('Sign out everywhere?');
  return dialog;
}

describe('My profile', () => {
  it('shows a skeleton while it loads', () => {
    renderPage({ state: { kind: 'loading' } });
    expect(document.querySelector('[aria-busy="true"]')).not.toBeNull();
  });

  it('#1122 TC1 has no heading without text while it loads', () => {
    renderPage({ state: { kind: 'loading' } });
    expect(screen.queryAllByRole('heading').filter((heading) => !heading.textContent)).toEqual([]);
  });

  it('says Did not load, and Try again asks again', () => {
    const { onRetry } = renderPage({ state: { kind: 'failed' } });
    expect(screen.getByText('Did not load')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(onRetry).toHaveBeenCalledTimes(1);
  });

  it('shows who the user is, set by the administrator', () => {
    renderPage();
    const who = card('Priya Nair');
    expect(within(who).getByText('104382')).toBeTruthy();
    expect(within(who).getByText('Active')).toBeTruthy();
    expect(within(who).getByText('Purchase officer')).toBeTruthy();
    expect(within(who).getByText('priya.nair@example.com')).toBeTruthy();
    expect(within(who).getByText('Set by admin')).toBeTruthy();
    expect(within(who).queryByText('Department')).toBeNull();
    expect(within(who).queryByText('Reports to')).toBeNull();
  });

  it('shows a user with no employee record by name alone', () => {
    renderPage({
      state: { kind: 'ready', profile: { ...profile, employee: null, displayName: 'admin' } },
    });
    const who = card('admin');
    expect(within(who).queryByText('Active')).toBeNull();
    expect(within(who).queryByText('Designation')).toBeNull();
  });

  it('lists roles and branches, the default branch marked', () => {
    renderPage();
    const access = card('Access');
    expect(within(access).getByText('Stores viewer')).toBeTruthy();
    expect(within(access).getByText('Riverside plant').closest('li')).toHaveTextContent('Default');
    expect(within(access).getByText('Hillside plant').closest('li')).not.toHaveTextContent(
      'Default',
    );
  });

  it('changes the theme and table rows', () => {
    const { onTheme, onDensity } = renderPage();
    const preferences = card('Preferences');
    const theme = within(preferences).getByRole('radiogroup', { name: 'Theme' });
    expect(within(theme).getByRole('radio', { name: 'Light' })).toBeChecked();
    fireEvent.click(within(theme).getByRole('radio', { name: 'System' }));
    expect(onTheme).toHaveBeenCalledWith('system');
    const rows = within(preferences).getByRole('radiogroup', { name: 'Table rows' });
    fireEvent.click(within(rows).getByRole('radio', { name: 'Compact' }));
    expect(onDensity).toHaveBeenCalledWith('compact');
  });

  it('shows neither table row choice for a spacious layout', () => {
    renderPage({ density: 'spacious' });
    const rows = within(card('Preferences')).getByRole('radiogroup', { name: 'Table rows' });
    expect(within(rows).getByRole('radio', { name: 'Compact' })).not.toBeChecked();
    expect(within(rows).getByRole('radio', { name: 'Comfortable' })).not.toBeChecked();
  });

  it('saves the default branch, says so, and Undo puts it back', async () => {
    const { onDefaultBranch } = renderPage();
    const select = within(card('Preferences')).getByRole('combobox', { name: 'Default branch' });
    fireEvent.mouseDown(select);
    fireEvent.click(await screen.findByTitle('Hillside plant'));
    expect(onDefaultBranch).toHaveBeenCalledWith('hillside');
    const toast = (await screen.findByText('Default branch saved')).closest('[role="status"]');
    fireEvent.click(within(toast as HTMLElement).getByRole('button', { name: 'Undo' }));
    expect(onDefaultBranch).toHaveBeenLastCalledWith('riverside');
  });

  it('shows the reason on the field when the default branch is refused', async () => {
    renderPage({
      onDefaultBranch: vi.fn(async () => ({
        ok: false as const,
        message: 'Choose one of your branches.',
      })),
    });
    const select = within(card('Preferences')).getByRole('combobox', { name: 'Default branch' });
    fireEvent.mouseDown(select);
    fireEvent.click(await screen.findByTitle('Hillside plant'));
    expect(await screen.findByText('Choose one of your branches.')).toBeTruthy();
    expect(screen.queryByText('Default branch saved')).toBeNull();
  });

  it('offers My Home and the screens the user holds to start on', async () => {
    const { onStartOn } = renderPage();
    const select = within(card('Preferences')).getByRole('combobox', { name: 'Start on' });
    fireEvent.mouseDown(select);
    fireEvent.click(await screen.findByTitle('Purchase orders'));
    expect(onStartOn).toHaveBeenCalledWith('purchase-orders');
  });

  it('shows the password date, last sign-in and devices, and opens Change password', () => {
    const { onChangePassword } = renderPage();
    const signIn = card('Sign-in');
    expect(within(signIn).getByText('Changed 2 Oct 2026')).toBeTruthy();
    expect(within(signIn).getByText('17 Nov 2026, 18:04')).toBeTruthy();
    expect(within(signIn).getByText('2 devices')).toBeTruthy();
    fireEvent.click(within(signIn).getByRole('button', { name: 'Change password' }));
    expect(onChangePassword).toHaveBeenCalledTimes(1);
  });

  it('asks before signing out everywhere, naming what ends, and Stay signed in does nothing', async () => {
    const { onSignOutEverywhere } = renderPage();
    fireEvent.click(within(card('Sign-in')).getByRole('button', { name: 'Sign out everywhere' }));
    const dialog = await openDialog();
    expect(dialog).toHaveTextContent('1 other device');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Stay signed in' }));
    expect(onSignOutEverywhere).not.toHaveBeenCalled();
  });

  it('signs out everywhere else when confirmed', async () => {
    const { onSignOutEverywhere } = renderPage();
    fireEvent.click(within(card('Sign-in')).getByRole('button', { name: 'Sign out everywhere' }));
    const dialog = await openDialog();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Sign out everywhere' }));
    await waitFor(() => expect(onSignOutEverywhere).toHaveBeenCalledTimes(1));
    expect(await screen.findByText('Signed out on 1 other device')).toBeTruthy();
  });

  it('offers no Sign out everywhere when this is the only session', () => {
    renderPage({ state: { kind: 'ready', profile: { ...profile, otherSessions: 0 } } });
    const signIn = card('Sign-in');
    expect(within(signIn).getByText('1 device')).toBeTruthy();
    expect(within(signIn).queryByRole('button', { name: 'Sign out everywhere' })).toBeNull();
  });
});
