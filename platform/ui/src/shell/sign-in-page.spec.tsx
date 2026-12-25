import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { UiKitProvider } from '../provider/ui-provider';
import { SignInPage, type SignInPageProps } from './sign-in-page';

function renderPage(props: Partial<SignInPageProps> = {}) {
  return render(
    <UiKitProvider>
      <SignInPage signInHref="/auth/login" {...props} />
    </UiKitProvider>,
  );
}

const priya = { name: 'Priya Nair', code: '104382' };

/** The form variant loads its fields lazily, so wait for them. */
async function renderForm(props: Partial<SignInPageProps> = {}) {
  const view = renderPage({ variant: 'form', ...props });
  await screen.findByLabelText('Password');
  return view;
}

// Load the lazy form module once up front, so a slow first import does not time out a query.
beforeAll(async () => {
  await import('./sign-in-form');
});

afterEach(cleanup);

describe('SignInPage, redirect variant (the default)', () => {
  it('has one sign-in link to signInHref and no credential inputs', () => {
    renderPage({ supportContact: 'extension 4100' });
    expect(screen.getByRole('link', { name: 'Sign in' }).getAttribute('href')).toBe('/auth/login');
    expect(screen.queryByRole('textbox')).toBeNull();
    expect(screen.queryByLabelText('Password')).toBeNull();
    expect(screen.getAllByRole('heading', { level: 1 })).toHaveLength(1);
    expect(screen.getByRole('heading', { level: 1, name: 'Sign in' })).toBeTruthy();
    // The redirect asks for no code or password here, so it does not mention them.
    expect(screen.getByText('Use your organisation account to continue.')).toBeTruthy();
    expect(screen.queryByText('Use your employee code and password.')).toBeNull();
    expect(
      screen.getByText(
        "Can't sign in? The support desk sets and resets passwords: extension 4100.",
      ),
    ).toBeTruthy();
  });

  it('#541 TC2 shows MES beside the wordmark and never ERP', () => {
    const { container } = renderPage({ supportContact: 'extension 4100' });
    expect(container.querySelector('.lq-sign-in-product')?.textContent).toBe('MES');
    expect(container.textContent).not.toMatch(/\bERP\b/);
  });

  it('omits the help line without a support contact', () => {
    renderPage();
    expect(screen.queryByText(/Can't sign in\?/)).toBeNull();
  });

  it('keeps the signed-out notice as a status', () => {
    renderPage({ notice: { kind: 'signed-out' } });
    expect(screen.getByRole('status').textContent).toContain('You have signed out.');
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('keeps the failed notice as an alert with its code', () => {
    renderPage({ notice: { kind: 'failed', code: 'AUTH-002' } });
    const alert = screen.getByRole('alert');
    expect(alert.textContent).toContain('Sign-in did not finish.');
    expect(alert.textContent).toContain('Code AUTH-002');
  });

  it('shows the notice rather than the state alert when both are passed', () => {
    renderPage({ notice: { kind: 'failed', code: 'AUTH-010' }, state: 'inactive' });
    expect(screen.getByRole('alert').textContent).toContain('Code AUTH-010');
    expect(screen.queryByText('Your access is not active')).toBeNull();
  });

  it('shows the returning employee card only when an employee is passed', () => {
    renderPage({ state: 'timed-out' });
    expect(screen.queryByRole('button', { name: 'Not you?' })).toBeNull();
    cleanup();
    renderPage({ state: 'timed-out', employee: priya, onNotYou: vi.fn() });
    expect(screen.getByText('Priya Nair')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Not you?' })).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Sign in' })).toBeTruthy();
    expect(screen.getByText('Use your organisation account to continue.')).toBeTruthy();
    expect(screen.queryByText('Enter your password to carry on.')).toBeNull();
  });

  it('offers "Not you?" only when there is something to call', () => {
    renderPage({ state: 'timed-out', employee: priya });
    expect(screen.getByText('Priya Nair')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Not you?' })).toBeNull();
    expect(screen.queryByText('Not you?')).toBeNull();
  });
});

describe('SignInPage, form variant states', () => {
  it('default shows both fields and "Sign in"', async () => {
    await renderForm();
    expect(screen.getByRole('heading', { level: 1, name: 'Sign in' })).toBeTruthy();
    expect(screen.getByText('Use your employee code and password.')).toBeTruthy();
    const code = screen.getByLabelText('Employee code');
    expect(code.getAttribute('autocomplete')).toBe('username');
    expect(code.getAttribute('inputmode')).toBe('numeric');
    await waitFor(() => {
      expect(document.activeElement).toBe(code);
    });
    const password = screen.getByLabelText('Password');
    expect(password.getAttribute('autocomplete')).toBe('current-password');
    expect(password.getAttribute('type')).toBe('password');
    expect(screen.getByRole('button', { name: 'Sign in' })).toBeTruthy();
    expect(screen.queryByRole('alert')).toBeNull();
    expect(screen.queryByRole('status')).toBeNull();
  });

  it('the password visibility toggle has an accessible name and reveals and hides the password', async () => {
    await renderForm();
    const toggle = screen.getByRole('button', { name: 'Show password' });
    expect(toggle.getAttribute('type')).toBe('button');
    expect(toggle.getAttribute('aria-pressed')).toBe('false');
    fireEvent.click(toggle);
    expect(screen.getByLabelText('Password').getAttribute('type')).toBe('text');
    // A toggle button keeps its name; aria-pressed carries the state.
    expect(toggle.getAttribute('aria-pressed')).toBe('true');
    fireEvent.click(toggle);
    expect(screen.getByLabelText('Password').getAttribute('type')).toBe('password');
  });

  it('returning shows "Welcome back", the employee and only the password field', async () => {
    const onNotYou = vi.fn();
    await renderForm({ state: 'returning', employee: priya, onNotYou });
    expect(screen.getByRole('heading', { level: 1, name: 'Welcome back' })).toBeTruthy();
    expect(screen.getByText('Enter your password to carry on.')).toBeTruthy();
    expect(screen.getByText('Priya Nair')).toBeTruthy();
    expect(screen.getByText('Employee code 104382')).toBeTruthy();
    expect(screen.getByText('PN')).toBeTruthy();
    expect(screen.queryByLabelText('Employee code')).toBeNull();
    expect(document.activeElement).toBe(screen.getByLabelText('Password'));
    fireEvent.click(screen.getByRole('button', { name: 'Not you?' }));
    expect(onNotYou).toHaveBeenCalledTimes(1);
  });

  it('a returning layout without an employee keeps the code field', async () => {
    await renderForm({ state: 'timed-out' });
    expect(screen.getByRole('heading', { level: 1, name: 'Welcome back' })).toBeTruthy();
    expect(screen.getByLabelText('Employee code')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Not you?' })).toBeNull();
  });

  it('wrong marks both fields invalid and explains in text', async () => {
    await renderForm({ state: 'wrong' });
    const alert = screen.getByRole('alert');
    expect(within(alert).getByText('Employee code or password is incorrect')).toBeTruthy();
    expect(within(alert).getByText('Check both and try again.')).toBeTruthy();
    for (const label of ['Employee code', 'Password']) {
      const input = screen.getByLabelText(label);
      expect(input.getAttribute('aria-invalid')).toBe('true');
      expect(input.getAttribute('aria-describedby')).toBe(alert.id);
    }
    expect(screen.getByRole('heading', { level: 1, name: 'Sign in' })).toBeTruthy();
  });

  it('inactive shows the access alert', async () => {
    await renderForm({ state: 'inactive' });
    const alert = screen.getByRole('alert');
    expect(within(alert).getByText('Your access is not active')).toBeTruthy();
    expect(
      within(alert).getByText('Contact the support desk to have it restored.'),
    ).toBeTruthy();
    expect(screen.getByLabelText('Employee code').getAttribute('aria-invalid')).toBeNull();
  });

  it('#1579 TC1 names no number of minutes to a person signed out for being idle', async () => {
    await renderForm({ state: 'timed-out', employee: priya });
    const status = screen.getByRole('status');
    expect(within(status).getByText('Signed out after a time without activity')).toBeTruthy();
    expect(status.textContent).not.toMatch(/\d/);
  });

  it('timed-out uses the returning layout with an info status', async () => {
    await renderForm({ state: 'timed-out', employee: priya });
    const status = screen.getByRole('status');
    expect(within(status).getByText('Signed out after a time without activity')).toBeTruthy();
    expect(
      within(status).getByText('Unsaved work is kept as a draft where the screen supports it.'),
    ).toBeTruthy();
    expect(screen.queryByRole('alert')).toBeNull();
    expect(screen.getByRole('heading', { level: 1, name: 'Welcome back' })).toBeTruthy();
    expect(screen.queryByLabelText('Employee code')).toBeNull();
  });

  it('elsewhere uses the returning layout with an info status', async () => {
    await renderForm({ state: 'elsewhere', employee: priya, onNotYou: vi.fn() });
    const status = screen.getByRole('status');
    expect(within(status).getByText('Signed out on this device')).toBeTruthy();
    expect(
      within(status).getByText(
        'Your employee code was used to sign in somewhere else. Only one session can be active.',
      ),
    ).toBeTruthy();
    expect(screen.getByRole('heading', { level: 1, name: 'Welcome back' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Not you?' })).toBeTruthy();
  });

  it('signing-in disables the form and shows "Signing in"', async () => {
    await renderForm({ state: 'signing-in' });
    expect(screen.getByLabelText('Employee code')).toBeDisabled();
    expect(screen.getByLabelText('Password')).toBeDisabled();
    expect(screen.getByRole('button', { name: /Signing in/ })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Show password' })).toBeDisabled();
  });

  it('calls onSubmit with the typed values and sends nothing itself', async () => {
    const onSubmit = vi.fn();
    await renderForm({ onSubmit });
    const user = userEvent.setup();
    await user.type(screen.getByLabelText('Employee code'), '104382');
    await user.type(screen.getByLabelText('Password'), 'secret{Enter}');
    expect(onSubmit).toHaveBeenCalledWith({ code: '104382', password: 'secret' });
    // The typed password is not left in the markup as a value attribute.
    expect(screen.getByLabelText('Password').getAttribute('value')).toBeNull();
    const form = screen.getByLabelText('Password').closest('form');
    expect(form?.getAttribute('action')).toBeNull();
    expect(form?.getAttribute('method')).toBeNull();
  });

  it('prevents the native form submission', async () => {
    await renderForm({ onSubmit: vi.fn() });
    const form = screen.getByLabelText('Password').closest('form');
    if (!form) {
      throw new Error('no form');
    }
    const event = new Event('submit', { bubbles: true, cancelable: true });
    form.dispatchEvent(event);
    expect(event.defaultPrevented).toBe(true);
  });

  it('a returning employee submits with their code', async () => {
    const onSubmit = vi.fn();
    await renderForm({ state: 'returning', employee: priya, onSubmit });
    await userEvent.setup().type(screen.getByLabelText('Password'), 'secret{Enter}');
    expect(onSubmit).toHaveBeenCalledWith({ code: '104382', password: 'secret' });
  });
});

describe('SignInPage notice board and footer', () => {
  it('lists the notices in a labelled aside', () => {
    renderPage({
      notices: [
        { when: 'Saturday 21/11/2026, 22:00 to 23:30', what: 'Planned maintenance.' },
        { when: 'Monday 30/11/2026', what: 'Stock count in the main store.' },
      ],
    });
    const board = screen.getByRole('complementary', { name: 'Notices from the support desk' });
    expect(within(board).getByRole('heading', { level: 2 }).textContent).toBe(
      'From the support desk',
    );
    expect(within(board).getByText('Saturday 21/11/2026, 22:00 to 23:30')).toBeTruthy();
    expect(within(board).getByText('Stock count in the main store.')).toBeTruthy();
  });

  it('has no notice board when there are no notices', () => {
    renderPage({ notices: [] });
    expect(screen.queryByRole('complementary')).toBeNull();
  });

  it('puts the card before the board in tab order', () => {
    renderPage({ notices: [{ when: 'Today', what: 'Note' }] });
    const link = screen.getByRole('link', { name: 'Sign in' });
    const board = screen.getByRole('complementary');
    expect(link.compareDocumentPosition(board) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it('shows the footer fields that are passed', () => {
    renderPage({
      environment: 'Production',
      businessDate: '18/11/2026',
      version: '4.12',
      companyName: 'Sample Foods Pvt Ltd',
      supportEmail: 'support@example.test',
    });
    const footer = screen.getByRole('contentinfo');
    expect(within(footer).getByText('Production')).toBeTruthy();
    expect(within(footer).getByText('Business date 18/11/2026')).toBeTruthy();
    expect(within(footer).getByText('Version 4.12')).toBeTruthy();
    expect(within(footer).getByText('Sample Foods Pvt Ltd')).toBeTruthy();
    expect(within(footer).getByText('support@example.test')).toBeTruthy();
  });

  it('renders no footer fields that are not passed', () => {
    renderPage({ version: '4.12' });
    const footer = screen.getByRole('contentinfo');
    expect(footer.textContent).toBe('Version 4.12');
    cleanup();
    renderPage();
    expect(screen.queryByRole('contentinfo')).toBeNull();
    expect(screen.queryByText(/Business date/)).toBeNull();
  });
});

describe('SignInPage themes', () => {
  it.each([
    ['light', 'compact'],
    ['light', 'comfortable'],
    ['light', 'spacious'],
    ['dark', 'compact'],
    ['dark', 'comfortable'],
    ['dark', 'spacious'],
  ] as const)('renders in %s %s', async (colorScheme, density) => {
    const { container } = render(
      <UiKitProvider colorScheme={colorScheme} density={density}>
        <SignInPage signInHref="/auth/login" variant="form" supportContact="extension 4100" />
      </UiKitProvider>,
    );
    await screen.findByLabelText('Password');
    expect(screen.getByRole('heading', { level: 1, name: 'Sign in' })).toBeTruthy();
    const rings = container.querySelector('svg.lq-sign-in-rings');
    expect(rings?.getAttribute('aria-hidden')).toBe('true');
    expect(container.querySelector('.lq-sign-in')?.outerHTML).not.toMatch(/#[0-9a-f]{3,8}\b/i);
  });
});

describe('SignInPage unlock', () => {
  it('asks only for the password, names the idle time and offers Not you', async () => {
    const onNotYou = vi.fn();
    await renderForm({
      unlock: { idleMinutes: 15 },
      employee: priya,
      state: 'returning',
      onNotYou,
    });
    expect(screen.getByRole('heading', { level: 1, name: 'Session timed out' })).toBeTruthy();
    expect(
      screen.getByText(
        'loomtiq locked this session after 15 minutes without activity. Enter your password to carry on.',
      ),
    ).toBeTruthy();
    expect(screen.queryByLabelText('Employee code')).toBeNull();
    expect(screen.getByText('Employee code 104382')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Sign in again' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Not you?' }));
    expect(onNotYou).toHaveBeenCalledTimes(1);
  });

  it('hands the password to onSubmit', async () => {
    const onSubmit = vi.fn();
    await renderForm({ unlock: { idleMinutes: 15 }, employee: priya, onSubmit });
    fireEvent.change(screen.getByLabelText('Password'), { target: { value: 'pw' } });
    fireEvent.click(screen.getByRole('button', { name: 'Sign in again' }));
    expect(onSubmit).toHaveBeenCalledWith({ code: '104382', password: 'pw' });
  });

  it('asks for no employee code even when the employee is not known', async () => {
    await renderForm({ unlock: { idleMinutes: 15 } });
    expect(screen.queryByLabelText('Employee code')).toBeNull();
  });

  it('shows a wrong password as its own message', async () => {
    await renderForm({ unlock: { idleMinutes: 15 }, employee: priya, state: 'wrong' });
    expect(screen.getByText('Check the password and enter it again.')).toBeTruthy();
    expect(screen.getByLabelText('Password').getAttribute('aria-invalid')).toBe('true');
    expect(screen.queryByText('Employee code or password is incorrect')).toBeNull();
  });

  it('says when the password checks are busy', async () => {
    await renderForm({ unlock: { idleMinutes: 15 }, employee: priya, notice: { kind: 'busy' } });
    expect(screen.getByRole('alert').textContent).toContain('loomtiq is busy checking passwords.');
  });
});
