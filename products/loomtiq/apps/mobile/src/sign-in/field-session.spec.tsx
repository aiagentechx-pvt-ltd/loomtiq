import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { AppState, BackHandler, type AppStateStatus } from 'react-native';
import { translate } from '@loomtiq/i18n';
import {
  SignInError,
  type DeviceCredentialStore,
  type PushRegistration,
  type SignInSession,
} from '@loomtiq/mobile-kit';
import { MobileUiProvider } from '@loomtiq/mobile-ui';
import { Home } from '../home/home';
import * as routes from '../navigation/routes';
import * as openScreen from '../push/open-screen';
import { greetingOf } from '../testing/floor-sign-in-test-kit';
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

/** A handheld that was never enrolled. */
const deviceStore: DeviceCredentialStore = {
  read: async () => null,
  write: async () => undefined,
  clear: async () => undefined,
};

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

/** The home greets the person; the name is the employee code until the working context answers. */
const signedInText = () => greetingOf('E0042');

/** Sign out is in the menu the header's first button opens. */
async function pressSignOutInMenu() {
  await fireEvent.press(screen.getByLabelText(translate('floor.frame.openMenu')));
  await fireEvent.press(screen.getByText(translate('shell.user.signOut')));
}

beforeEach(() => serverIs(true));

afterEach(() => jest.restoreAllMocks());

