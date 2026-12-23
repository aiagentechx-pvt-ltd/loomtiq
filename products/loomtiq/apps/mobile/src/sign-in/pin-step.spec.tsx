import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { AccessibilityInfo, BackHandler } from 'react-native';
import { translate, type MessageKey } from '@loomtiq/i18n';
import {
  SignInError,
  SignInErrorCode,
  type DeviceSignInResult,
  type PushRegistration,
  type SignInSession,
} from '@loomtiq/mobile-kit';
import { MobileUiProvider } from '@loomtiq/mobile-ui';
import { FieldSession } from './field-session';

jest.mock('@loomtiq/mobile-kit/device', () => ({ BarcodeCamera: () => null }));

const DEVICE_CODE = 'device-code-of-the-gate-handheld';
const BADGE = 'lq1.V2hhdCBhIHNlY3JldCB0b2tlbiE';
const PIN = '4827';
const NEW_PIN = '7305';
const TICKET = 'change-ticket';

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

const deviceAnswer = {
  locationLabel: 'Fabric store door',
  branchId: 'branch-1',
  pinLength: 4,
  codePinAllowed: true,
  idleMinutes: 5,
  absoluteHours: 12,
  recent: [],
};

const signedOut = () => new SignInError(SignInErrorCode.signedOut, 'signed out');
const refusal = (code: SignInError['code'], retryAfterSeconds?: number) =>
  new SignInError(code, 'refused', retryAfterSeconds);

function accessTokenFor(employeeCode: string): string {
  return `header.${btoa(JSON.stringify({ login_id: employeeCode }))}.signature`;
}

/** A sign-in session whose vault holds the token of `holder`, or none. */
function sessionOf(holder?: string) {
  let signedInAs = holder;
  const session = {
    signIn: jest.fn(async () => undefined),
    accessToken: jest.fn(async () => {
      if (signedInAs === undefined) {
        throw signedOut();
      }
      return accessTokenFor(signedInAs);
    }),
    signOut: jest.fn(async () => {
      signedInAs = undefined;
      return { signedOut: true as const, revokeFailed: false };
    }),
    signInOnDevice: jest.fn(async (): Promise<DeviceSignInResult> => {
      signedInAs = 'E0042';
      return { kind: 'signed-in' };
    }),
    setPinOnDevice: jest.fn(async () => {
      signedInAs = 'E0042';
    }),
  } satisfies SignInSession;
  return session;
}

/** The device read answers with `device`; every other call is the strip's `/health`. */
function deviceIs(device: () => Response) {
  jest
    .spyOn(globalThis, 'fetch')
    .mockImplementation(async (address) =>
      String(address).endsWith('/floor/device') ? device() : new Response('{}'),
    );
}
const enrolled = (changes = {}) => new Response(JSON.stringify({ ...deviceAnswer, ...changes }));
const revoked = () => new Response(JSON.stringify({ code: 'INVALID_DEVICE' }), { status: 401 });

const fakePush = () =>
  ({
    start: jest.fn(async () => undefined),
    stop: jest.fn(async () => undefined),
  }) satisfies PushRegistration;

async function openLauncher(session: SignInSession, push: PushRegistration = fakePush()) {
  await render(
    <MobileUiProvider>
      <FieldSession
        session={session}
        settings={settings}
        deviceStore={{
          read: async () => ({ secret: DEVICE_CODE }),
          write: async () => undefined,
          clear: async () => undefined,
        }}
        openPush={() => push}
      />
    </MobileUiProvider>,
  );
}

async function scanBadge() {
  const catcher = await screen.findByTestId('scan-catcher', { includeHiddenElements: true });
  await fireEvent(catcher, 'submitEditing', { nativeEvent: { text: BADGE } });
}

async function enterPin(pin: string) {
  for (const digit of pin) {
    await fireEvent.press(screen.getByRole('button', { name: digit }));
  }
}

const shows = (key: MessageKey) => screen.findByText(translate(key));
const emptyDots = () => screen.queryAllByTestId('pin-dot-empty');
const homeOf = (employeeCode: string) =>
  screen.findByText(translate('floor.home.greeting', { name: employeeCode }));

