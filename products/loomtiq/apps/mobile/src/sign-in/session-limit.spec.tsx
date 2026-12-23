import { act, fireEvent, screen } from '@testing-library/react-native';
import { AccessibilityInfo, AppState } from 'react-native';
import { translate } from '@loomtiq/i18n';
import {
  deviceIs,
  enrolled,
  enterPin,
  homeOf,
  neverEnrolledStore,
  openLauncher,
  quietPush,
  refusal,
  scanBadge,
  sessionHolding,
  shows,
  signInWithPin,
} from '../testing/floor-sign-in-test-kit';

jest.mock('@loomtiq/mobile-kit/device', () => ({ BarcodeCamera: () => null }));

const SECONDS_PER_MINUTE = 60;
/** The policy of the test kit's device. */
const IDLE_MINUTES = 5;
const ABSOLUTE_HOURS = 12;

async function passSeconds(seconds: number) {
  await act(async () => jest.advanceTimersByTimeAsync(seconds * 1000));
}
const passMinutes = (minutes: number) => passSeconds(minutes * SECONDS_PER_MINUTE);
/** Answers whether the frame took the touch, so that nothing under it is pressed. */
const touchScreen = () =>
  fireEvent(screen.getByTestId('idle-touch-capture'), 'startShouldSetResponderCapture');
/** The phone slept: the clock moved on and no timer ran. */
async function wakeAfterMinutes(minutes: number) {
  const listeners = jest.mocked(AppState.addEventListener).mock.calls;
  jest.setSystemTime(Date.now() + minutes * SECONDS_PER_MINUTE * 1000);
  await act(async () => listeners.forEach(([, onChange]) => onChange('active')));
}
const warningShown = () => screen.queryByText(translate('floor.idle.warning')) !== null;

/** Someone signed in with a PIN on an enrolled device. */
async function signInAtDevice(push = quietPush()) {
  const session = sessionHolding();
  const signOut = jest.spyOn(session, 'signOut');
  await openLauncher(session, { push });
  await signInWithPin();
  await homeOf('E0042');
  signOut.mockClear();
  return { signOut };
}

beforeEach(() => {
  deviceIs(enrolled);
  jest.useFakeTimers();
});
afterEach(() => {
  jest.useRealTimers();
  jest.restoreAllMocks();
});

it('#651 TC1 after the idle minutes of the policy push stops, the session ends and the launcher says why', async () => {
  const order: string[] = [];
  const push = quietPush();
  const { signOut } = await signInAtDevice(push);
  jest.spyOn(push, 'stop').mockImplementation(async () => void order.push('push stopped'));
  signOut.mockImplementation(async () => {
    order.push('session ended');
    return { signedOut: true, revokeFailed: false };
  });
  await passMinutes(IDLE_MINUTES);
  expect(order).toEqual(['push stopped', 'session ended']);
  expect(
    await screen.findByText(translate('floor.idle.signedOut', { minutes: IDLE_MINUTES })),
  ).toBeTruthy();
});

it('#651 TC2 a scan restarts the idle time like a touch', async () => {
  const { signOut } = await signInAtDevice();
  await passMinutes(IDLE_MINUTES - 1);
  await fireEvent.changeText(screen.getByLabelText(translate('floor.dock.label')), 'P-1');
  await fireEvent.press(screen.getByLabelText(translate('floor.dock.submit')));
  await passMinutes(IDLE_MINUTES - 1);
  expect(signOut).not.toHaveBeenCalled();
});

it('#651 TC3 at the end of the longest time a working person is warned, then signed out', async () => {
  const { signOut } = await signInAtDevice();
  const touches = (ABSOLUTE_HOURS * SECONDS_PER_MINUTE) / (IDLE_MINUTES - 2);
  for (let touch = 1; touch < touches; touch += 1) {
    await passMinutes(IDLE_MINUTES - 2);
    await touchScreen();
  }
  expect(signOut).not.toHaveBeenCalled();
  await passMinutes(IDLE_MINUTES - 2 - 1);
  await touchScreen();
  expect(await shows('floor.idle.warningAbsolute')).toBeTruthy();
  expect(screen.queryByText(translate('floor.idle.stay'))).toBeNull();

  await passMinutes(1);
  expect(signOut).toHaveBeenCalledTimes(1);
  expect(await shows('floor.idle.signedOutAbsolute')).toBeTruthy();
});

it('#651 TC4 a touch after the limit does not save a session that slept past it', async () => {
  const { signOut } = await signInAtDevice();
  expect(await touchScreen()).toBe(false);
  jest.setSystemTime(Date.now() + (IDLE_MINUTES + 1) * SECONDS_PER_MINUTE * 1000);
  expect(await touchScreen()).toBe(true);
  await passSeconds(0);
  expect(signOut).toHaveBeenCalledTimes(1);
});

