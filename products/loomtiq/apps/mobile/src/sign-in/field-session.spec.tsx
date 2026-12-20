import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { translate } from '@loomtiq/i18n';
import { SignInError, type PushRegistration, type SignInSession } from '@loomtiq/mobile-kit';
import { MobileUiProvider } from '@loomtiq/mobile-ui';
import { FieldSession } from './field-session';

const settings = {
  iamIssuer: 'http://localhost:4000',
  iamNativeClientId: 'loomtiq-field',
  iamRedirectUri: 'com.loomtiq.field:/oauth/callback',
  iamApiAudience: 'loomtiq-api',
  deviceUnitCode: 'P03',
  deviceGateName: 'Main gate',
  deviceIdleMinutes: 10,
  apiBaseUrl: 'http://localhost:3000',
};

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

function fakePush(): PushRegistration {
  return {
    start: jest.fn().mockResolvedValue(undefined),
    stop: jest.fn().mockResolvedValue(undefined),
  };
}

/** The strip's real checks: `/health` answers 200, or the network is down. */
function serverIs(reachable: boolean) {
  jest
    .spyOn(globalThis, 'fetch')
    .mockImplementation(() =>
      reachable
        ? Promise.resolve({ ok: true } as Response)
        : Promise.reject(new TypeError('Network request failed')),
    );
}

beforeEach(() => serverIs(true));

afterEach(() => jest.restoreAllMocks());

async function renderSession(session: SignInSession, push: PushRegistration = fakePush()) {
  const openPush = () => push;
  await render(
    <MobileUiProvider>
      <FieldSession session={session} settings={settings} openPush={openPush} />
    </MobileUiProvider>,
  );
}

it('F05b TC1 the launcher button text comes from the catalogue and starts the kit sign-in', async () => {
  const session = fakeSession({});
  await renderSession(session);
  await fireEvent.press(await screen.findByText(translate('floor.signIn.passwordAction')));
  expect(session.signIn).toHaveBeenCalledTimes(1);
});

it('F05b TC1 a second press while the browser is open does not start another sign-in', async () => {
  const session = fakeSession({ signIn: jest.fn().mockReturnValue(new Promise(() => undefined)) });
  await renderSession(session);
  const button = await screen.findByText(translate('floor.signIn.passwordAction'));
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
  expect(await screen.findByText(translate('floor.signIn.passwordAction'))).toBeTruthy();
});

it('F05b TC5 a refused refresh at start-up returns to the launcher', async () => {
  const session = fakeSession({
    accessToken: jest.fn().mockRejectedValue(new SignInError('signed-out', 'signed out')),
  });
  await renderSession(session);
  expect(await screen.findByText(translate('floor.signIn.passwordAction'))).toBeTruthy();
  expect(screen.queryByText(translate('shell.user.signOut'))).toBeNull();
});

it('F05b a sign-in that did not finish says so on the launcher', async () => {
  const session = fakeSession({
    signIn: jest.fn().mockRejectedValue(new SignInError('browser-closed', 'closed')),
  });
  await renderSession(session);
  await fireEvent.press(await screen.findByText(translate('floor.signIn.passwordAction')));
  await act(async () => undefined);
  expect(await screen.findByText(translate('shell.signIn.failed'))).toBeTruthy();
});

it('F05b-2 TC1 the launcher header shows the product, unit and gate from the settings', async () => {
  await renderSession(fakeSession({}));
  expect(await screen.findByText('Loomtiq Floor')).toBeTruthy();
  expect(screen.getByText('Unit P03 · Main gate · Shared device')).toBeTruthy();
});

it('I18N-floor TC1 the launcher language row offers five languages with English selected', async () => {
  await renderSession(fakeSession({}));
  expect(await screen.findByRole('radio', { name: 'English', selected: true })).toBeTruthy();
  expect(screen.getAllByRole('radio')).toHaveLength(5);
});

it('I18N-floor TC4 pressing a language on the launcher changes its words', async () => {
  await renderSession(fakeSession({}));
  await fireEvent.press(await screen.findByRole('radio', { name: 'বাংলা' }));
  expect(
    await screen.findByText(translate('floor.signIn.passwordAction', undefined, 'bn')),
  ).toBeTruthy();
  expect(screen.getByRole('radio', { name: 'বাংলা', selected: true })).toBeTruthy();
});