async function renderSession(session: SignInSession, push: PushRegistration = fakePush()) {
  const openPush = () => push;
  await render(
    <MobileUiProvider>
      <FieldSession
        session={session}
        settings={settings}
        deviceStore={deviceStore}
        openPush={openPush}
      />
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
  expect(await screen.findByText(signedInText())).toBeTruthy();
  await pressSignOutInMenu();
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

it('APP-FA11 TC1 an unenrolled device shows the badge card, tap row and recent heading, each off with its reason', async () => {
  await renderSession(fakeSession({}));
  expect(await screen.findByText(translate('floor.signIn.scanTitle'))).toBeTruthy();
  expect(
    screen.getByText(translate('floor.signIn.off.badgeCard'), { includeHiddenElements: true }),
  ).toBeTruthy();
  expect(screen.getByTestId('viewfinder-card').props.accessibilityState).toMatchObject({
    disabled: true,
  });
  expect(screen.getByText(translate('floor.nfc.title'))).toBeTruthy();
  expect(
    screen.getByText(translate('floor.signIn.off.tapRow'), { includeHiddenElements: true }),
  ).toBeTruthy();
  expect(screen.getByText(translate('floor.recent.title'))).toBeTruthy();
  expect(
    screen.getByText(translate('floor.signIn.off.recent'), { includeHiddenElements: true }),
  ).toBeTruthy();
  expect(
    screen.getByRole('button', { name: new RegExp(translate('floor.nfc.title')) }).props
      .accessibilityState,
  ).toMatchObject({
    disabled: true,
  });
});

it('APP-FA11 TC2 the password route still starts the sign-in beside the turned-off parts', async () => {
  const session = fakeSession({});
  await renderSession(session);
  await fireEvent.press(await screen.findByText(translate('floor.signIn.passwordAction')));
  expect(session.signIn).toHaveBeenCalledTimes(1);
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
  expect(await screen.findByText(signedInText())).toBeTruthy();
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
  await screen.findByText(signedInText());
  await pressSignOutInMenu();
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
        deviceStore={deviceStore}
        openPush={(open) => {
          openScreen = open;
          return fakePush();
        }}
      />
    </MobileUiProvider>,
  );
  expect(await screen.findByText(signedInText())).toBeTruthy();
  await act(async () => openScreen('gate-pass'));
  expect(screen.getByText(signedInText())).toBeTruthy();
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

const IDLE_MINUTES = settings.deviceIdleMinutes;
const MILLISECONDS_PER_MINUTE = 60_000;

const signedInSession = (overrides: Partial<SignInSession> = {}) =>
  fakeSession({ accessToken: jest.fn().mockResolvedValue(accessTokenFor('E0042')), ...overrides });

async function advanceMinutes(minutes: number) {
  await act(async () => {
    await jest.advanceTimersByTimeAsync(minutes * MILLISECONDS_PER_MINUTE);
  });
}

/** Collects the app-state listeners; the returned function sends them the 'active' event. */
function captureAppStateChanges(): () => void {
  let appStateChanges: Array<(state: AppStateStatus) => void> = [];
  jest.spyOn(AppState, 'addEventListener').mockImplementation((_event, onChange) => {
    appStateChanges.push(onChange);
    return {
      remove: () => {
        appStateChanges = appStateChanges.filter((registered) => registered !== onChange);
      },
    };
  });
  return () => appStateChanges.forEach((onChange) => onChange('active'));
}

/** A push registration whose stop stays open until `finishPushStop` is called. */
function pushStoppingLater() {
  let finishPushStop: () => void = () => undefined;
  const push = fakePush();
  push.stop = jest.fn().mockReturnValue(new Promise<void>((resolve) => (finishPushStop = resolve)));
  return { push, finishPushStop: () => finishPushStop() };
}

describe('idle sign-out', () => {
  beforeEach(() => jest.useFakeTimers());
  afterEach(() => jest.useRealTimers());

  it('APP-FA03 TC1 after the idle minutes push stops, then the session clears, then the launcher says why', async () => {
    const order: string[] = [];
    const push = fakePush();
    push.stop = jest.fn().mockImplementation(async () => order.push('push stopped'));
    const session = signedInSession({
      signOut: jest.fn().mockImplementation(async () => {
        order.push('session cleared');
        return { signedOut: true, revokeFailed: false };
      }),
    });
    await renderSession(session, push);
    expect(await screen.findByText(signedInText())).toBeTruthy();

    await advanceMinutes(IDLE_MINUTES);

    expect(order).toEqual(['push stopped', 'session cleared']);
    expect(
      await screen.findByText(translate('floor.idle.signedOut', { minutes: IDLE_MINUTES })),
    ).toBeTruthy();
    expect(screen.getByText(translate('floor.signIn.passwordAction'))).toBeTruthy();
  });

  it('APP-FA03 TC2 a touch restarts the idle deadline', async () => {
    const session = signedInSession();
    await renderSession(session);
    expect(await screen.findByText(signedInText())).toBeTruthy();

    await advanceMinutes(IDLE_MINUTES - 1);
    await fireEvent(screen.getByTestId('idle-touch-capture'), 'startShouldSetResponderCapture');
    await advanceMinutes(IDLE_MINUTES - 1);
    expect(session.signOut).not.toHaveBeenCalled();

    await advanceMinutes(1);
    expect(session.signOut).toHaveBeenCalledTimes(1);
  });

  it('APP-FA03 TC3 coming back from the background past the deadline signs out', async () => {
    const returnToApp = captureAppStateChanges();
    const session = signedInSession();
    await renderSession(session);
    expect(await screen.findByText(signedInText())).toBeTruthy();

    // The phone slept: the clock moved on and no timer ran.
    jest.setSystemTime(Date.now() + (IDLE_MINUTES + 1) * MILLISECONDS_PER_MINUTE);
    await act(async () => returnToApp());

    expect(session.signOut).toHaveBeenCalledTimes(1);
    expect(
      await screen.findByText(translate('floor.idle.signedOut', { minutes: IDLE_MINUTES })),
    ).toBeTruthy();
  });

  it('APP-FA03 TC5 an overdue timer and a return from the background sign out once', async () => {
    const returnToApp = captureAppStateChanges();
    const { push, finishPushStop } = pushStoppingLater();
    const session = signedInSession();
    await renderSession(session, push);
    expect(await screen.findByText(signedInText())).toBeTruthy();

    await advanceMinutes(IDLE_MINUTES);
    await act(async () => returnToApp());
    await act(async () => finishPushStop());

    expect(push.stop).toHaveBeenCalledTimes(1);
    expect(session.signOut).toHaveBeenCalledTimes(1);
  });

  it('APP-FA03 TC5 pressing Sign out while the idle sign-out runs signs out once and says why', async () => {
    const { push, finishPushStop } = pushStoppingLater();
    const session = signedInSession();
    await renderSession(session, push);
    expect(await screen.findByText(signedInText())).toBeTruthy();

    await advanceMinutes(IDLE_MINUTES);
    await pressSignOutInMenu();
    await act(async () => finishPushStop());

    expect(push.stop).toHaveBeenCalledTimes(1);
    expect(session.signOut).toHaveBeenCalledTimes(1);
    expect(
      await screen.findByText(translate('floor.idle.signedOut', { minutes: IDLE_MINUTES })),
    ).toBeTruthy();
  });

  it('APP-FA03 TC6 a sign-out that fails leaves the person signed in and is tried again a minute later', async () => {
    const session = signedInSession({
      signOut: jest
        .fn()
        .mockRejectedValueOnce(new Error('network down'))
        .mockResolvedValue({ signedOut: true, revokeFailed: false }),
    });
    await renderSession(session);
    expect(await screen.findByText(signedInText())).toBeTruthy();

    await advanceMinutes(IDLE_MINUTES);
    expect(session.signOut).toHaveBeenCalledTimes(1);
    expect(screen.getByText(signedInText())).toBeTruthy();

    await advanceMinutes(1);
    expect(session.signOut).toHaveBeenCalledTimes(2);
    expect(
      await screen.findByText(translate('floor.idle.signedOut', { minutes: IDLE_MINUTES })),
    ).toBeTruthy();
  });

  it('APP-FA03 TC4 on the launcher no idle sign-out runs', async () => {
    const push = fakePush();
    const session = fakeSession({});
    await renderSession(session, push);
    expect(await screen.findByText(translate('floor.signIn.passwordAction'))).toBeTruthy();

    await advanceMinutes(IDLE_MINUTES * 2);

    expect(push.stop).not.toHaveBeenCalled();
    expect(session.signOut).not.toHaveBeenCalled();
    expect(
      screen.queryByText(translate('floor.idle.signedOut', { minutes: IDLE_MINUTES })),
    ).toBeNull();
  });

  it('APP-FA03 TC4 no timer is left when the app is closed', async () => {
    const session = signedInSession();
    await renderSession(session);
    expect(await screen.findByText(signedInText())).toBeTruthy();
    await screen.unmount();

    await advanceMinutes(IDLE_MINUTES * 2);

    expect(session.signOut).not.toHaveBeenCalled();
  });
});

describe('route stack in the session', () => {
  const RECEIPT_ID = '0190a3c4-0000-7000-8000-000000000101';
  const backListeners = new Set<() => boolean>();
  let openTapped: (screen: string | undefined) => void = () => undefined;

  /** The unloading screen a tapped notification opens reads its delivery: the server has none of it. */
  function deliveryIsNotFound() {
    jest.spyOn(globalThis, 'fetch').mockImplementation((address) =>
      Promise.resolve(
        String(address).includes('/v1/purchasing/')
          ? new Response(JSON.stringify({ code: 'WRITE-002', message: 'Not found.' }), {
              status: 404,
            })
          : ({ ok: true } as Response),
      ),
    );
  }

  beforeEach(() => {
    deliveryIsNotFound();
    backListeners.clear();
    jest.spyOn(BackHandler, 'addEventListener').mockImplementation((_event, listener) => {
      backListeners.add(listener);
      return { remove: () => backListeners.delete(listener) };
    });
  });

  async function renderWithTaps(session: SignInSession) {
    await render(
      <MobileUiProvider>
        <FieldSession
          session={session}
          settings={settings}
          deviceStore={deviceStore}
          openPush={(open) => {
            openTapped = open;
            return fakePush();
          }}
        />
      </MobileUiProvider>,
    );
  }

  it('APP-FA01 TC3 signing out removes the Back listener and a new sign-in starts on home', async () => {
    // The menu with Sign out is on home: a pushed route that draws home keeps it reachable.
    jest.spyOn(routes, 'screenFor').mockReturnValue(Home);
    jest
      .spyOn(openScreen, 'routeForScreen')
      .mockReturnValue({ name: 'receiving', goodsReceiptId: RECEIPT_ID });
    const session = signedInSession();
    await renderWithTaps(session);
    expect(await screen.findByText(signedInText())).toBeTruthy();

    await act(async () => openTapped('gate.arrivals'));
    expect(backListeners.size).toBe(1);

    await pressSignOutInMenu();
    expect(await screen.findByText(translate('floor.signIn.passwordAction'))).toBeTruthy();
    expect(backListeners.size).toBe(0);

    await fireEvent.press(screen.getByText(translate('floor.signIn.passwordAction')));
    expect(await screen.findByText(signedInText())).toBeTruthy();
    expect(backListeners.size).toBe(0);
  });

  it('APP-FA01 TC3 a tapped notification is ignored while nobody is signed in', async () => {
    jest
      .spyOn(openScreen, 'routeForScreen')
      .mockReturnValue({ name: 'receiving', goodsReceiptId: RECEIPT_ID });
    await renderWithTaps(
      signedInSession({
        accessToken: jest.fn().mockRejectedValue(new SignInError('signed-out', 'signed out')),
      }),
    );
    expect(await screen.findByText(translate('floor.signIn.passwordAction'))).toBeTruthy();

    await act(async () => openTapped('gate.arrivals'));

    expect(backListeners.size).toBe(0);
  });

  it('APP-FA08 TC3 a gate.arrivals tap opens the picker, and a second tap on the open picker reads the deliveries again', async () => {
    const board = jest.spyOn(globalThis, 'fetch').mockImplementation((address) =>
      Promise.resolve(
        String(address).includes('/inbound-board')
          ? ({
              ok: true,
              status: 200,
              json: () => Promise.resolve({ ['data']: { rows: [], nextPageToken: null } }),
            } as Response)
          : ({ ok: true } as Response),
      ),
    );
    // The home reads the board too, for its count of the deliveries expected today.
    const boardReads = () =>
      board.mock.calls.filter(([address]) => String(address).includes('stage=unloading')).length;
    await renderWithTaps(signedInSession());
    expect(await screen.findByText(signedInText())).toBeTruthy();

    await act(async () => openTapped('gate.arrivals'));
    expect(await screen.findByText(translate('floor.receive.empty'))).toBeTruthy();
    expect(boardReads()).toBe(1);

    await act(async () => openTapped('gate.arrivals'));
    await waitFor(() => expect(boardReads()).toBe(2));
    expect(await screen.findByText(translate('floor.receive.empty'))).toBeTruthy();
    await act(async () => {
      expect([...backListeners].at(-1)?.()).toBe(true);
    });
    expect(await screen.findByText(signedInText())).toBeTruthy();
  });

  it('APP-FA01 TC3 tapping the same notification twice does not stack the route twice', async () => {
    jest
      .spyOn(openScreen, 'routeForScreen')
      .mockReturnValue({ name: 'receiving', goodsReceiptId: RECEIPT_ID });
    await renderWithTaps(signedInSession());
    expect(await screen.findByText(signedInText())).toBeTruthy();

    await act(async () => openTapped('gate.arrivals'));
    await act(async () => openTapped('gate.arrivals'));
    await act(async () => {
      expect([...backListeners].at(-1)?.()).toBe(true);
    });

    expect(backListeners.size).toBe(0);
  });
});
