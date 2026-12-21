import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import type { PutAwayQueuePage, PutAwayQueueRow, ScanResult } from '@loomtiq/contracts';
import { translate } from '@loomtiq/i18n';
import type { Reachability, SignInSession } from '@loomtiq/mobile-kit';
import { MobileUiProvider, scanAccepted, scanRefused } from '@loomtiq/mobile-ui';
import { FieldApiProvider } from '../api/field-api-context';
import type { ScreenProps } from '../navigation/routes';
import { PutawayScreen } from './putaway-screen';

// The device index loads every Expo native module; the camera is not what these tests are about.
let mockIdCount = 0;
jest.mock('@loomtiq/mobile-kit/device', () => ({
  BarcodeCamera: () => null,
  newUuidV7: () => `0190a3c4-0000-7000-8000-${String(++mockIdCount).padStart(12, '0')}`,
}));

const session: SignInSession = {
  accessToken: jest.fn().mockResolvedValue('token'),
  signOut: jest.fn().mockResolvedValue({ signedOut: true, revokeFailed: false }),
  signIn: jest.fn().mockResolvedValue(undefined),
};

jest.mock('@loomtiq/mobile-ui', () => ({
  ...jest.requireActual<typeof import('@loomtiq/mobile-ui')>('@loomtiq/mobile-ui'),
  scanAccepted: jest.fn(),
  scanRefused: jest.fn(),
}));

const FIRST_UNIT_ID = '0190a3c4-0000-7000-8000-000000000a01';
const SECOND_UNIT_ID = '0190a3c4-0000-7000-8000-000000000a02';
const THIRD_UNIT_ID = '0190a3c4-0000-7000-8000-000000000a03';
const BIN_ID = '0190a3c4-0000-7000-8000-000000000b01';
const OTHER_BIN_ID = '0190a3c4-0000-7000-8000-000000000b02';
const ITEM_ID = '0190a3c4-0000-7000-8000-000000000c01';
const LOT_ID = '0190a3c4-0000-7000-8000-000000000c02';
const RECEIVING_ID = '0190a3c4-0000-7000-8000-000000000d01';
const BUSINESS_DATE = '2026-12-21';
const COMMAND_ID_V7 = /^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const REFUSAL = 'This stock cannot go to that place.';

const baseRow = {
  bucket: 'released' as const,
  location: { id: RECEIVING_ID, code: 'RCV', path: 'Fabric store/RCV' },
  contentsMore: 0,
  lastMovementAt: '2026-12-20T08:00:00.000Z',
};

function unitRow(id: string, code: string): PutAwayQueueRow {
  return {
    ...baseRow,
    kind: 'handling_unit',
    rowKey: id,
    handlingUnit: { id, code, typeKey: 'pallet' },
    unitCount: 24,
    contents: [
      {
        item: { id: ITEM_ID, code: 'TW-2/1-140', name: 'Twill' },
        lot: { id: LOT_ID, code: 'L-2291' },
        quantity: { value: '820', unit: 'KG' },
      },
    ],
  };
}

const looseRow: PutAwayQueueRow = {
  ...baseRow,
  kind: 'stock_line',
  rowKey: 'loose-1',
  stockKeyId: '0190a3c4-0000-7000-8000-000000000e01',
  contents: [],
};

const firstUnit = unitRow(FIRST_UNIT_ID, 'PAL-0188');
const secondUnit = unitRow(SECOND_UNIT_ID, 'PAL-0189');

const unitScan = (id: string, code: string): ScanResult => ({
  scanned: code,
  gs1Elements: null,
  references: [{ kind: 'handling_unit', handlingUnitId: id, code, typeKey: 'pallet' }],
});
const binScan = (locationId: string, path: string): ScanResult => ({
  scanned: path,
  gs1Elements: null,
  references: [{ kind: 'location', locationId, path }],
});
const scans: Record<string, ScanResult> = {
  'PAL-0188': unitScan(FIRST_UNIT_ID, 'PAL-0188'),
  'PAL-0189': unitScan(SECOND_UNIT_ID, 'PAL-0189'),
  'F-B07-03': binScan(BIN_ID, 'Fabric store/F-B07-03'),
  'F-B07-04': binScan(OTHER_BIN_ID, 'Fabric store/F-B07-04'),
};

function page(rows: PutAwayQueueRow[], nextPageToken: string | null = null): PutAwayQueuePage {
  return { rows, nextPageToken, counts: { released: rows.length, to_inspection: 0, qc_hold: 0 } };
}

const answer = (status: number, body: unknown): Response =>
  ({ ok: status < 400, status, json: () => Promise.resolve(body) }) as Response;
