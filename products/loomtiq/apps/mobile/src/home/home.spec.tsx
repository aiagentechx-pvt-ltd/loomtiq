import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import type { ScanResult } from '@loomtiq/contracts';
import { translate } from '@loomtiq/i18n';
import type { Reachability, SignInSession } from '@loomtiq/mobile-kit';
import { MobileUiProvider, scanAccepted, scanRefused } from '@loomtiq/mobile-ui';
import { FieldApiProvider } from '../api/field-api-context';
import type { ScreenProps } from '../navigation/routes';
import * as routes from '../navigation/routes';
import { Home } from './home';

// The device index loads every Expo native module; the camera is not what these tests are about.
let mockCameraRefused: (() => void) | undefined;
jest.mock('@loomtiq/mobile-kit/device', () => ({
  BarcodeCamera: ({ onRefused }: { onRefused: () => void }) => {
    mockCameraRefused = onRefused;
    return null;
  },
}));

jest.mock('@loomtiq/mobile-ui', () => ({
  ...jest.requireActual<typeof import('@loomtiq/mobile-ui')>('@loomtiq/mobile-ui'),
  scanAccepted: jest.fn(),
  scanRefused: jest.fn(),
}));

const session: SignInSession = {
  signIn: jest.fn().mockResolvedValue(undefined),
  accessToken: jest.fn().mockResolvedValue('token'),
  signOut: jest.fn().mockResolvedValue({ signedOut: true, revokeFailed: false }),
};

const workingContext = {
  company: null,
  division: null,
  branch: null,
  financialYear: null,
  employee: { code: 'E0042', name: 'Ravi' },
  lastSignInAt: null,
};

const emptyScan: ScanResult = { scanned: '', gs1Elements: null, references: [] };
const UNIT_ID = '0190a3c4-0000-7000-8000-000000000001';
const PLACE_ID = '0190a3c4-0000-7000-8000-000000000002';
const unit = {
  kind: 'handling_unit',
  handlingUnitId: UNIT_ID,
  code: 'HU-7',
  typeKey: 'pallet',
} as const;
const place = { kind: 'location', locationId: PLACE_ID, path: 'WH1/A/01' } as const;

function answer(body: unknown): Response {
  return { ok: true, status: 200, json: () => Promise.resolve({ ['data']: body }) } as Response;
}

/** The server: the working context for `/auth/context`, `scanResult` for a scan. */
function serverAnswers(scanResult: ScanResult = emptyScan) {
  return jest.spyOn(globalThis, 'fetch').mockImplementation((url) => {
    const address = String(url);
    return Promise.resolve(answer(address.includes('/auth/context') ? workingContext : scanResult));
  });
}

const scanRequests = (fetchSpy: jest.SpyInstance) =>
  fetchSpy.mock.calls.filter(([url]) => String(url).includes('/inventory/scan'));

function failingScan(status: number) {
  return jest
    .spyOn(globalThis, 'fetch')
    .mockImplementation((url) =>
      String(url).includes('/auth/context')
        ? Promise.resolve(answer(workingContext))
        : Promise.resolve({ ok: false, status, json: () => Promise.resolve({}) } as Response),
    );
}

/** A scan answer the test releases itself, so two scans can overlap. */
function heldAnswer() {
  let release: (response: Response) => void = () => undefined;
  const response = new Promise<Response>((resolve) => {
    release = resolve;
  });
  return { response, release };
}

async function renderHome(overrides: { connection?: Reachability } & Partial<ScreenProps> = {}) {
  const props: ScreenProps = {
    route: { name: 'home' },
    push: jest.fn(),
    back: jest.fn(),
    person: { employeeCode: 'E0042' },
    device: { deviceUnitCode: 'P03', deviceGateName: 'Main gate' },
    connection: 'online',
    onSignOut: jest.fn(),
    ...overrides,
  };
  const report = { callSucceeded: jest.fn(), callFailed: jest.fn() };
  const view = await render(
    <MobileUiProvider>
      <FieldApiProvider
        session={session}
        settings={{ apiBaseUrl: 'http://localhost:3000' }}
        report={report}
      >
        <Home {...props} />
      </FieldApiProvider>
    </MobileUiProvider>,
  );
  return { ...props, unmount: view.unmount };
}