/** Scans the badge and enters the PIN. */
async function signInWithPin() {
  await scanBadge();
  await shows('floor.pin.title');
  await enterPin(PIN);
}

beforeEach(() => deviceIs(enrolled));
afterEach(() => jest.restoreAllMocks());

it('#647 TC1 a scanned badge opens a pad of the policy length, and the full PIN signs in and shows the home', async () => {
  deviceIs(() => enrolled({ pinLength: 6 }));
  const session = sessionOf();
  await openLauncher(session);
  await scanBadge();
  await shows('floor.pin.title');
  expect(emptyDots()).toHaveLength(6);

  await enterPin('482751');
  expect(await homeOf('E0042')).toBeTruthy();
  expect(session.signInOnDevice.mock.calls).toEqual([
    [{ deviceCredential: DEVICE_CODE, person: { badgeToken: BADGE }, pin: '482751' }],
  ]);
});

it('#647 TC1 a second full PIN during the call is not sent', async () => {
  const session = sessionOf();
  session.signInOnDevice.mockReturnValue(new Promise(() => undefined));
  await openLauncher(session);
  await signInWithPin();
  expect(await shows('shell.signIn.signingIn')).toBeTruthy();
  await enterPin(PIN);
  expect(session.signInOnDevice).toHaveBeenCalledTimes(1);
});

it('#647 TC1 Back goes to the launcher, but not while the call runs', async () => {
  const pressBack = jest.spyOn(BackHandler, 'addEventListener');
  const session = sessionOf();
  await openLauncher(session);
  await scanBadge();
  await fireEvent.press(await screen.findByLabelText(translate('floor.frame.back')));
  expect(await shows('floor.signIn.scanTitle')).toBeTruthy();

  session.signInOnDevice.mockReturnValue(new Promise(() => undefined));
  await signInWithPin();
  expect(screen.queryByLabelText(translate('floor.frame.back'))).toBeNull();
  await act(async () => pressBack.mock.lastCall?.[1]());
  expect(await shows('floor.pin.title')).toBeTruthy();
});

it('#647 TC2 a PIN that is not accepted gives one neutral message, spoken each time, and an empty pad', async () => {
  const announce = jest.spyOn(AccessibilityInfo, 'announceForAccessibility');
  const session = sessionOf();
  session.signInOnDevice.mockRejectedValue(refusal(SignInErrorCode.invalidLogin));
  await openLauncher(session);
  await signInWithPin();
  expect(await shows('floor.pin.wrong')).toBeTruthy();
  expect(emptyDots()).toHaveLength(4);

  await enterPin(PIN);
  await shows('floor.pin.wrong');
  expect(session.signInOnDevice).toHaveBeenCalledTimes(2);
  const spoken = announce.mock.calls.filter(([text]) => text === translate('floor.pin.wrong'));
  expect(spoken).toHaveLength(2);
});

it('#647 TC2 a device that was revoked goes back to the launcher, which says so', async () => {
  const session = sessionOf();
  session.signInOnDevice.mockImplementation(async () => {
    deviceIs(revoked);
    throw refusal(SignInErrorCode.invalidLogin);
  });
  await openLauncher(session);
  await signInWithPin();
  expect(await shows('floor.device.noLongerEnrolled')).toBeTruthy();
});

it.each<[string, SignInError['code'], MessageKey]>([
  ['a login that is not active', SignInErrorCode.accessNotActive, 'floor.pin.notActive'],
  ['a network that is down', SignInErrorCode.providerFailed, 'floor.pin.notFinished'],
  ['a busy service', SignInErrorCode.serverBusy, 'floor.pin.notFinished'],
])('#647 TC2 %s has its own message', async (_name, code, messageKey) => {
  const session = sessionOf();
  session.signInOnDevice.mockRejectedValue(refusal(code));
  await openLauncher(session);
  await signInWithPin();
  expect(await shows(messageKey)).toBeTruthy();
});

