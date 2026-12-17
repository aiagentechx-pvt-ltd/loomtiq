import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { translate } from '@loomtiq/i18n';
import { SignInError, type SignInSession } from '@loomtiq/mobile-kit';
import { MobileUiProvider } from '@loomtiq/mobile-ui';
import { FieldSession } from './field-session';

function accessTokenFor(employeeCode: string): string {
  const payload = btoa(JSON.stringify({ login_id: employeeCode }));
  return `header.${payload}.signature`;
}

function fakeSession(overrides: Partial<SignInSession>): SignInSession {
  return {
    signIn: jest.fn().mockResolvedValue(undefined),
    accessToken: jest.fn().mockRejectedValue(new SignInError('signed-out', 'signed out')),
    signOut: jest.fn().mockResolvedValue({ signedOut: true, revokeFailed: false }),
    ...overrides,
  };
}

async function renderSession(session: SignInSession) {
  await render(
    <MobileUiProvider>
      <FieldSession session={session} />
    </MobileUiProvider>,
  );
}

it('F05b TC1 the launcher button text comes from the catalogue and starts the kit sign-in', async () => {
  const session = fakeSession({});
  await renderSession(session);
  await fireEvent.press(await screen.findByText(translate('shell.signIn')));
  expect(session.signIn).toHaveBeenCalledTimes(1);
});

it('F05b TC1 a second press while the browser is open does not start another sign-in', async () => {
  const session = fakeSession({ signIn: jest.fn().mockReturnValue(new Promise(() => undefined)) });
  await renderSession(session);
  const button = await screen.findByText(translate('shell.signIn'));
  await fireEvent.press(button);
  await fireEvent.press(button);
  expect(session.signIn).toHaveBeenCalledTimes(1);
});

it('F05b TC2 when signed in the home shows the person and a Sign out action', async () => {
  const session = fakeSession({
    accessToken: jest.fn().mockResolvedValue(accessTokenFor('E0042')),
  });
  await renderSession(session);
  expect(
    await screen.findByText(translate('shell.signIn.employeeCode', { code: 'E0042' })),
  ).toBeTruthy();
  await fireEvent.press(screen.getByText(translate('shell.user.signOut')));
  expect(session.signOut).toHaveBeenCalledTimes(1);
  expect(await screen.findByText(translate('shell.signIn'))).toBeTruthy();
});

it('F05b TC5 a refused refresh at start-up returns to the launcher', async () => {
  const session = fakeSession({
    accessToken: jest.fn().mockRejectedValue(new SignInError('signed-out', 'signed out')),
  });
  await renderSession(session);
  expect(await screen.findByText(translate('shell.signIn'))).toBeTruthy();
  expect(screen.queryByText(translate('shell.user.signOut'))).toBeNull();
});

it('F05b a sign-in that did not finish says so on the launcher', async () => {
  const session = fakeSession({
    signIn: jest.fn().mockRejectedValue(new SignInError('browser-closed', 'closed')),
  });
  await renderSession(session);
  await fireEvent.press(await screen.findByText(translate('shell.signIn')));
  await act(async () => undefined);
  expect(await screen.findByText(translate('shell.signIn.failed'))).toBeTruthy();
});