async function scanCode(code: string) {
  await fireEvent.changeText(screen.getByLabelText(translate('floor.dock.label')), code);
  await fireEvent.press(screen.getByLabelText(translate('floor.dock.submit')));
}

afterEach(() => jest.restoreAllMocks());
let isBuiltSpy: jest.SpyInstance;
beforeEach(() => {
  jest.clearAllMocks();
  // Only the unit lookup is built; specs that open other screens say they are built.
  isBuiltSpy = jest.spyOn(routes, 'isRouteBuilt').mockReturnValue(true);
});

it('APP-FA04 TC1 a signed-in person named Ravi is greeted by name', async () => {
  serverAnswers();
  await renderHome();
  expect(await screen.findByText(translate('floor.home.greeting', { name: 'Ravi' }))).toBeTruthy();
});

it('APP-FA04 TC1 until the name arrives the greeting uses the employee code', async () => {
  jest.spyOn(globalThis, 'fetch').mockReturnValue(new Promise(() => undefined));
  await renderHome();
  expect(screen.getByText(translate('floor.home.greeting', { name: 'E0042' }))).toBeTruthy();
});

it('APP-FA04 TC2 every mockup element is drawn, the gate under the greeting', async () => {
  serverAnswers();
  await renderHome();
  const words = [
    'floor.home.queue.title',
    'floor.home.queue.gatePasses',
    'floor.home.queue.vehicles',
    'floor.home.queue.arriving',
    'floor.home.queue.gateOut',
    'floor.home.openInbox',
    'floor.home.receive',
    'floor.home.putaway',
    'floor.home.stockLookup',
    'floor.home.rfidSweep',
    'floor.home.scan.title',
    'floor.home.scan.body',
    'floor.dock.mode.camera',
    'floor.dock.mode.scanner',
    'floor.dock.mode.type',
    'floor.dock.mode.rfid',
  ] as const;
  words.forEach((word) => expect(screen.getByText(translate(word))).toBeTruthy());
  expect(screen.getByText('Main gate')).toBeTruthy();
  expect(screen.getByLabelText(translate('floor.frame.openMenu'))).toBeTruthy();
  expect(screen.getByLabelText(translate('floor.frame.notifications'))).toBeTruthy();
});

it('APP-FA04 TC2 the queue card, inbox, notifications and RFID sweep show their reasons', async () => {
  serverAnswers();
  await renderHome();
  // The queue card and the inbox button both say it; notifications carry it as their hint.
  expect(
    screen.getAllByText(translate('floor.off.withInbox'), { includeHiddenElements: true }).length,
  ).toBeGreaterThanOrEqual(2);
  expect(
    screen.getByLabelText(translate('floor.frame.notifications')).props.accessibilityHint,
  ).toBe(translate('floor.off.withInbox'));
  const rfidButton = screen.getByText(translate('floor.home.rfidSweep')).parent;
  expect(rfidButton?.props.accessibilityHint).toBe(translate('floor.off.noHardware'));
  expect(
    screen.getByText(translate('floor.home.queueWaiting', { count: '—', minutes: '—' })),
  ).toBeTruthy();
  expect(screen.getByText(translate('floor.home.scanAnything.off'))).toBeTruthy();
});

it('APP-FA04 TC3 a scan that finds one handling unit opens its lookup and accepts the scan', async () => {
  const fetchSpy = serverAnswers({ ...emptyScan, scanned: 'HU-7', references: [unit] });
  const { push } = await renderHome();
  await scanCode('HU-7');
  await waitFor(() =>
    expect(push).toHaveBeenCalledWith({ name: 'lookup', handlingUnitId: UNIT_ID, code: 'HU-7' }),
  );
  expect(scanAccepted).toHaveBeenCalledTimes(1);
  expect(scanRefused).not.toHaveBeenCalled();
  expect(String(scanRequests(fetchSpy)[0]?.[0])).toContain('/v1/inventory/scan?scanned=HU-7');
});

it('APP-FA04 TC4 a scan that matches nothing says so and refuses the scan', async () => {
  serverAnswers();
  const { push } = await renderHome();
  await scanCode('NOPE-1');
  expect(await screen.findByText(translate('floor.home.noMatch', { code: 'NOPE-1' }))).toBeTruthy();
  expect(scanRefused).toHaveBeenCalledTimes(1);
  expect(scanAccepted).not.toHaveBeenCalled();
  expect(push).not.toHaveBeenCalled();
});

