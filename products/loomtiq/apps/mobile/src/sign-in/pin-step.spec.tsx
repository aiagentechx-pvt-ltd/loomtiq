import { act, fireEvent, screen } from '@testing-library/react-native';
import { AccessibilityInfo, BackHandler } from 'react-native';
import { translate, type MessageKey } from '@loomtiq/i18n';
import { SignInErrorCode, type SignInError } from '@loomtiq/mobile-kit';
import {
  BADGE,
  DEVICE_CODE,
  PIN,
  accessTokenFor,
  deviceIs,
  emptyDots,
  enrolled,
  enterPin,
  quietPush,
  pressHardwareBack,
  homeOf,
  openLauncher,
  refusal,
  revoked,
  scanBadge,
  sessionHolding,
  shows,
  signInWithPin,
} from '../testing/floor-sign-in-test-kit';

jest.mock('@loomtiq/mobile-kit/device', () => ({ BarcodeCamera: () => null }));

function watchedPush() {
  const push = quietPush();
  jest.spyOn(push, 'start');
  jest.spyOn(push, 'stop');
  return jest.mocked(push);
}

/** The kit's session with every call watched, so a test can change its answers. */
function sessionOf(holder?: string) {
  const session = sessionHolding(holder);
  jest.spyOn(session, 'signIn');
  jest.spyOn(session, 'accessToken');
  jest.spyOn(session, 'signOut');
  jest.spyOn(session, 'signInOnDevice');
  jest.spyOn(session, 'setPinOnDevice');
  return jest.mocked(session);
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
  const backHandlers = jest.spyOn(BackHandler, 'addEventListener');
  const session = sessionOf();
  await openLauncher(session);
  await scanBadge();
  await fireEvent.press(await screen.findByLabelText(translate('floor.frame.back')));
  expect(await shows('floor.signIn.scanTitle')).toBeTruthy();
  await scanBadge();
  await shows('floor.pin.title');
  await pressHardwareBack(backHandlers.mock.lastCall?.[1]);
  expect(await shows('floor.signIn.scanTitle')).toBeTruthy();

  session.signInOnDevice.mockReturnValue(new Promise(() => undefined));
  await signInWithPin();
  expect(screen.queryByLabelText(translate('floor.frame.back'))).toBeNull();
  await pressHardwareBack(backHandlers.mock.lastCall?.[1]);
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

it('#647 TC2 a launcher read that ends after the badge scan does not take the PIN step away', async () => {
  let answerLateRead: (answer: Response) => void = () => undefined;
  await openLauncher(sessionOf());
  await scanBadge();
  await shows('floor.pin.title');
  // Back on the launcher the device is read again, and the last good answer keeps the badge card on.
  deviceIs(() => new Promise<Response>((resolve) => (answerLateRead = resolve)));
  await fireEvent.press(screen.getByLabelText(translate('floor.frame.back')));
  await scanBadge();
  await act(async () => answerLateRead(revoked()));
  expect(await shows('floor.pin.title')).toBeTruthy();
  expect(emptyDots()).toHaveLength(4);
});

it('#647 TC2 a device found revoked at the moment of the badge scan shows the launcher, not an empty screen', async () => {
  let answerLateRead: (answer: Response) => void = () => undefined;
  await openLauncher(sessionOf());
  await scanBadge();
  await shows('floor.pin.title');
  deviceIs(() => new Promise<Response>((resolve) => (answerLateRead = resolve)));
  await fireEvent.press(screen.getByLabelText(translate('floor.frame.back')));
  const catcher = screen.getByTestId('scan-catcher', { includeHiddenElements: true });
  await act(async () => {
    answerLateRead(revoked());
    // Enough turns for the answer to be read, all before the launcher is drawn again.
    for (let turn = 0; turn < 20; turn += 1) {
      await Promise.resolve();
    }
    catcher.props.onSubmitEditing({ nativeEvent: { text: BADGE } });
  });
  expect(await shows('floor.device.noLongerEnrolled')).toBeTruthy();
});

it('#647 TC2 with no readable device code nothing is sent, and the launcher says so', async () => {
  const session = sessionOf();
  const read = jest.fn(async () => ({ secret: DEVICE_CODE }));
  await openLauncher(session, {
    deviceStore: { read, write: async () => undefined, clear: async () => undefined },
  });
  await scanBadge();
  await shows('floor.pin.title');
  read.mockRejectedValue(new Error('secure storage is locked'));
  await enterPin(PIN);
  expect(await shows('floor.device.storeFailed')).toBeTruthy();
  expect(session.signInOnDevice).not.toHaveBeenCalled();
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

    // Leaving the step does not end the wait.
    await fireEvent.press(screen.getByLabelText(translate('floor.frame.back')));
    await scanBadge();
    expect(await shows('floor.pin.tryLater')).toBeTruthy();
    await enterPin(PIN);
    expect(session.signInOnDevice).toHaveBeenCalledTimes(1);

    await act(async () => jest.advanceTimersByTimeAsync(1000));
    await enterPin(PIN);
    expect(session.signInOnDevice).toHaveBeenCalledTimes(2);
  } finally {
    jest.useRealTimers();
  }
});

/** Records the order in which the push stops, the old session ends and the new one starts. */
function recordOrder(session: ReturnType<typeof sessionOf>, push: ReturnType<typeof watchedPush>) {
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
  const push = watchedPush();
  const order = recordOrder(session, push);
  await openLauncher(session, { push });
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
  const push = watchedPush();
  const order = recordOrder(session, push);
  session.accessToken.mockRejectedValueOnce(refusal(SignInErrorCode.providerFailed));
  await openLauncher(session, { push });
  await signInWithPin();
  expect(await homeOf('E0042')).toBeTruthy();
  expect(order).toEqual(['push stopped', 'session ended', 'signed in']);
});

it('#647 TC5 when the session left on the device cannot be ended, nobody is signed in', async () => {
  const session = sessionOf();
  session.signOut.mockRejectedValue(new Error('secure storage is locked'));
  await openLauncher(session);
  await signInWithPin();
  expect(await shows('floor.pin.notFinished')).toBeTruthy();
  expect(session.signInOnDevice).not.toHaveBeenCalled();
});

it('#647 TC5 tokens that name nobody are cleared and nobody is signed in', async () => {
  const session = sessionOf();
  await openLauncher(session);
  await scanBadge();
  await shows('floor.pin.title');
  session.accessToken.mockResolvedValue('not a token');
  await enterPin(PIN);
  expect(await shows('floor.pin.notFinished')).toBeTruthy();
  // Once before the sign-in, for a session left on the device, and once for the new tokens.
  expect(session.signOut).toHaveBeenCalledTimes(2);
});

it('#647 TC6 the password route still signs in on a device that is not enrolled, and the device is not read meanwhile', async () => {
  const session = sessionOf();
  let finishPassword: () => void = () => undefined;
  session.signIn.mockReturnValue(
    new Promise((resolve) => (finishPassword = () => resolve(undefined))),
  );
  const read = jest.fn(async () => null);
  await openLauncher(session, {
    deviceStore: { read, write: async () => undefined, clear: async () => undefined },
  });
  await fireEvent.press(await shows('floor.signIn.passwordAction'));
  expect(await shows('shell.signIn.signingIn')).toBeTruthy();
  expect(read).toHaveBeenCalledTimes(1);

  session.accessToken.mockResolvedValue(accessTokenFor('E0042'));
  await act(async () => finishPassword());
  expect(await homeOf('E0042')).toBeTruthy();
});