it.each([
  ['the time the service names', 8, 8],
  ['a minute when it names none', undefined, 60],
])('#647 TC3 after too many sign-ins the pad is off for %s', async (_name, named, seconds) => {
  const session = sessionOf();
  session.signInOnDevice.mockRejectedValueOnce(refusal(SignInErrorCode.throttled, named));
  await openLauncher(session);
  await scanBadge();
  await shows('floor.pin.title');
  jest.useFakeTimers();
  try {
    await enterPin(PIN);
    expect(await shows('floor.pin.tryLater')).toBeTruthy();
    await act(async () => jest.advanceTimersByTimeAsync((seconds - 1) * 1000));
    await enterPin(PIN);
    expect(session.signInOnDevice).toHaveBeenCalledTimes(1);

    await act(async () => jest.advanceTimersByTimeAsync(1000));
    await enterPin(PIN);
    expect(session.signInOnDevice).toHaveBeenCalledTimes(2);
  } finally {
    jest.useRealTimers();
  }
});

/** Signs in with a temporary PIN and waits for the set-PIN step. */
async function openSetPinStep(session: ReturnType<typeof sessionOf>) {
  session.signInOnDevice.mockResolvedValue({ kind: 'must-change-pin', changeTicket: TICKET });
  await openLauncher(session);
  await signInWithPin();
  await shows('floor.enrol.title');
}

async function chooseNewPin() {
  await enterPin(NEW_PIN);
  await shows('floor.enrol.confirm');
  await enterPin(NEW_PIN);
}

it('#647 TC4 after a temporary PIN the person sets their own, enters it again and is signed in', async () => {
  const session = sessionOf();
  await openSetPinStep(session);
  await chooseNewPin();
  expect(await homeOf('E0042')).toBeTruthy();
  expect(session.setPinOnDevice.mock.calls).toEqual([
    [{ deviceCredential: DEVICE_CODE, changeTicket: TICKET, newPin: NEW_PIN }],
  ]);
});

it('#647 TC4 two PINs that differ start the choice over and send nothing', async () => {
  const session = sessionOf();
  await openSetPinStep(session);
  await enterPin(NEW_PIN);
  await shows('floor.enrol.confirm');
  await enterPin(PIN);
  expect(await shows('floor.enrol.mismatch')).toBeTruthy();
  expect(screen.getByText(translate('floor.enrol.hint'))).toBeTruthy();
  expect(session.setPinOnDevice).not.toHaveBeenCalled();
});

it.each<[SignInError['code'], MessageKey]>([
  [SignInErrorCode.pinTooSimple, 'floor.enrol.tooSimple'],
  [SignInErrorCode.pinSameAsTemporary, 'floor.enrol.sameAsTemporary'],
  [SignInErrorCode.pinChangeRefused, 'floor.enrol.refused'],
  [SignInErrorCode.providerFailed, 'floor.enrol.notSaved'],
])(
  '#647 TC4 a new PIN refused as %s says why and can be chosen again',
  async (code, messageKey) => {
    const session = sessionOf();
    await openSetPinStep(session);
    session.setPinOnDevice.mockRejectedValueOnce(refusal(code));
    await chooseNewPin();
    expect(await shows(messageKey)).toBeTruthy();

    await chooseNewPin();
    expect(await homeOf('E0042')).toBeTruthy();
  },
);

it('#647 TC4 when the PIN length changed, the pad takes the new length', async () => {
  const session = sessionOf();
  await openSetPinStep(session);
  deviceIs(() => enrolled({ pinLength: 6 }));
  session.setPinOnDevice.mockRejectedValueOnce(refusal(SignInErrorCode.pinWrongLength));
  await chooseNewPin();
  expect(await shows('floor.enrol.wrongLength')).toBeTruthy();
  expect(emptyDots()).toHaveLength(6);
});

it('#647 TC4 when no clear answer comes, the person is told the PIN may be set and is not asked for another', async () => {
  const session = sessionOf();
  await openSetPinStep(session);
  session.setPinOnDevice.mockRejectedValue(refusal(SignInErrorCode.pinResultUnknown));
  await chooseNewPin();
  expect(await shows('floor.enrol.maybeSet')).toBeTruthy();
  expect(emptyDots()).toHaveLength(0);
  await fireEvent.press(screen.getByText(translate('floor.device.done')));
  expect(await shows('floor.signIn.scanTitle')).toBeTruthy();
});