it('APP-FA04 TC5 offline, a scan is refused with the network reason and no call is made', async () => {
  const fetchSpy = serverAnswers();
  const { push } = await renderHome({ connection: 'offline' });
  await scanCode('HU-7');
  expect(await screen.findByText(translate('floor.off.needsNetwork'))).toBeTruthy();
  expect(scanRefused).toHaveBeenCalledTimes(1);
  expect(scanRequests(fetchSpy)).toHaveLength(0);
  expect(push).not.toHaveBeenCalled();
});

it('APP-FA04 Q7 a scan that finds several things lists them and the chosen one opens', async () => {
  serverAnswers({ ...emptyScan, scanned: 'X', references: [unit, place] });
  const { push } = await renderHome();
  await scanCode('X');
  expect(
    await screen.findByText(translate('floor.home.severalMatches', { code: 'X' })),
  ).toBeTruthy();
  expect(scanAccepted).toHaveBeenCalledTimes(1);
  expect(push).not.toHaveBeenCalled();

  await fireEvent.press(screen.getByText('WH1/A/01'));
  expect(push).toHaveBeenCalledWith({ name: 'lookup', locationId: PLACE_ID });
  expect(screen.queryByText(translate('floor.home.severalMatches', { code: 'X' }))).toBeNull();
});

it('APP-FA04 a scan the server cannot reach is refused with the network reason', async () => {
  jest
    .spyOn(globalThis, 'fetch')
    .mockImplementation((url) =>
      String(url).includes('/auth/context')
        ? Promise.resolve(answer(workingContext))
        : Promise.reject(new TypeError('Network request failed')),
    );
  await renderHome();
  await scanCode('HU-7');
  expect(await screen.findByText(translate('floor.off.needsNetwork'))).toBeTruthy();
  expect(scanRefused).toHaveBeenCalledTimes(1);
});

it('APP-FA04 a scan the person may not make says they may not look up stock', async () => {
  failingScan(403);
  await renderHome();
  await scanCode('HU-7');
  expect(await screen.findByText(translate('floor.home.scanForbidden'))).toBeTruthy();
  expect(scanRefused).toHaveBeenCalledTimes(1);
});

it('APP-FA04 a scan the server fails on says it could not be checked', async () => {
  failingScan(500);
  await renderHome();
  await scanCode('HU-7');
  expect(await screen.findByText(translate('floor.home.scanFailed'))).toBeTruthy();
  expect(screen.queryByText(translate('floor.off.needsNetwork'))).toBeNull();
});

it('APP-FA04 a scan that finds a screen not built yet is refused and opens nothing', async () => {
  isBuiltSpy.mockRestore();
  serverAnswers({ ...emptyScan, scanned: 'WH1/A/01', references: [place] });
  const { push } = await renderHome();
  await scanCode('WH1/A/01');
  expect(await screen.findByText(translate('floor.off.notBuilt'))).toBeTruthy();
  expect(scanRefused).toHaveBeenCalledTimes(1);
  expect(scanAccepted).not.toHaveBeenCalled();
  expect(push).not.toHaveBeenCalled();
});

it('APP-FA04 a newer scan wins over an older answer that arrives late', async () => {
  const first = heldAnswer();
  const bin = { ...emptyScan, scanned: 'B', references: [place] };
  let scans = 0;
  jest.spyOn(globalThis, 'fetch').mockImplementation((url) => {
    if (String(url).includes('/auth/context')) return Promise.resolve(answer(workingContext));
    scans += 1;
    return scans === 1 ? first.response : Promise.resolve(answer(bin));
  });
  const { push } = await renderHome();
  await scanCode('A');
  await scanCode('B');
  await waitFor(() => expect(push).toHaveBeenCalledWith({ name: 'lookup', locationId: PLACE_ID }));
  await act(async () => {
    first.release(answer({ ...emptyScan, scanned: 'A', references: [unit] }));
  });
  expect(push).toHaveBeenCalledTimes(1);
  expect(scanAccepted).toHaveBeenCalledTimes(1);
});

