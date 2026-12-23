import { act, fireEvent, screen } from '@testing-library/react-native';
import { AccessibilityInfo, BackHandler } from 'react-native';
import { translate } from '@loomtiq/i18n';
import type { DeviceCredential, DeviceCredentialStore } from '@loomtiq/mobile-kit';
import { CONNECTION_CHECK_SECONDS } from '../connection/use-connection';
import {
  DEVICE_CODE,
  enrolled,
  openLauncher,
  revoked,
  sessionHolding,
} from '../testing/floor-sign-in-test-kit';

let mockCameraRefused: () => void = () => undefined;

jest.mock('@loomtiq/mobile-kit/device', () => ({
  BarcodeCamera: ({ onRefused }: { onRefused: () => void }) => {
    mockCameraRefused = onRefused;
    return null;
  },
}));

/** A handheld's credential store that starts with `saved`. */
function storeHolding(saved: DeviceCredential | null) {
  let held = saved;
  return {
    read: jest.fn(async () => held),
    write: jest.fn(async (credential: DeviceCredential) => {
      held = credential;
    }),
    clear: jest.fn(async () => {
      held = null;
    }),
  } satisfies DeviceCredentialStore;
}

/** The device read answers with `answerDeviceRead`; every other call is the strip's `/health`. */
function deviceReadAnswers(answerDeviceRead: () => Response | Promise<Response>) {
  const deviceRead = jest.fn((_body: unknown) => answerDeviceRead());
  jest
    .spyOn(globalThis, 'fetch')
    .mockImplementation(async (address, init) =>
      String(address).endsWith('/floor/device') ? deviceRead(init?.body) : new Response('{}'),
    );
  return deviceRead;
}

const enrolButton = () => screen.findByRole('button', { name: translate('floor.device.enrol') });

async function enterDeviceCode() {
  await fireEvent.press(await enrolButton());
  await fireEvent.changeText(screen.getByLabelText(translate('floor.dock.label')), DEVICE_CODE);
  await fireEvent.press(screen.getByLabelText(translate('floor.dock.submit')));
}

/** What the service was asked with the device code. */
const deviceCodeSent = JSON.stringify({ deviceCredential: DEVICE_CODE });

afterEach(() => jest.restoreAllMocks());

it('#645 TC1 a device that was never enrolled offers the password route and an enrol button', async () => {
  const deviceRead = deviceReadAnswers(enrolled);
  await openLauncher(sessionHolding(), { deviceStore: storeHolding(null) });
  expect(await enrolButton()).toBeTruthy();
  expect(screen.getByText(translate('floor.signIn.passwordAction'))).toBeTruthy();
  expect(deviceRead).not.toHaveBeenCalled();
});

it('#645 TC2 an accepted device code is stored, and the launcher then no longer asks to enrol', async () => {
  const deviceRead = deviceReadAnswers(enrolled);
  const store = storeHolding(null);
  await openLauncher(sessionHolding(), { deviceStore: store });
  await enterDeviceCode();
  expect(await screen.findByText(translate('floor.device.enrolled'))).toBeTruthy();
  expect(
    screen.getByText(translate('floor.device.place', { place: 'Fabric store door' })),
  ).toBeTruthy();
  expect(deviceRead).toHaveBeenCalledWith(deviceCodeSent);
  expect(store.write).toHaveBeenCalledWith({ secret: DEVICE_CODE });

  await fireEvent.press(screen.getByText(translate('floor.device.done')));
  expect(await screen.findByText(translate('floor.signIn.scanTitle'))).toBeTruthy();
  expect(screen.queryByText(translate('floor.device.enrol'))).toBeNull();
});

it('#645 TC2 the device code is never shown or logged after it is entered', async () => {
  const logs = (['log', 'warn', 'error'] as const).map((level) =>
    jest.spyOn(console, level).mockImplementation(() => undefined),
  );
  deviceReadAnswers(enrolled);
  await openLauncher(sessionHolding(), { deviceStore: storeHolding(null) });
  await enterDeviceCode();
  await screen.findByText(translate('floor.device.enrolled'));
  expect(JSON.stringify(screen.toJSON())).not.toContain(DEVICE_CODE);
  expect(JSON.stringify(logs.map((log) => log.mock.calls))).not.toContain(DEVICE_CODE);
});