it('F05b-2 TC3 the bottom action reads the password wording and the notice shows the idle minutes', async () => {
  await renderSession(fakeSession({}));
  expect(await screen.findByText('Type employee ID and password')).toBeTruthy();
  expect(
    screen.getByText(
      'Shared device: signs you out after 10 min idle. Your scans stay saved if the network drops.',
    ),
  ).toBeTruthy();
});

it('F05b-2 TC3 a feature that is off draws no card, tap row or recent users', async () => {
  await renderSession(fakeSession({}));
  expect(await screen.findByText('Type employee ID and password')).toBeTruthy();
  expect(screen.queryByText(translate('floor.signIn.eyebrow'))).toBeNull();
});

it('PUSH-T03 TC1 push starts once someone is signed in and not on the launcher', async () => {
  const push = fakePush();
  await renderSession(fakeSession({}), push);
  expect(await screen.findByText(translate('floor.signIn.passwordAction'))).toBeTruthy();
  expect(push.start).not.toHaveBeenCalled();

  const signedIn = fakePush();
  await renderSession(
    fakeSession({ accessToken: jest.fn().mockResolvedValue(accessTokenFor('E0042')) }),
    signedIn,
  );
  expect(
    await screen.findByText(translate('shell.signIn.employeeCode', { code: 'E0042' })),
  ).toBeTruthy();
  expect(signedIn.start).toHaveBeenCalledTimes(1);
});

it('PUSH-T03 TC2 sign-out removes the push token before the session is cleared', async () => {
  const order: string[] = [];
  const push = fakePush();
  push.stop = jest.fn().mockImplementation(async () => {
    order.push('push stopped');
  });
  const session = fakeSession({
    accessToken: jest.fn().mockResolvedValue(accessTokenFor('E0042')),
    signOut: jest.fn().mockImplementation(async () => {
      order.push('session cleared');
      return { signedOut: true, revokeFailed: false };
    }),
  });
  await renderSession(session, push);
  await fireEvent.press(await screen.findByText(translate('shell.user.signOut')));
  expect(await screen.findByText(translate('floor.signIn.passwordAction'))).toBeTruthy();
  expect(order).toEqual(['push stopped', 'session cleared']);
});

it('PUSH-T03 TC3 a tap naming an unknown screen leaves the signed-in person on home', async () => {
  let openScreen: (screen: string | undefined) => void = () => undefined;
  const session = fakeSession({
    accessToken: jest.fn().mockResolvedValue(accessTokenFor('E0042')),
  });
  await render(
    <MobileUiProvider>
      <FieldSession
        session={session}
        settings={settings}
        openPush={(open) => {
          openScreen = open;
          return fakePush();
        }}
      />
    </MobileUiProvider>,
  );
  expect(
    await screen.findByText(translate('shell.signIn.employeeCode', { code: 'E0042' })),
  ).toBeTruthy();
  await act(async () => openScreen('gate-pass'));
  expect(screen.getByText(translate('shell.signIn.employeeCode', { code: 'E0042' }))).toBeTruthy();
});

it('APP-FA02 TC4 the launcher strip says Offline while the server cannot be reached', async () => {
  serverIs(false);
  await renderSession(fakeSession({}));
  expect(await screen.findByText(translate('shell.connection.offline'))).toBeTruthy();
  expect(screen.queryByText(translate('shell.connection.online'))).toBeNull();
});

it('APP-FA02 TC4 the launcher strip says Online while /health answers', async () => {
  await renderSession(fakeSession({}));
  expect(await screen.findByText(translate('shell.connection.online'))).toBeTruthy();
});

it('APP-FA02 TC4 the signed-in home strip says Offline while the server cannot be reached', async () => {
  serverIs(false);
  await renderSession(
    fakeSession({ accessToken: jest.fn().mockResolvedValue(accessTokenFor('E0042')) }),
  );
  expect(await screen.findByText(translate('shell.connection.offline'))).toBeTruthy();
});