it('APP-FA04 an answer that arrives after leaving home opens nothing and does not vibrate', async () => {
  const held = heldAnswer();
  jest
    .spyOn(globalThis, 'fetch')
    .mockImplementation((url) =>
      String(url).includes('/auth/context')
        ? Promise.resolve(answer(workingContext))
        : held.response,
    );
  const { push, unmount } = await renderHome();
  await scanCode('HU-7');
  await unmount();
  await act(async () => {
    held.release(answer({ ...emptyScan, scanned: 'HU-7', references: [unit] }));
  });
  expect(push).not.toHaveBeenCalled();
  expect(scanAccepted).not.toHaveBeenCalled();
  expect(scanRefused).not.toHaveBeenCalled();
});

it('APP-FA04 a scanned GS1 code keeps its group separator as %1D in the request', async () => {
  const fetchSpy = serverAnswers();
  await renderHome();
  await scanCode('0109501101530003\u001D10B1');
  await waitFor(() => expect(scanRequests(fetchSpy)).toHaveLength(1));
  expect(String(scanRequests(fetchSpy)[0]?.[0])).toContain('scanned=0109501101530003%1D10B1');
});

it('APP-FA04 TC1 a working context that is refused keeps the employee code as the greeting', async () => {
  const fetchSpy = jest
    .spyOn(globalThis, 'fetch')
    .mockRejectedValue(new TypeError('Network request failed'));
  await renderHome();
  await waitFor(() => expect(fetchSpy).toHaveBeenCalled());
  expect(screen.getByText(translate('floor.home.greeting', { name: 'E0042' }))).toBeTruthy();
});

it('APP-FA04 a camera the person refused says so', async () => {
  serverAnswers();
  await renderHome();
  await fireEvent.press(screen.getByText(translate('floor.dock.mode.camera')));
  await act(async () => mockCameraRefused?.());
  expect(await screen.findByText(translate('floor.dock.device.cameraRefused'))).toBeTruthy();
});

it('APP-FA04 the clock in the status strip changes on the minute', async () => {
  jest.useFakeTimers({ now: new Date(2026, 11, 21, 9, 5, 40) });
  try {
    serverAnswers();
    await renderHome();
    const strip = (time: string) => translate('floor.frame.status', { time, unit: 'P03' });
    expect(screen.getByText(strip('09:05'))).toBeTruthy();
    await act(async () => jest.advanceTimersByTime(20_000));
    expect(screen.getByText(strip('09:06'))).toBeTruthy();
    await act(async () => jest.advanceTimersByTime(60_000));
    expect(screen.getByText(strip('09:07'))).toBeTruthy();
  } finally {
    jest.useRealTimers();
  }
});

it('APP-FA04 TC6 Menu offers Sign out, which signs out', async () => {
  serverAnswers();
  const { onSignOut } = await renderHome();
  expect(screen.queryByText(translate('shell.user.signOut'))).toBeNull();
  await fireEvent.press(screen.getByLabelText(translate('floor.frame.openMenu')));
  expect(screen.getByText(translate('shell.signIn.employeeCode', { code: 'E0042' }))).toBeTruthy();
  await fireEvent.press(screen.getByText(translate('shell.user.signOut')));
  expect(onSignOut).toHaveBeenCalledTimes(1);
});

it('APP-FA04 shortcuts to screens that are not built are turned off', async () => {
  isBuiltSpy.mockRestore();
  serverAnswers();
  const { push } = await renderHome();
  await fireEvent.press(screen.getByText(translate('floor.home.receive')));
  expect(push).not.toHaveBeenCalled();
  expect(
    screen.getAllByText(translate('floor.off.notBuilt'), { includeHiddenElements: true }).length,
  ).toBeGreaterThanOrEqual(1);
  await fireEvent.press(screen.getByText(translate('floor.home.putaway')));
  expect(push).toHaveBeenCalledWith({ name: 'putaway' });
});

it('APP-FA05 the Stock lookup shortcut opens the lookup with no unit named', async () => {
  isBuiltSpy.mockRestore();
  serverAnswers();
  const { push } = await renderHome();
  await fireEvent.press(screen.getByText(translate('floor.home.stockLookup')));
  expect(push).toHaveBeenCalledWith({ name: 'lookup' });
  expect(routes.isRouteBuilt({ name: 'lookup' })).toBe(true);
});
