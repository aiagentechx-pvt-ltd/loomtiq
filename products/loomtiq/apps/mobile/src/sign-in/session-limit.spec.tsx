import { act, fireEvent, screen } from '@testing-library/react-native';
import { AccessibilityInfo } from 'react-native';
import { translate } from '@loomtiq/i18n';
import {
  deviceIs,
  enrolled,
  homeOf,
  neverEnrolledStore,
  openLauncher,
  quietPush,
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
const touchScreen = () =>
  fireEvent(screen.getByTestId('idle-touch-capture'), 'startShouldSetResponderCapture');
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
  jest.setSystemTime(Date.now() + (IDLE_MINUTES + 1) * SECONDS_PER_MINUTE * 1000);
  await touchScreen();
  await passSeconds(0);
  expect(signOut).toHaveBeenCalledTimes(1);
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
  expect(warningShown()).toBe(false);
  await passMinutes(IDLE_MINUTES - 1);
  expect(signOut).not.toHaveBeenCalled();
  expect(warningShown()).toBe(true);
});
