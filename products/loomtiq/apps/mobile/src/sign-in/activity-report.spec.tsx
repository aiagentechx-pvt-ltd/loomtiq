import { act, fireEvent, screen } from '@testing-library/react-native';
import { translate } from '@loomtiq/i18n';
import type { SignInSession } from '@loomtiq/mobile-kit';
import {
  deviceIs,
  enrolled,
  homeOf,
  neverEnrolledStore,
  openLauncher,
  sessionHolding,
  signInWithPin,
} from '../testing/floor-sign-in-test-kit';

jest.mock('@loomtiq/mobile-kit/device', () => ({ BarcodeCamera: () => null }));

const PAUSE_SECONDS = 30;
/** The idle time of the test kit's device. */
const IDLE_SECONDS = 5 * 60;

const passSeconds = (seconds: number) =>
  act(async () => jest.advanceTimersByTimeAsync(seconds * 1000));
const touchScreen = () =>
  fireEvent(screen.getByTestId('idle-touch-capture'), 'startShouldSetResponderCapture');

async function signOutInMenu() {
  await fireEvent.press(screen.getByLabelText(translate('floor.frame.openMenu')));
  await fireEvent.press(screen.getByText(translate('shell.user.signOut')));
}

/** Waits for home until nothing is left to report from the way there. */
async function watchReports(session: SignInSession) {
  const reportActivity = jest.spyOn(session, 'reportActivity');
  await homeOf('E0042');
  await passSeconds(PAUSE_SECONDS);
  reportActivity.mockClear();
  return { session, reportActivity };
}

async function openHomeOnEnrolledDevice() {
  const session = sessionHolding();
  await openLauncher(session);
  await signInWithPin();
  return watchReports(session);
}

async function openHomeOnDeviceNotEnrolled() {
  const session = sessionHolding('E0042');
  await openLauncher(session, { deviceStore: neverEnrolledStore });
  return watchReports(session);
}

beforeEach(() => {
  deviceIs(enrolled);
  jest.useFakeTimers();
});
afterEach(() => {
  jest.useRealTimers();
  jest.restoreAllMocks();
});

it('#641 TC13 a touch is reported to the sign-in service', async () => {
  const { reportActivity } = await openHomeOnEnrolledDevice();
  const touchedAt = Date.now();
  await touchScreen();
  expect(reportActivity.mock.calls).toEqual([[new Date(touchedAt)]]);
});

it('#641 TC13 a scan is reported like a touch', async () => {
  const { reportActivity } = await openHomeOnEnrolledDevice();
  await fireEvent.changeText(screen.getByLabelText(translate('floor.dock.label')), 'P-1');
  await fireEvent.press(screen.getByLabelText(translate('floor.dock.submit')));
  expect(reportActivity).toHaveBeenCalledTimes(1);
});

it('#641 TC13 a report that fails leaves the person signed in', async () => {
  const { reportActivity } = await openHomeOnEnrolledDevice();
  reportActivity.mockRejectedValue(new Error('no network'));
  await touchScreen();
  await passSeconds(PAUSE_SECONDS);
  expect(reportActivity).toHaveBeenCalledTimes(2);
  expect(await homeOf('E0042')).toBeTruthy();
});

it('#641 TC14 activity that waited is not reported for the next person', async () => {
  const { reportActivity } = await openHomeOnEnrolledDevice();
  await touchScreen();
  await touchScreen();
  await signOutInMenu();
  await signInWithPin();
  await homeOf('E0042');
  reportActivity.mockClear();
  await passSeconds(2 * PAUSE_SECONDS);
  expect(reportActivity).not.toHaveBeenCalled();
});

it('#641 TC14 a touch after the idle time is not reported', async () => {
  const { session, reportActivity } = await openHomeOnEnrolledDevice();
  jest.spyOn(session, 'signOut').mockReturnValue(new Promise(() => undefined));
  jest.setSystemTime(Date.now() + IDLE_SECONDS * 1000);
  await touchScreen();
  await passSeconds(PAUSE_SECONDS);
  expect(reportActivity).not.toHaveBeenCalled();
});

it('#641 TC14 a device that is not enrolled reports nothing', async () => {
  const { reportActivity } = await openHomeOnDeviceNotEnrolled();
  await touchScreen();
  expect(reportActivity).not.toHaveBeenCalled();
});