it('#645 TC3 a refused device code shows an error and nothing is stored', async () => {
  deviceReadAnswers(revoked);
  const store = storeHolding(null);
  await openLauncher(sessionHolding(), { deviceStore: store });
  await enterDeviceCode();
  expect(await screen.findByText(translate('floor.device.codeRefused'))).toBeTruthy();
  expect(store.write).not.toHaveBeenCalled();
  expect(JSON.stringify(screen.toJSON())).not.toContain(DEVICE_CODE);
});

it('#645 TC3 a device code that could not be checked is not stored, and the screen says why', async () => {
  deviceReadAnswers(() => Promise.reject(new TypeError('Network request failed')));
  const store = storeHolding(null);
  await openLauncher(sessionHolding(), { deviceStore: store });
  await enterDeviceCode();
  expect(await screen.findByText(translate('floor.device.codeNeedsNetwork'))).toBeTruthy();
  expect(store.write).not.toHaveBeenCalled();
});

it('#645 TC3 leaving with Android Back while the code is checked stores nothing', async () => {
  let pressAndroidBack: () => void = () => undefined;
  jest.spyOn(BackHandler, 'addEventListener').mockImplementation((_event, onBack) => {
    pressAndroidBack = () => onBack();
    return { remove: () => undefined };
  });
  let answerDeviceRead: (answer: Response) => void = () => undefined;
  deviceReadAnswers(() => new Promise((resolve) => (answerDeviceRead = resolve)));
  const store = storeHolding(null);
  await openLauncher(sessionHolding(), { deviceStore: store });
  await enterDeviceCode();
  expect(screen.getByText(translate('floor.device.checking'))).toBeTruthy();

  await act(async () => pressAndroidBack());
  await act(async () => answerDeviceRead(enrolled()));

  expect(await enrolButton()).toBeTruthy();
  expect(store.write).not.toHaveBeenCalled();
});

it('#645 TC2 a device code this handheld cannot save says so and does not count as enrolled', async () => {
  deviceReadAnswers(enrolled);
  const store = storeHolding(null);
  store.write.mockRejectedValue(new Error('secure storage is full'));
  await openLauncher(sessionHolding(), { deviceStore: store });
  await enterDeviceCode();
  expect(await screen.findByText(translate('floor.device.codeNotSaved'))).toBeTruthy();
  expect(screen.queryByText(translate('floor.device.enrolled'))).toBeNull();
});

it('#645 TC4 a stored device code is read at start, so the device is still enrolled', async () => {
  const deviceRead = deviceReadAnswers(enrolled);
  await openLauncher(sessionHolding(), { deviceStore: storeHolding({ secret: DEVICE_CODE }) });
  expect(await screen.findByText(translate('floor.signIn.scanTitle'))).toBeTruthy();
  await act(async () => undefined);
  expect(deviceRead.mock.calls).toEqual([[deviceCodeSent]]);
  expect(screen.queryByText(translate('floor.device.enrol'))).toBeNull();
});

it('#645 TC4 a device the service no longer knows says so and can be enrolled again', async () => {
  deviceReadAnswers(revoked);
  await openLauncher(sessionHolding(), { deviceStore: storeHolding({ secret: DEVICE_CODE }) });
  expect(await screen.findByText(translate('floor.device.noLongerEnrolled'))).toBeTruthy();
  expect(await enrolButton()).toBeTruthy();
});

it('#645 TC4 a stored code that cannot be read says so and asks to enrol again', async () => {
  deviceReadAnswers(enrolled);
  const store = storeHolding(null);
  store.read.mockRejectedValue(new Error('secure storage is locked'));
  await openLauncher(sessionHolding(), { deviceStore: store });
  expect(await screen.findByText(translate('floor.device.storeFailed'))).toBeTruthy();
  expect(await enrolButton()).toBeTruthy();
});

it('#645 TC4 with no answer at start the launcher offers Try again, not a new enrolment', async () => {
  let reachable = false;
  const deviceRead = deviceReadAnswers(() =>
    reachable ? enrolled() : Promise.reject(new TypeError('Network request failed')),
  );
  await openLauncher(sessionHolding(), { deviceStore: storeHolding({ secret: DEVICE_CODE }) });
  expect(await screen.findByText(translate('floor.device.notRead'))).toBeTruthy();
  expect(screen.queryByText(translate('floor.device.enrol'))).toBeNull();

  reachable = true;
  await fireEvent.press(screen.getByText(translate('floor.device.tryAgain')));
  expect(screen.queryByText(translate('floor.device.notRead'))).toBeNull();
  expect(screen.queryByText(translate('floor.device.enrol'))).toBeNull();
  expect(deviceRead).toHaveBeenCalledTimes(2);
});