it('#647 TC4 leaving the set-PIN step asks first, because the temporary PIN is used up', async () => {
  await openSetPinStep(sessionOf());
  await fireEvent.press(screen.getByLabelText(translate('floor.frame.back')));
  await fireEvent.press(await shows('floor.enrol.stay'));
  expect(screen.queryByText(translate('floor.enrol.leaveHint'))).toBeNull();
  expect(screen.getByText(translate('floor.enrol.title'))).toBeTruthy();

  await fireEvent.press(screen.getByLabelText(translate('floor.frame.back')));
  await fireEvent.press(await shows('floor.enrol.leave'));
  expect(await shows('floor.signIn.scanTitle')).toBeTruthy();
});

/** Records the order in which the push stops, the old session ends and the new one starts. */
function recordOrder(session: ReturnType<typeof sessionOf>, push: ReturnType<typeof fakePush>) {
  const order: string[] = [];
  const { signOut, signInOnDevice } = session;
  const endSession = signOut.getMockImplementation();
  const startSession = signInOnDevice.getMockImplementation();
  push.stop.mockImplementation(async () => {
    order.push('push stopped');
  });
  session.signOut.mockImplementation(async () => {
    order.push('session ended');
    return endSession?.() ?? { signedOut: true, revokeFailed: false };
  });
  session.signInOnDevice.mockImplementation(async () => {
    order.push('signed in');
    return startSession?.() ?? { kind: 'signed-in' };
  });
  return order;
}

it('#647 TC5 the next person after a sign-out gets their own home, and the first one has no push left', async () => {
  const session = sessionOf('E0007');
  const push = fakePush();
  const order = recordOrder(session, push);
  await openLauncher(session, push);
  await homeOf('E0007');
  await fireEvent.press(screen.getByLabelText(translate('floor.frame.openMenu')));
  await fireEvent.press(screen.getByText(translate('shell.user.signOut')));
  await signInWithPin();
  expect(await homeOf('E0042')).toBeTruthy();
  expect(order.slice(0, 2)).toEqual(['push stopped', 'session ended']);
  expect(order.at(-1)).toBe('signed in');
  expect(push.start).toHaveBeenCalledTimes(2);
});

it('#647 TC5 a session left by a start without network ends, with its push, before the next person signs in', async () => {
  const session = sessionOf('E0007');
  const push = fakePush();
  const order = recordOrder(session, push);
  session.accessToken.mockRejectedValueOnce(refusal(SignInErrorCode.providerFailed));
  await openLauncher(session, push);
  await signInWithPin();
  expect(await homeOf('E0042')).toBeTruthy();
  expect(order).toEqual(['push stopped', 'session ended', 'signed in']);
});

it('#647 TC5 tokens that name nobody are cleared and nobody is signed in', async () => {
  const session = sessionOf();
  await openLauncher(session);
  await scanBadge();
  await shows('floor.pin.title');
  session.accessToken.mockResolvedValue('not a token');
  await enterPin(PIN);
  expect(await shows('floor.pin.notFinished')).toBeTruthy();
  expect(session.signOut).toHaveBeenCalledTimes(2);
});

it('#647 TC6 the password route still signs in, and the badge card is off while its page is open', async () => {
  const session = sessionOf();
  let finishPassword: () => void = () => undefined;
  session.signIn.mockReturnValue(
    new Promise((resolve) => (finishPassword = () => resolve(undefined))),
  );
  await openLauncher(session);
  await screen.findByTestId('scan-catcher', { includeHiddenElements: true });
  await fireEvent.press(await shows('floor.signIn.passwordAction'));
  expect(screen.queryByTestId('scan-catcher', { includeHiddenElements: true })).toBeNull();

  session.accessToken.mockResolvedValue(accessTokenFor('E0042'));
  await act(async () => finishPassword());
  expect(await homeOf('E0042')).toBeTruthy();
});