it('#651 TC4 coming back from the background past the limit signs out', async () => {
  jest.spyOn(AppState, 'addEventListener');
  const { signOut } = await signInAtDevice();
  await wakeAfterMinutes(IDLE_MINUTES + 1);
  expect(signOut).toHaveBeenCalledTimes(1);
});

it('#651 TC4 a temporary PIN left open while the handheld slept cannot be used by the next person', async () => {
  jest.spyOn(AppState, 'addEventListener');
  const session = sessionHolding();
  jest
    .spyOn(session, 'signInOnDevice')
    .mockResolvedValue({ kind: 'must-change-pin', changeTicket: 'ticket' });
  await openLauncher(session);
  await signInWithPin();
  await shows('floor.enrol.title');
  await wakeAfterMinutes(IDLE_MINUTES);
  expect(await shows('floor.signIn.scanTitle')).toBeTruthy();
});

it('#651 TC1 a clock that is set back gives no more than one full idle time again', async () => {
  const { signOut } = await signInAtDevice();
  jest.setSystemTime(Date.now() - 60 * SECONDS_PER_MINUTE * 1000);
  await passMinutes(IDLE_MINUTES * 2);
  expect(signOut).toHaveBeenCalledTimes(1);
});

it('#651 TC4 a scan after the limit is not sent for the person who left', async () => {
  const push = quietPush();
  await signInAtDevice(push);
  const fetchSpy = jest.spyOn(globalThis, 'fetch');
  // The sign-out hangs, so the last person's screen is still there.
  jest.spyOn(push, 'stop').mockReturnValue(new Promise(() => undefined));
  await passMinutes(IDLE_MINUTES);
  fetchSpy.mockClear();
  await fireEvent.changeText(screen.getByLabelText(translate('floor.dock.label')), 'P-1');
  await fireEvent.press(screen.getByLabelText(translate('floor.dock.submit')));
  expect(fetchSpy.mock.calls.filter(([url]) => String(url).includes('/scan'))).toEqual([]);
});

it('#651 TC1 when the Sign out button is pressed just before the limit and fails, the app tries again', async () => {
  const push = quietPush();
  const { signOut } = await signInAtDevice(push);
  let failStop: () => void = () => undefined;
  jest
    .spyOn(push, 'stop')
    .mockReturnValueOnce(
      new Promise((_resolve, reject) => (failStop = () => reject(new Error('no answer')))),
    );
  await fireEvent.press(screen.getByLabelText(translate('floor.frame.openMenu')));
  await fireEvent.press(screen.getByText(translate('shell.user.signOut')));
  await passMinutes(IDLE_MINUTES);
  await act(async () => failStop());
  expect(signOut).not.toHaveBeenCalled();
  await passMinutes(1);
  expect(signOut).toHaveBeenCalledTimes(1);
});

it('#651 TC3 an enrolled device that starts again opens on the launcher and ends the saved session', async () => {
  const push = quietPush();
  const stop = jest.spyOn(push, 'stop');
  const session = sessionHolding('E0007');
  await openLauncher(session, { push });
  expect(await shows('floor.signIn.scanTitle')).toBeTruthy();
  expect(stop).toHaveBeenCalledTimes(1);
  await expect(session.accessToken()).rejects.toMatchObject({ code: 'signed-out' });
});

it('#651 TC3 a device that is not enrolled keeps its saved session after a new start', async () => {
  await openLauncher(sessionHolding('E0007'), { deviceStore: neverEnrolledStore });
  expect(await homeOf('E0007')).toBeTruthy();
});

it('#651 TC3 when the sign-in service refuses the session, the launcher says so', async () => {
  const session = sessionHolding();
  await openLauncher(session);
  await signInWithPin();
  await homeOf('E0042');
  jest.spyOn(session, 'accessToken').mockRejectedValue(refusal('signed-out'));
  await fireEvent.changeText(screen.getByLabelText(translate('floor.dock.label')), 'P-1');
  await fireEvent.press(screen.getByLabelText(translate('floor.dock.submit')));
  expect(await shows('floor.idle.signedOutRefused')).toBeTruthy();
});

it('#651 TC3 a late refusal of the last person does not sign the next one out', async () => {
  const session = sessionHolding();
  await openLauncher(session);
  await signInWithPin();
  await homeOf('E0042');
  let refuseLate: () => void = () => undefined;
  const accessToken = jest.spyOn(session, 'accessToken');
  accessToken.mockReturnValueOnce(
    new Promise((_resolve, reject) => (refuseLate = () => reject(refusal('signed-out')))),
  );
  await fireEvent.changeText(screen.getByLabelText(translate('floor.dock.label')), 'P-1');
  await fireEvent.press(screen.getByLabelText(translate('floor.dock.submit')));
  await fireEvent.press(screen.getByLabelText(translate('floor.frame.openMenu')));
  await fireEvent.press(screen.getByText(translate('shell.user.signOut')));
  await signInWithPin();
  await homeOf('E0042');
  await act(async () => refuseLate());
  expect(await homeOf('E0042')).toBeTruthy();
});