it('#645 TC4 when the network returns, a device that was not read is read again by itself', async () => {
  jest.useFakeTimers();
  try {
    let reachable = false;
    const deviceRead = jest.fn(enrolled);
    jest.spyOn(globalThis, 'fetch').mockImplementation(async (address) => {
      if (!reachable) {
        throw new TypeError('Network request failed');
      }
      return String(address).endsWith('/floor/device') ? deviceRead() : new Response('{}');
    });
    await openLauncher(sessionHolding(), { deviceStore: storeHolding({ secret: DEVICE_CODE }) });
    expect(await screen.findByText(translate('floor.device.notRead'))).toBeTruthy();

    reachable = true;
    await act(async () => {
      await jest.advanceTimersByTimeAsync(CONNECTION_CHECK_SECONDS * 1000);
    });
    expect(screen.queryByText(translate('floor.device.notRead'))).toBeNull();
    expect(deviceRead).toHaveBeenCalledTimes(1);
  } finally {
    jest.useRealTimers();
  }
});

it('#645 TC3 a fault at the service is not called a wrong device code', async () => {
  deviceReadAnswers(() => new Response('{}', { status: 500 }));
  const store = storeHolding(null);
  await openLauncher(sessionHolding(), { deviceStore: store });
  await enterDeviceCode();
  expect(await screen.findByText(translate('floor.device.codeNotChecked'))).toBeTruthy();
  expect(store.write).not.toHaveBeenCalled();
});

it('#645 TC3 a screen reader hears that the device code was refused', async () => {
  const announce = jest.spyOn(AccessibilityInfo, 'announceForAccessibility');
  deviceReadAnswers(revoked);
  await openLauncher(sessionHolding(), { deviceStore: storeHolding(null) });
  await enterDeviceCode();
  await screen.findByText(translate('floor.device.codeRefused'));
  expect(announce).toHaveBeenLastCalledWith(translate('floor.device.codeRefused'));
});

it('#645 TC1 the enrol button is off while a password sign-in is running', async () => {
  deviceReadAnswers(enrolled);
  await openLauncher(
    { ...sessionHolding(), signIn: () => new Promise(() => undefined) },
    { deviceStore: storeHolding(null) },
  );
  await enrolButton();
  await fireEvent.press(screen.getByText(translate('floor.signIn.passwordAction')));
  await fireEvent.press(screen.getByText(translate('floor.device.enrol')));
  expect(screen.queryByText(translate('floor.device.enrolHint'))).toBeNull();
});

it('#645 TC2 refusing the camera late does not hide the check or the enrolment', async () => {
  let answerDeviceRead: (answer: Response) => void = () => undefined;
  deviceReadAnswers(() => new Promise((resolve) => (answerDeviceRead = resolve)));
  await openLauncher(sessionHolding(), { deviceStore: storeHolding(null) });
  await enterDeviceCode();
  await fireEvent.press(screen.getByText(translate('floor.dock.mode.camera')));
  await act(async () => mockCameraRefused());
  expect(screen.getByText(translate('floor.device.checking'))).toBeTruthy();

  await act(async () => answerDeviceRead(enrolled()));
  await act(async () => mockCameraRefused());
  expect(screen.getByText(translate('floor.device.enrolled'))).toBeTruthy();
});

it('#645 TC3 a refused camera says so and the code can still be typed', async () => {
  deviceReadAnswers(enrolled);
  await openLauncher(sessionHolding(), { deviceStore: storeHolding(null) });
  await fireEvent.press(await enrolButton());
  await fireEvent.press(screen.getByText(translate('floor.dock.mode.camera')));
  await act(async () => mockCameraRefused());
  expect(screen.getAllByText(translate('floor.dock.device.cameraRefused'))).not.toHaveLength(0);
  expect(screen.getByLabelText(translate('floor.dock.label'))).toBeTruthy();
});