const reply = (body: unknown): Response => answer(200, { ['data']: body });
const putAwayResult = (commandId: string) => ({
  commandId,
  movementId: '0190a3c4-0000-7000-8000-000000000f01',
  lineIds: [],
  lines: [],
});

interface Server {
  /** The queue pages in order, by their page token (the first has none). */
  queues: PutAwayQueuePage[];
  businessDate?: string | null;
  /** What each POST answers, in order; the last one repeats. */
  posts?: (() => Promise<Response>)[];
}

/** The API the screen uses: the working context, the queue, scans by code, and the put-away POST. */
function serverAnswers({ queues, businessDate = BUSINESS_DATE, posts = [] }: Server) {
  let queueReads = 0;
  let postCount = 0;
  const context = {
    company: null,
    division: null,
    branch: null,
    financialYear: null,
    employee: { code: 'E0042', name: 'Ravi' },
    lastSignInAt: null,
    businessDate,
  };
  return jest.spyOn(globalThis, 'fetch').mockImplementation((url, init) => {
    const address = String(url);
    if (init?.method === 'POST') {
      const send = posts[Math.min(postCount, posts.length - 1)];
      postCount += 1;
      return send === undefined ? Promise.resolve(reply({})) : send();
    }
    if (address.includes('/auth/context')) return Promise.resolve(reply(context));
    if (address.includes('/put-away-queue')) {
      const token = address.split('pageToken=')[1];
      const index = token === undefined ? queueReads : Number(decodeURIComponent(token));
      if (token === undefined) queueReads += 1;
      const wanted =
        queues[Math.min(token === undefined ? queueReads - 1 : index, queues.length - 1)];
      return Promise.resolve(reply(wanted ?? page([])));
    }
    const code = decodeURIComponent(address.split('scanned=')[1] ?? '');
    return Promise.resolve(
      reply(scans[code] ?? { scanned: code, gs1Elements: null, references: [] }),
    );
  });
}

const postsTo = (fetchSpy: jest.SpyInstance) =>
  fetchSpy.mock.calls.filter(([, init]) => init?.method === 'POST');
const bodyOf = (call: unknown[] | undefined): Record<string, unknown> =>
  JSON.parse(String((call?.[1] as { body?: string } | undefined)?.body ?? '{}'));

function propsFor(connection: Reachability): ScreenProps {
  return {
    route: { name: 'putaway' },
    push: jest.fn(),
    back: jest.fn(),
    person: { employeeCode: 'E0042' },
    device: { deviceUnitCode: 'P03', deviceGateName: 'Main gate' },
    connection,
    onSignOut: jest.fn(),
  };
}

// One client for the whole test: a rerender with a new one would read the queue again.
const settings = { apiBaseUrl: 'http://localhost:3000' };
const report = { callSucceeded: jest.fn(), callFailed: jest.fn() };

function tree(connection: Reachability) {
  return (
    <MobileUiProvider>
      <FieldApiProvider session={session} settings={settings} report={report}>
        <PutawayScreen {...propsFor(connection)} />
      </FieldApiProvider>
    </MobileUiProvider>
  );
}

async function renderPutaway(connection: Reachability = 'online') {
  const view = await render(tree(connection));
  return { goOffline: () => view.rerender(tree('offline')) };
}

async function scanCode(code: string) {
  await fireEvent.changeText(screen.getByLabelText(translate('floor.dock.label')), code);
  await fireEvent.press(screen.getByLabelText(translate('floor.dock.submit')));
}

/** Scans the unit and then the bin, waiting for the Confirm button. */
async function scanUnitAndBin(unitCode = 'PAL-0188', binCode = 'F-B07-03') {
  await scanCode(unitCode);
  await screen.findByText(translate('floor.putaway.scanned', { code: unitCode }));
  await scanCode(binCode);
  await screen.findByText(translate('floor.putaway.scanned', { code: binCode }));
}

const confirmButton = () =>
  screen.getByRole('button', { name: translate('floor.putaway.confirmDrop') });

beforeEach(() => {
  mockIdCount = 0;
  jest.mocked(scanAccepted).mockClear();
  jest.mocked(scanRefused).mockClear();
});
afterEach(() => jest.restoreAllMocks());

it('APP-FA07 TC1 two released units show "Putaway · 1 of 2" and the first unit in Take', async () => {
  serverAnswers({ queues: [page([firstUnit, secondUnit])] });
  await renderPutaway();
  expect(
    await screen.findByText(translate('floor.putaway.title', { position: 1, total: 2 })),
  ).toBeTruthy();
  expect(screen.getByText(translate('floor.putaway.take'))).toBeTruthy();
  expect(screen.getByText('PAL-0188')).toBeTruthy();
  expect(screen.getByText('24 pallet · TW-2/1-140 Twill · L-2291')).toBeTruthy();
  expect(screen.getByText(translate('floor.putaway.off.noRule'))).toBeTruthy();
  expect(screen.getByText(translate('floor.putaway.binFull'))).toBeTruthy();
});

