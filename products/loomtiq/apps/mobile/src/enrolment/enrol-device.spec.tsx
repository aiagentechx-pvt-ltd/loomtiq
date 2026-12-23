import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { AccessibilityInfo, BackHandler } from 'react-native';
import { translate } from '@loomtiq/i18n';
import {
  SignInError,
  type DeviceCredential,
  type DeviceCredentialStore,
  type SignInSession,
} from '@loomtiq/mobile-kit';
import { MobileUiProvider } from '@loomtiq/mobile-ui';
import { CONNECTION_CHECK_SECONDS } from '../connection/use-connection';
import { FieldSession } from '../sign-in/field-session';

let mockCameraRefused: () => void = () => undefined;

jest.mock('@loomtiq/mobile-kit/device', () => ({
  BarcodeCamera: ({ onRefused }: { onRefused: () => void }) => {
    mockCameraRefused = onRefused;
    return null;
  },
}));

const DEVICE_CODE = 'device-code-of-the-gate-handheld';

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
  warnSeconds: 60,
  recent: [],
};

const session: SignInSession = {
  signIn: async () => undefined,
  accessToken: async () => {
    throw new SignInError('signed-out', 'signed out');
  },
  signOut: async () => ({ signedOut: true, revokeFailed: false }),
};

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

function jsonAnswer(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), { status });
}

const accepted = () => jsonAnswer(200, deviceAnswer);
const refused = () => jsonAnswer(401, { code: 'INVALID_DEVICE' });

/** The device read answers with `answerDeviceRead`; every other call is the strip's `/health`. */
function deviceReadAnswers(answerDeviceRead: () => Response | Promise<Response>) {
  const deviceRead = jest.fn((_body: unknown) => answerDeviceRead());
  jest
    .spyOn(globalThis, 'fetch')
    .mockImplementation(async (address, init) =>
      String(address).endsWith('/floor/device') ? deviceRead(init?.body) : jsonAnswer(200, {}),
    );
  return deviceRead;
}

async function openApp(store: DeviceCredentialStore, signInSession = session) {
  await render(
    <MobileUiProvider>
      <FieldSession
        session={signInSession}
        settings={settings}
        deviceStore={store}
        openPush={() => ({ start: async () => undefined, stop: async () => undefined })}
      />
    </MobileUiProvider>,
  );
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
  const deviceRead = deviceReadAnswers(accepted);
  await openApp(storeHolding(null));
  expect(await enrolButton()).toBeTruthy();
  expect(screen.getByText(translate('floor.signIn.passwordAction'))).toBeTruthy();
  expect(deviceRead).not.toHaveBeenCalled();
});

it('#645 TC2 an accepted device code is stored, and the launcher then no longer asks to enrol', async () => {
  const deviceRead = deviceReadAnswers(accepted);
  const store = storeHolding(null);
  await openApp(store);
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
  deviceReadAnswers(accepted);
  await openApp(storeHolding(null));
  await enterDeviceCode();
  await screen.findByText(translate('floor.device.enrolled'));
  expect(JSON.stringify(screen.toJSON())).not.toContain(DEVICE_CODE);
  expect(JSON.stringify(logs.map((log) => log.mock.calls))).not.toContain(DEVICE_CODE);
});

it('#645 TC3 a refused device code shows an error and nothing is stored', async () => {
  deviceReadAnswers(refused);
  const store = storeHolding(null);
  await openApp(store);
  await enterDeviceCode();
  expect(await screen.findByText(translate('floor.device.codeRefused'))).toBeTruthy();
  expect(store.write).not.toHaveBeenCalled();
  expect(JSON.stringify(screen.toJSON())).not.toContain(DEVICE_CODE);
});

it('#645 TC3 a device code that could not be checked is not stored, and the screen says why', async () => {
  deviceReadAnswers(() => Promise.reject(new TypeError('Network request failed')));
  const store = storeHolding(null);
  await openApp(store);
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
  await openApp(store);
  await enterDeviceCode();
  expect(screen.getByText(translate('floor.device.checking'))).toBeTruthy();

  await act(async () => pressAndroidBack());
  await act(async () => answerDeviceRead(accepted()));

  expect(await enrolButton()).toBeTruthy();
  expect(store.write).not.toHaveBeenCalled();
});

it('#645 TC2 a device code this handheld cannot save says so and does not count as enrolled', async () => {
  deviceReadAnswers(accepted);
  const store = storeHolding(null);
  store.write.mockRejectedValue(new Error('secure storage is full'));
  await openApp(store);
  await enterDeviceCode();
  expect(await screen.findByText(translate('floor.device.codeNotSaved'))).toBeTruthy();
  expect(screen.queryByText(translate('floor.device.enrolled'))).toBeNull();
});