it('#651 TC3 work of the last person that gets its token late is not sent as the next person', async () => {
  const fetchSpy = jest.spyOn(globalThis, 'fetch');
  const session = sessionHolding();
  await openLauncher(session);
  await signInWithPin();
  await homeOf('E0042');
  let answerLate: (token: string) => void = () => undefined;
  const accessToken = jest.spyOn(session, 'accessToken');
  accessToken.mockReturnValueOnce(new Promise((resolve) => (answerLate = resolve)));
  await fireEvent.changeText(screen.getByLabelText(translate('floor.dock.label')), 'P-1');
  await fireEvent.press(screen.getByLabelText(translate('floor.dock.submit')));
  await fireEvent.press(screen.getByLabelText(translate('floor.frame.openMenu')));
  await fireEvent.press(screen.getByText(translate('shell.user.signOut')));
  await signInWithPin();
  await homeOf('E0042');
  await act(async () => answerLate('token-of-the-next-person'));
  expect(fetchSpy.mock.calls.filter(([url]) => String(url).includes('scanned=P-1'))).toEqual([]);
});

it('#651 TC1 a PIN step nobody finishes goes back to the launcher after the idle minutes', async () => {
  await openLauncher(sessionHolding());
  await scanBadge();
  await shows('floor.pin.title');
  await passMinutes(IDLE_MINUTES);
  expect(await shows('floor.signIn.scanTitle')).toBeTruthy();
});

it('#651 TC1 the set-PIN step is left only when the idle minutes pass after the last entry', async () => {
  const session = sessionHolding();
  jest
    .spyOn(session, 'signInOnDevice')
    .mockResolvedValue({ kind: 'must-change-pin', changeTicket: 'ticket' });
  await openLauncher(session);
  await signInWithPin();
  await shows('floor.enrol.title');
  await passMinutes(IDLE_MINUTES - 1);
  await enterPin('7305');
  await passMinutes(IDLE_MINUTES - 1);
  expect(await shows('floor.enrol.title')).toBeTruthy();
  await passMinutes(1);
  expect(await shows('floor.signIn.scanTitle')).toBeTruthy();
});

it('#651 TC1 the PIN step is not left while a sign-in runs', async () => {
  const session = sessionHolding();
  jest.spyOn(session, 'signInOnDevice').mockReturnValue(new Promise(() => undefined));
  await openLauncher(session);
  await signInWithPin();
  await passMinutes(IDLE_MINUTES * 2);
  expect(await shows('shell.signIn.signingIn')).toBeTruthy();
});

it('#651 TC1 a typed employee ID left alone goes back to the launcher', async () => {
  await openLauncher(sessionHolding());
  await fireEvent.press(await shows('floor.signIn.pinAction'));
  await passMinutes(IDLE_MINUTES);
  expect(await shows('floor.signIn.scanTitle')).toBeTruthy();
});

it('#651 TC5 the footer shows the policy minutes on an enrolled device', async () => {
  await openLauncher(sessionHolding());
  await screen.findByTestId('scan-catcher', { includeHiddenElements: true });
  expect(
    screen.getByText(translate('floor.signIn.idleNotice', { minutes: IDLE_MINUTES })),
  ).toBeTruthy();
});

it('#651 TC5 the footer shows the build setting on a device that is not enrolled', async () => {
  await openLauncher(sessionHolding(), { deviceStore: neverEnrolledStore });
  await shows('floor.signIn.passwordAction');
  expect(screen.getByText(translate('floor.signIn.idleNotice', { minutes: 10 }))).toBeTruthy();
});

it('#651 TC6 the warning shows and is spoken the policy seconds before the idle sign-out', async () => {
  deviceIs(() => enrolled({ warnSeconds: 90 }));
  const announce = jest.spyOn(AccessibilityInfo, 'announceForAccessibility');
  await signInAtDevice();
  await passSeconds(IDLE_MINUTES * SECONDS_PER_MINUTE - 91);
  expect(warningShown()).toBe(false);
  await passSeconds(1);
  expect(warningShown()).toBe(true);
  expect(announce).toHaveBeenLastCalledWith(translate('floor.idle.warning'));
});

it.each([
  ['touching the screen', touchScreen],
  ['the button, for a screen reader', async () => fireEvent.press(await shows('floor.idle.stay'))],
])('#651 TC6 %s takes the warning away and gives the full idle time again', async (_name, stay) => {
  const { signOut } = await signInAtDevice();
  await passMinutes(IDLE_MINUTES - 1);
  expect(warningShown()).toBe(true);
  await stay();
  // It stays a moment, so that the screen does not move under the finger.
  expect(warningShown()).toBe(true);
  await passSeconds(1);
  expect(warningShown()).toBe(false);
  await passMinutes(IDLE_MINUTES - 1);
  expect(signOut).not.toHaveBeenCalled();
  expect(warningShown()).toBe(true);
});