it('APP-FA07 TC1 a second page of the queue counts in the total and loose lines are counted apart', async () => {
  serverAnswers({
    queues: [
      page([firstUnit, looseRow], '1'),
      page([secondUnit, unitRow(THIRD_UNIT_ID, 'PAL-0190')]),
    ],
  });
  await renderPutaway();
  expect(
    await screen.findByText(translate('floor.putaway.title', { position: 1, total: 3 })),
  ).toBeTruthy();
  expect(screen.getByText(translate('floor.putaway.looseLines', { count: 1 }))).toBeTruthy();
});

it('APP-FA07 TC2 another unit at step 1 is refused with vibration and the step stays', async () => {
  serverAnswers({ queues: [page([firstUnit, secondUnit])] });
  await renderPutaway();
  await screen.findByText('PAL-0188');
  await scanCode('PAL-0189');
  expect(
    await screen.findByText(translate('floor.putaway.wrongUnit', { code: 'PAL-0188' })),
  ).toBeTruthy();
  expect(scanRefused).toHaveBeenCalledTimes(1);
  expect(screen.getByText(translate('floor.putaway.scanUnit', { code: 'PAL-0188' }))).toBeTruthy();
});

it('APP-FA07 TC2 a bin code that matches nothing is refused and the unit step stays done', async () => {
  serverAnswers({ queues: [page([firstUnit])] });
  await renderPutaway();
  await screen.findByText('PAL-0188');
  await scanCode('PAL-0188');
  await screen.findByText(translate('floor.putaway.scanned', { code: 'PAL-0188' }));
  await scanCode('NOPE');
  expect(await screen.findByText(translate('floor.home.noMatch', { code: 'NOPE' }))).toBeTruthy();
  expect(screen.getByText(translate('floor.putaway.scanned', { code: 'PAL-0188' }))).toBeTruthy();
});

it('APP-FA07 TC3 the unit and the bin confirmed send one POST with the line, the date and a v7 id, then the next unit', async () => {
  const fetchSpy = serverAnswers({
    queues: [page([firstUnit, secondUnit]), page([secondUnit])],
    posts: [() => Promise.resolve(reply(putAwayResult('0190a3c4-0000-7000-8000-000000000001')))],
  });
  await renderPutaway();
  await screen.findByText('PAL-0188');
  await scanUnitAndBin();
  await fireEvent.press(confirmButton());
  await waitFor(() => expect(screen.getByText('PAL-0189')).toBeTruthy());
  const posts = postsTo(fetchSpy);
  expect(posts).toHaveLength(1);
  expect(String(posts[0]?.[0])).toContain('/v1/inventory/movements/put-away-handling-units');
  const body = bodyOf(posts[0]);
  expect(body['lines']).toEqual([{ handlingUnitId: FIRST_UNIT_ID, toLocationId: BIN_ID }]);
  expect(body['businessDate']).toBe(BUSINESS_DATE);
  expect(String(body['commandId'])).toMatch(COMMAND_ID_V7);
  expect(
    screen.getByText(translate('floor.putaway.title', { position: 1, total: 1 })),
  ).toBeTruthy();
});

it('APP-FA07 TC3 a second press while the POST runs sends nothing more', async () => {
  let release: (response: Response) => void = () => undefined;
  const held = new Promise<Response>((resolve) => {
    release = resolve;
  });
  const fetchSpy = serverAnswers({ queues: [page([firstUnit])], posts: [() => held] });
  await renderPutaway();
  await screen.findByText('PAL-0188');
  await scanUnitAndBin();
  await fireEvent.press(confirmButton());
  await fireEvent.press(confirmButton());
  await scanCode('F-B07-04');
  expect(postsTo(fetchSpy)).toHaveLength(1);
  await act(async () => release(reply(putAwayResult('0190a3c4-0000-7000-8000-000000000001'))));
});

it('APP-FA07 TC4 after a network failure the retry sends the same commandId', async () => {
  const fetchSpy = serverAnswers({
    queues: [page([firstUnit])],
    posts: [
      () => Promise.reject(new TypeError('Network request failed')),
      () => Promise.resolve(reply(putAwayResult('0190a3c4-0000-7000-8000-000000000001'))),
    ],
  });
  await renderPutaway();
  await screen.findByText('PAL-0188');
  await scanUnitAndBin();
  await fireEvent.press(confirmButton());
  expect(await screen.findByText(translate('floor.putaway.sendFailed'))).toBeTruthy();
  await fireEvent.press(confirmButton());
  await waitFor(() => expect(postsTo(fetchSpy)).toHaveLength(2));
  const [first, second] = postsTo(fetchSpy).map(bodyOf);
  expect(first?.['commandId']).toBe(second?.['commandId']);
});