it('#645 TC4 a stored device code is read at start, so the device is still enrolled', async () => {
  const deviceRead = deviceReadAnswers(accepted);
  await openApp(storeHolding({ secret: DEVICE_CODE }));
  expect(await screen.findByText(translate('floor.signIn.scanTitle'))).toBeTruthy();
  await act(async () => undefined);
  expect(deviceRead.mock.calls).toEqual([[deviceCodeSent]]);
  expect(screen.queryByText(translate('floor.device.enrol'))).toBeNull();
});

it('#645 TC4 a device the service no longer knows says so and can be enrolled again', async () => {
  deviceReadAnswers(refused);
  await openApp(storeHolding({ secret: DEVICE_CODE }));
  expect(await screen.findByText(translate('floor.device.noLongerEnrolled'))).toBeTruthy();
  expect(await enrolButton()).toBeTruthy();
});

it('#645 TC4 a stored code that cannot be read says so and asks to enrol again', async () => {
  deviceReadAnswers(accepted);
  const store = storeHolding(null);
  store.read.mockRejectedValue(new Error('secure storage is locked'));
  await openApp(store);
  expect(await screen.findByText(translate('floor.device.storeFailed'))).toBeTruthy();
  expect(await enrolButton()).toBeTruthy();
});

it('#645 TC4 with no answer at start the launcher offers Try again, not a new enrolment', async () => {
  let reachable = false;
  const deviceRead = deviceReadAnswers(() =>
    reachable ? accepted() : Promise.reject(new TypeError('Network request failed')),
  );
  await openApp(storeHolding({ secret: DEVICE_CODE }));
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
    const deviceRead = jest.fn(accepted);
    jest.spyOn(globalThis, 'fetch').mockImplementation(async (address) => {
      if (!reachable) {
        throw new TypeError('Network request failed');
      }
      return String(address).endsWith('/floor/device') ? deviceRead() : jsonAnswer(200, {});
    });
    await openApp(storeHolding({ secret: DEVICE_CODE }));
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
  deviceReadAnswers(() => jsonAnswer(500, {}));
  const store = storeHolding(null);
  await openApp(store);
  await enterDeviceCode();
  expect(await screen.findByText(translate('floor.device.codeNotChecked'))).toBeTruthy();
  expect(store.write).not.toHaveBeenCalled();
});

it('#645 TC3 a screen reader hears that the device code was refused', async () => {
  const announce = jest.spyOn(AccessibilityInfo, 'announceForAccessibility');
  deviceReadAnswers(refused);
  await openApp(storeHolding(null));
  await enterDeviceCode();
  await screen.findByText(translate('floor.device.codeRefused'));
  expect(announce).toHaveBeenLastCalledWith(translate('floor.device.codeRefused'));
});

it('#645 TC1 the enrol button is off while a password sign-in is running', async () => {
  deviceReadAnswers(accepted);
  await openApp(storeHolding(null), { ...session, signIn: () => new Promise(() => undefined) });
  await enrolButton();
  await fireEvent.press(screen.getByText(translate('floor.signIn.passwordAction')));
  await fireEvent.press(screen.getByText(translate('floor.device.enrol')));
  expect(screen.queryByText(translate('floor.device.enrolHint'))).toBeNull();
});

it('#645 TC2 refusing the camera late does not hide the check or the enrolment', async () => {
  let answerDeviceRead: (answer: Response) => void = () => undefined;
  deviceReadAnswers(() => new Promise((resolve) => (answerDeviceRead = resolve)));
  await openApp(storeHolding(null));
  await enterDeviceCode();
  await fireEvent.press(screen.getByText(translate('floor.dock.mode.camera')));
  await act(async () => mockCameraRefused());
  expect(screen.getByText(translate('floor.device.checking'))).toBeTruthy();

  await act(async () => answerDeviceRead(accepted()));
  await act(async () => mockCameraRefused());
  expect(screen.getByText(translate('floor.device.enrolled'))).toBeTruthy();
});

it('#645 TC3 a refused camera says so and the code can still be typed', async () => {
  deviceReadAnswers(accepted);
  await openApp(storeHolding(null));
  await fireEvent.press(await enrolButton());
  await fireEvent.press(screen.getByText(translate('floor.dock.mode.camera')));
  await act(async () => mockCameraRefused());
  expect(screen.getAllByText(translate('floor.dock.device.cameraRefused'))).not.toHaveLength(0);
  expect(screen.getByLabelText(translate('floor.dock.label'))).toBeTruthy();
});
