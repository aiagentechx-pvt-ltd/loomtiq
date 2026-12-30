import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react-native';
import type { InboundBoardRow, ScanResult } from '@loomtiq/contracts';
import { translate } from '@loomtiq/i18n';
import type { Reachability, SignInSession } from '@loomtiq/mobile-kit';
import { MobileUiProvider, scanAccepted, scanRefused } from '@loomtiq/mobile-ui';
import { reply, answer as statusAnswer, networkFailure } from '../testing/field-app-frame';
import { PASS_CODE, passSheet, unloadingRow } from '../testing/scanned-delivery';
import { FieldApiProvider } from '../api/field-api-context';
import type { ScreenProps } from '../navigation/routes';
import * as builtRoutes from '../navigation/built-routes';
import { DEVICE_DAY_TIMERS } from '../putaway/putaway-test-kit';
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
  employee: { code: 'E0042', name: 'Ravi' },
  lastSignInAt: null,
};

const MORNING_ON_DEVICE = new Date(2026, 11, 24, 9, 0);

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

/** The board also finds a longer number that holds the one searched for. */
const otherRow: InboundBoardRow = {
  ...unloadingRow,
  expectedReceiptId: '0190a3c4-0000-7000-8000-000000000006',
  goodsReceiptId: '0190a3c4-0000-7000-8000-000000000007',
  expectedReceiptNumber: 'ER-00010',
};

/** The server knows the pass and has `rows` on the inbound board. */
function serverKnowsPass(
  rows: readonly InboundBoardRow[],
  { passStatus = 200, sheet = passSheet } = {},
) {
  return jest.spyOn(globalThis, 'fetch').mockImplementation((url) => {
    const address = String(url);
    if (address.includes('/gate-passes/lookup')) {
      return Promise.resolve(statusAnswer(passStatus, { ['data']: sheet }));
    }
    if (address.includes('/inbound')) {
      return Promise.resolve(answer({ rows, nextPageToken: null }));
    }
    return Promise.resolve(answer(address.includes('/auth/context') ? workingContext : emptyScan));
  });
}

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

afterEach(() => {
  jest.useRealTimers();
  jest.restoreAllMocks();
});
beforeEach(() => {
  jest.clearAllMocks();
  jest.useFakeTimers({ ...DEVICE_DAY_TIMERS, now: MORNING_ON_DEVICE });
});

it('APP-FA04 TC1 a signed-in person named Ravi is greeted by name', async () => {
  serverAnswers();
  await renderHome();
  expect(
    await screen.findByText(translate('shell.home.greeting.morning', { name: 'Ravi' })),
  ).toBeTruthy();
});

it('APP-FA04 TC1 until the name arrives the greeting uses the employee code', async () => {
  jest.spyOn(globalThis, 'fetch').mockReturnValue(new Promise(() => undefined));
  await renderHome();
  expect(
    screen.getByText(translate('shell.home.greeting.morning', { name: 'E0042' })),
  ).toBeTruthy();
});

/** The server gives the branch's time zone with the person's name. */
function serverAnswersFrom(timeZone: string) {
  jest
    .spyOn(globalThis, 'fetch')
    .mockImplementation(() => Promise.resolve(answer({ ...workingContext, timeZone })));
}

it.each([
  ['America/New_York', 'Good morning, Ravi'],
  ['Asia/Dhaka', 'Good evening, Ravi'],
])('#1290 TC2 at 14:00 UTC a person at a branch in %s reads "%s"', async (timeZone, greeting) => {
  jest.setSystemTime(new Date('2026-12-24T14:00:00Z'));
  serverAnswersFrom(timeZone);
  await renderHome();
  expect(await screen.findByText(greeting)).toBeTruthy();
});

it('#1290 TC1 a home left open changes from morning to afternoon at 12:00', async () => {
  // Fakes the timers too, unlike beforeEach, so the test can move the minute clock on.
  jest.useFakeTimers({ now: new Date('2026-12-24T11:59:00+06:00') });
  serverAnswersFrom('Asia/Dhaka');
  await renderHome();
  expect(await screen.findByText('Good morning, Ravi')).toBeTruthy();
  await act(async () => jest.advanceTimersByTime(60_000));
  expect(screen.getByText('Good afternoon, Ravi')).toBeTruthy();
});