it('APP-FA07 TC4 a different bin after a failure is a new intent with a new commandId', async () => {
  const fetchSpy = serverAnswers({
    queues: [page([firstUnit])],
    posts: [() => Promise.reject(new TypeError('Network request failed'))],
  });
  await renderPutaway();
  await screen.findByText('PAL-0188');
  await scanUnitAndBin();
  await fireEvent.press(confirmButton());
  await screen.findByText(translate('floor.putaway.sendFailed'));
  await scanCode('F-B07-04');
  await screen.findByText(translate('floor.putaway.scanned', { code: 'F-B07-04' }));
  await fireEvent.press(confirmButton());
  await waitFor(() => expect(postsTo(fetchSpy)).toHaveLength(2));
  const [first, second] = postsTo(fetchSpy).map(bodyOf);
  expect(first?.['commandId']).not.toBe(second?.['commandId']);
});

it('APP-FA07 TC5 a 422 route_not_allowed shows its message and keeps the steps, and the worker can skip to the next unit', async () => {
  serverAnswers({
    queues: [page([firstUnit, secondUnit])],
    posts: [() => Promise.resolve(answer(422, { code: 'route_not_allowed', message: REFUSAL }))],
  });
  await renderPutaway();
  await screen.findByText('PAL-0188');
  await scanUnitAndBin();
  await fireEvent.press(confirmButton());
  expect(await screen.findByText(REFUSAL)).toBeTruthy();
  expect(screen.getByText(translate('floor.putaway.scanned', { code: 'PAL-0188' }))).toBeTruthy();
  expect(screen.getByText(translate('floor.putaway.scanned', { code: 'F-B07-03' }))).toBeTruthy();
  await fireEvent.press(screen.getByText(translate('floor.putaway.skip')));
  expect(await screen.findByText('PAL-0189')).toBeTruthy();
  expect(
    screen.getByText(translate('floor.putaway.title', { position: 2, total: 2 })),
  ).toBeTruthy();
});

it('APP-FA07 TC5 a 409 shows its message too', async () => {
  serverAnswers({
    queues: [page([firstUnit])],
    posts: [() => Promise.resolve(answer(409, { code: 'idempotency_conflict', message: REFUSAL }))],
  });
  await renderPutaway();
  await screen.findByText('PAL-0188');
  await scanUnitAndBin();
  await fireEvent.press(confirmButton());
  expect(await screen.findByText(REFUSAL)).toBeTruthy();
});

it('APP-FA07 TC6 offline turns Confirm off with the network reason', async () => {
  const fetchSpy = serverAnswers({ queues: [page([firstUnit])] });
  const { goOffline } = await renderPutaway();
  await screen.findByText('PAL-0188');
  await scanUnitAndBin();
  await goOffline();
  expect(
    screen.getByText(translate('floor.off.needsNetwork'), { includeHiddenElements: true }),
  ).toBeTruthy();
  await fireEvent.press(confirmButton());
  expect(postsTo(fetchSpy)).toHaveLength(0);
});

it('APP-FA07 TC6 a person with no branch date has Confirm turned off with its reason', async () => {
  const fetchSpy = serverAnswers({ queues: [page([firstUnit])], businessDate: null });
  await renderPutaway();
  await screen.findByText('PAL-0188');
  await scanUnitAndBin();
  expect(
    await screen.findByText(translate('floor.putaway.off.noBranchDate'), {
      includeHiddenElements: true,
    }),
  ).toBeTruthy();
  await fireEvent.press(confirmButton());
  expect(postsTo(fetchSpy)).toHaveLength(0);
});

it('APP-FA07 TC7 an empty queue says "Nothing waits for put-away"', async () => {
  serverAnswers({ queues: [page([])] });
  await renderPutaway();
  expect(await screen.findByText(translate('floor.putaway.empty'))).toBeTruthy();
});

it('APP-FA07 TC7 a queue with only loose lines is empty and counts them', async () => {
  serverAnswers({ queues: [page([looseRow])] });
  await renderPutaway();
  expect(await screen.findByText(translate('floor.putaway.empty'))).toBeTruthy();
  expect(screen.getByText(translate('floor.putaway.looseLines', { count: 1 }))).toBeTruthy();
});
