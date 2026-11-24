import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { UiKitProvider } from '../provider/ui-provider';
import { SessionTimeoutDialog } from './session-timeout-dialog';
import { SignInPage, type SignInPageProps } from './sign-in-page';

beforeAll(async () => {
  await import('./sign-in-form');
});

afterEach(cleanup);

const employee = { name: 'Priya Nair', code: '104382' };
const lockStates: [string, Partial<SignInPageProps>][] = [
  ['locked', { state: 'returning', employee }],
  ['wrong password', { state: 'wrong', employee }],
  ['signing in', { state: 'signing-in', employee }],
  ['busy', { state: 'returning', employee, notice: { kind: 'busy' } }],
  ['after a reload', { state: 'returning' }],
];

/** Every session state renders in both schemes. */
describe.each(['light', 'dark'] as const)('session screens, %s', (scheme) => {
  it.each(lockStates)('renders the lock screen, %s', async (_name, props) => {
    render(
      <UiKitProvider colorScheme={scheme}>
        <SignInPage
          signInHref="/auth/login"
          variant="form"
          unlock={{ idleMinutes: 5 }}
          {...props}
        />
      </UiKitProvider>,
    );
    expect(await screen.findByLabelText('Password')).toBeTruthy();
    expect(screen.getByRole('heading', { level: 1, name: 'Session timed out' })).toBeTruthy();
    expect(document.documentElement.style.colorScheme).toBe(scheme);
  });

  it.each([45, 8])('renders the timeout warning with %i seconds left', (secondsLeft) => {
    render(
      <UiKitProvider colorScheme={scheme}>
        <SessionTimeoutDialog open secondsLeft={secondsLeft} onStay={vi.fn()} onSignOut={vi.fn()} />
      </UiKitProvider>,
    );
    expect(screen.getByRole('dialog', { name: 'Still there?' })).toBeTruthy();
    expect(document.documentElement.style.colorScheme).toBe(scheme);
  });

  it.each(['timed-out', 'elsewhere'] as const)('renders the sign-in page, %s', (state) => {
    render(
      <UiKitProvider colorScheme={scheme}>
        <SignInPage signInHref="/auth/login" state={state} />
      </UiKitProvider>,
    );
    expect(screen.getByRole('status')).toBeTruthy();
    expect(document.documentElement.style.colorScheme).toBe(scheme);
  });
});