it('APP-FA04 TC2 every mockup element is drawn, the gate under the greeting', async () => {
  serverAnswers();
  await renderHome();
  const words = [
    'floor.home.queue.title',
    'floor.home.queue.gatePasses',
    'floor.home.queue.vehicles',
    'floor.home.queue.expectedToday',
    'floor.home.queue.putAway',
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

it('APP-FA04 TC2 the queue card, notifications and RFID sweep show their reasons', async () => {
  serverAnswers();
  await renderHome();
  expect(screen.getByText(translate('floor.off.withApprovals'))).toBeTruthy();
  expect(
    screen.getByLabelText(translate('floor.frame.notifications')).props.accessibilityHint,
  ).toBe(translate('floor.off.withApprovals'));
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
  expect(push).toHaveBeenCalledWith({ name: 'lookup', locationId: PLACE_ID, code: 'WH1/A/01' });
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

it('APP-FA04 a newer scan wins over an older answer that arrives late', async () => {
  const first = heldAnswer();
  const bin = { ...emptyScan, scanned: 'B', references: [place] };
  let scans = 0;
  jest.spyOn(globalThis, 'fetch').mockImplementation((url) => {
    if (!String(url).includes('/inventory/scan')) return Promise.resolve(answer(workingContext));
    scans += 1;
    return scans === 1 ? first.response : Promise.resolve(answer(bin));
  });
  const { push } = await renderHome();
  await scanCode('A');
  await scanCode('B');
  await waitFor(() =>
    expect(push).toHaveBeenCalledWith({ name: 'lookup', locationId: PLACE_ID, code: 'WH1/A/01' }),
  );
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
  expect(
    screen.getByText(translate('shell.home.greeting.morning', { name: 'E0042' })),
  ).toBeTruthy();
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
  jest.spyOn(builtRoutes, 'isBuilt').mockReturnValue(false);
  serverAnswers();
  const { push } = await renderHome();
  await fireEvent.press(screen.getByText(translate('floor.home.receive')));
  await fireEvent.press(screen.getByText(translate('floor.home.putaway')));
  expect(push).not.toHaveBeenCalled();
  expect(
    screen.getAllByText(translate('floor.off.notBuilt'), { includeHiddenElements: true }).length,
  ).toBeGreaterThanOrEqual(2);
});

it('APP-FA07 the Putaway shortcut opens the put-away screen', async () => {
  serverAnswers();
  const { push } = await renderHome();
  await fireEvent.press(screen.getByText(translate('floor.home.putaway')));
  expect(push).toHaveBeenCalledWith({ name: 'putaway' });
});

it('APP-FA08 the Receive shortcut opens the delivery picker route', async () => {
  serverAnswers();
  const { push } = await renderHome();
  await fireEvent.press(screen.getByText(translate('floor.home.receive')));
  expect(push).toHaveBeenCalledWith({ name: 'receive' });
  expect(builtRoutes.isBuilt('receive')).toBe(true);
});

it('APP-FA05 the Stock lookup shortcut opens the lookup with no unit named', async () => {
  serverAnswers();
  const { push } = await renderHome();
  await fireEvent.press(screen.getByText(translate('floor.home.stockLookup')));
  expect(push).toHaveBeenCalledWith({ name: 'lookup' });
  expect(builtRoutes.isBuilt('lookup')).toBe(true);
});

describe('#1847 what waits', () => {
  const noFigure = '—';
  const inboundSummary = {
    businessDate: '2026-12-24',
    expectedToday: 3,
    overdue: 0,
    unloading: 0,
    openGoodsReceipts: 0,
    openWithDiscrepancies: 0,
    unloadingAverageMinutes: null,
    activeTotal: 3,
    nextSevenDaysTotal: 3,
  };
  const figureReads: Record<string, () => Promise<Response>> = {
    '/v1/gate/visits/on-site': () => reply({ rows: [], nextPageToken: null, total: 4 }),
    '/v1/purchasing/inbound-board/summary': () => reply(inboundSummary),
    '/v1/inventory/put-away-queue': () =>
      reply({
        rows: [],
        nextPageToken: null,
        counts: { released: 12, to_inspection: 5, qc_hold: 1 },
      }),
  };

  function serverWith(changed: Record<string, () => Promise<Response>> = {}) {
    const reads = { ...figureReads, ...changed };
    return jest.spyOn(globalThis, 'fetch').mockImplementation((url) => {
      const path = Object.keys(reads).find((known) => String(url).includes(known));
      return path === undefined ? reply(workingContext) : (reads[path] ?? networkFailure)();
    });
  }

  /** Waits until the cell of the queue card with this label shows the figure. */
  const findFigure = (label: 'vehicles' | 'expectedToday' | 'putAway', text: string) =>
    waitFor(() => {
      const cell = screen
        .getAllByTestId('label-value-cell')
        .find((one) => within(one).queryByText(translate(`floor.home.queue.${label}`)) !== null);
      expect(cell && within(cell).queryByText(text)).toBeTruthy();
    });

  it('#1847 TC1 shows the figures', async () => {
    serverWith();
    await renderHome();

    await findFigure('vehicles', '4');
    await findFigure('expectedToday', '3');
    await findFigure('putAway', '12');
  });

  it('#1847 TC2 draws only what the person may see', async () => {
    serverWith({ '/v1/gate/visits/on-site': () => statusAnswer(403, {}) });
    await renderHome();

    await findFigure('putAway', '12');
    expect(screen.queryByText(translate('floor.home.queue.vehicles'))).toBeNull();
  });

  it('#1847 TC3 keeps the other figures when one read fails', async () => {
    serverWith({ '/v1/purchasing/inbound-board/summary': () => statusAnswer(500, {}) });
    await renderHome();

    await findFigure('vehicles', '4');
    await findFigure('expectedToday', noFigure);
  });

  it('#1849 TC4 opens the gate pass inbox for a person who may see the gate', async () => {
    serverWith();
    const { push } = await renderHome();

    await fireEvent.press(await screen.findByText(translate('floor.home.openInbox')));
    expect(push).toHaveBeenCalledWith({ name: 'gatePasses' });
  });

  it('#1849 TC4 needs the gate permission: without it the inbox is not there', async () => {
    serverWith({ '/v1/gate/visits/on-site': () => statusAnswer(403, {}) });
    await renderHome();

    await findFigure('putAway', '12');
    expect(screen.queryByText(translate('floor.home.openInbox'))).toBeNull();
  });
});

it('#1848 TC1 the gate pass of a delivery being unloaded opens receiving on it', async () => {
  const fetchSpy = serverKnowsPass([otherRow, unloadingRow]);
  const { push } = await renderHome();
  await scanCode(PASS_CODE.toUpperCase());
  const receiving = { name: 'receiving', goodsReceiptId: unloadingRow.goodsReceiptId };
  await waitFor(() => expect(push).toHaveBeenCalledWith(receiving));
  expect(scanAccepted).toHaveBeenCalledTimes(1);
  expect(scanRequests(fetchSpy)).toHaveLength(0);
});

const heldAtGate: InboundBoardRow['gateStop'] = {
  gateStopId: '0190a3c4-0000-7000-8000-000000000008',
  status: 'held',
  reasonCode: 'papers',
  reasonLabel: null,
  stoppedAt: '2026-12-24T03:00:00.000Z',
  decidedAt: null,
};
const turnedAway: InboundBoardRow['gateStop'] = {
  ...heldAtGate,
  status: 'turned_away',
  decidedAt: '2026-12-24T03:10:00.000Z',
};

it.each<{ says: string; row: Partial<InboundBoardRow> }>([
  { says: 'ER-0001 has not arrived yet', row: { stage: 'expected', arrivedAt: null } },
  {
    says: 'ER-0001 is held at the gate',
    row: { stage: 'expected', arrivedAt: null, gateStop: heldAtGate },
  },
  {
    says: 'ER-0001 was turned away at the gate',
    row: { stage: 'expected', arrivedAt: null, gateStop: turnedAway },
  },
  { says: 'ER-0001 has arrived. Unloading has not started.', row: { stage: 'expected' } },
  { says: 'ER-0001 is unloaded and in review', row: { stage: 'in_review' } },
  {
    says: 'Part of ER-0001 is received. The rest is still expected.',
    row: { stage: 'part_received' },
  },
  { says: 'ER-0001 is already received', row: { stage: 'confirmed' } },
])('#1848 TC2 a gate pass says where its delivery stands: $says', async ({ says, row }) => {
  serverKnowsPass([{ ...unloadingRow, ...row }]);
  const { push } = await renderHome();
  await scanCode(PASS_CODE);
  expect(await screen.findByText(says)).toBeTruthy();
  expect(scanRefused).toHaveBeenCalledTimes(1);
  expect(push).not.toHaveBeenCalled();
});

const STOPPED_LATER = '2026-12-24T10:00:00.000Z';
const RECEIVING_STARTED = '2026-12-24T04:00:00.000Z';
const partReceivedRow = (row: Partial<InboundBoardRow>): InboundBoardRow => ({
  ...unloadingRow,
  stage: 'part_received',
  receivingStartedAt: RECEIVING_STARTED,
  confirmedAt: '2026-12-24T09:00:00.000Z',
  ...row,
});

it.each<{ test: string; says: string; row: Partial<InboundBoardRow> }>([
  {
    test: '#2476 TC1 the next vehicle has arrived, also while the first part was in review',
    says: 'Part of ER-0001 is received. The next vehicle has arrived. Unloading has not started.',
    row: { arrivedAt: '2026-12-24T08:00:00.000Z' },
  },
  {
    test: '#2476 TC2 the rest is still expected when no vehicle came in since the first part',
    says: 'Part of ER-0001 is received. The rest is still expected.',
    row: { arrivedAt: '2026-12-24T03:00:00.000Z' },
  },
  {
    test: '#2476 TC2 the rest is still expected when no gate-in was recorded',
    says: 'Part of ER-0001 is received. The rest is still expected.',
    row: { arrivedAt: null },
  },
  {
    test: '#2476 TC3 a vehicle held after the last gate-in is named first',
    says: 'ER-0001 is held at the gate',
    row: {
      arrivedAt: '2026-12-24T08:00:00.000Z',
      gateStop: { ...heldAtGate, stoppedAt: STOPPED_LATER },
    },
  },
  {
    test: '#2476 TC3 a vehicle turned away after the last gate-in is named first',
    says: 'ER-0001 was turned away at the gate',
    row: {
      arrivedAt: '2026-12-24T08:00:00.000Z',
      gateStop: { ...turnedAway, stoppedAt: STOPPED_LATER, decidedAt: '2026-12-24T10:10:00.000Z' },
    },
  },
])('$test', async ({ says, row }) => {
  serverKnowsPass([partReceivedRow(row)]);
  await renderHome();
  await scanCode(PASS_CODE);
  expect(await screen.findByText(says)).toBeTruthy();
});

it('#1848 TC2 a part-received delivery whose next vehicle is held says so', async () => {
  serverKnowsPass([{ ...unloadingRow, stage: 'part_received', gateStop: heldAtGate }]);
  await renderHome();
  await scanCode(PASS_CODE);
  expect(await screen.findByText('ER-0001 is held at the gate')).toBeTruthy();
});

it('#1848 TC2 the gate pass of a cancelled delivery says that it was cancelled', async () => {
  const expectedReceipt = { ...passSheet.expectedReceipt, status: 'voided' as const };
  serverKnowsPass([], { sheet: { ...passSheet, expectedReceipt } });
  await renderHome();
  await scanCode(PASS_CODE);
  expect(await screen.findByText('ER-0001 was cancelled')).toBeTruthy();
});

it('#1848 TC2 a gate pass whose delivery is not on the board says so', async () => {
  serverKnowsPass([otherRow]);
  await renderHome();
  await scanCode(PASS_CODE);
  expect(
    await screen.findByText('ER-0001 is not among the deliveries of your branch'),
  ).toBeTruthy();
});

it('#1848 TC3 a unit still opens its lookup, and no gate pass is read', async () => {
  const fetchSpy = serverAnswers({ ...emptyScan, scanned: 'HU-7', references: [unit] });
  const { push } = await renderHome();
  await scanCode('HU-7');
  const lookup = { name: 'lookup', handlingUnitId: UNIT_ID, code: 'HU-7' };
  await waitFor(() => expect(push).toHaveBeenCalledWith(lookup));
  const passReads = fetchSpy.mock.calls.filter(([url]) => String(url).includes('/gate-passes/'));
  expect(passReads).toHaveLength(0);
});

it.each([
  [404, `Nothing matches ${PASS_CODE}`],
  [403, 'You may not see deliveries'],
] as const)('#1848 TC4 a gate pass the server answers with %i says so', async (status, says) => {
  serverKnowsPass([unloadingRow], { passStatus: status });
  await renderHome();
  await scanCode(PASS_CODE);
  expect(await screen.findByText(says)).toBeTruthy();
});
