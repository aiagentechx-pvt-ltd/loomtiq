import { fireEvent, render, screen } from '@testing-library/react-native';
import type { PutAwayQueuePage, PutAwayQueueRow, ScanResult } from '@loomtiq/contracts';
import { translate } from '@loomtiq/i18n';
import type { Reachability, SignInSession } from '@loomtiq/mobile-kit';
import { MobileUiProvider } from '@loomtiq/mobile-ui';
import { FieldApiProvider } from '../api/field-api-context';
import type { ScreenProps } from '../navigation/routes';
import { resetCommandIds } from './putaway-device-mock';
import { PutawayScreen } from './putaway-screen';

/** What the put-away specs share: the units and bins of a fake server, its answers, and the screen to render. */
const session: SignInSession = {
  accessToken: () => Promise.resolve('token'),
  signOut: () => Promise.resolve({ signedOut: true, revokeFailed: false }),
  signIn: () => Promise.resolve(),
};

export const FIRST_UNIT_ID = '0190a3c4-0000-7000-8000-000000000a01';
const SECOND_UNIT_ID = '0190a3c4-0000-7000-8000-000000000a02';
const THIRD_UNIT_ID = '0190a3c4-0000-7000-8000-000000000a03';
const FOURTH_UNIT_ID = '0190a3c4-0000-7000-8000-000000000a04';
export const BIN_ID = '0190a3c4-0000-7000-8000-000000000b01';
export const OTHER_BIN_ID = '0190a3c4-0000-7000-8000-000000000b02';
const ITEM_ID = '0190a3c4-0000-7000-8000-000000000c01';
const LOT_ID = '0190a3c4-0000-7000-8000-000000000c02';
const RECEIVING_ID = '0190a3c4-0000-7000-8000-000000000d01';
/** The branch date the working context answers: it is never the day the device clock shows. */
export const BUSINESS_DATE = '2026-12-18';
export const NEXT_BUSINESS_DATE = '2026-12-19';
export const COMMAND_ID_V7 =
  /^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
export const REFUSAL = 'This stock cannot go to that place.';
/** A bin label holds the bin's full path: the server finds a place by its path. */
export const BIN_PATH = 'Fabric store/F-B07-03';
export const OTHER_BIN_PATH = 'Fabric store/F-B07-04';

/** For `jest.useFakeTimers`: only the date is faked (to another day than the branch's), so waits keep running. */
export const DEVICE_DAY_TIMERS = {
  now: new Date('2026-12-24T09:30:00.000Z'),
  doNotFake: [
    'setTimeout',
    'clearTimeout',
    'setInterval',
    'clearInterval',
    'setImmediate',
    'clearImmediate',
    'nextTick',
    'queueMicrotask',
    'requestAnimationFrame',
    'cancelAnimationFrame',
  ],
} as const;

const baseRow = {
  bucket: 'released' as const,
  location: { id: RECEIVING_ID, code: 'RCV', path: 'Fabric store/RCV' },
  contentsMore: 0,
  lastMovementAt: '2026-12-20T08:00:00.000Z',
};

/** A pallet row: `unitCount` counts the pallet itself, so 25 is a pallet of 24 rolls. */
export function unitRow(id: string, code: string, unitCount = 25): PutAwayQueueRow {
  return {
    ...baseRow,
    kind: 'handling_unit',
    rowKey: id,
    handlingUnit: { id, code, typeKey: 'pallet' },
    unitCount,
    contents: [
      {
        item: { id: ITEM_ID, code: 'TW-2/1-140', name: 'Twill' },
        lot: { id: LOT_ID, code: 'L-2291' },
        quantity: { value: '820', unit: 'KG' },
      },
    ],
  };
}

export const looseRow: PutAwayQueueRow = {
  ...baseRow,
  kind: 'stock_line',
  rowKey: 'loose-1',
  stockKeyId: '0190a3c4-0000-7000-8000-000000000e01',
  contents: [],
};

export const firstUnit = unitRow(FIRST_UNIT_ID, 'PAL-0188');
export const secondUnit = unitRow(SECOND_UNIT_ID, 'PAL-0189');
export const thirdUnit = unitRow(THIRD_UNIT_ID, 'PAL-0190');
export const fourthUnit = unitRow(FOURTH_UNIT_ID, 'PAL-0191');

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
const knownScans: Record<string, ScanResult> = {
  'PAL-0188': unitScan(FIRST_UNIT_ID, 'PAL-0188'),
  'PAL-0189': unitScan(SECOND_UNIT_ID, 'PAL-0189'),
  'PAL-0190': unitScan(THIRD_UNIT_ID, 'PAL-0190'),
  'PAL-0191': unitScan(FOURTH_UNIT_ID, 'PAL-0191'),
  [BIN_PATH]: binScan(BIN_ID, BIN_PATH),
  [OTHER_BIN_PATH]: binScan(OTHER_BIN_ID, OTHER_BIN_PATH),
};

export function page(
  rows: PutAwayQueueRow[],
  nextPageToken: string | null = null,
): PutAwayQueuePage {
  return { rows, nextPageToken, counts: { released: rows.length, to_inspection: 0, qc_hold: 0 } };
}

export const answer = (status: number, body: unknown): Promise<Response> =>
  Promise.resolve(new Response(JSON.stringify(body), { status }));
export const reply = (body: unknown): Promise<Response> => answer(200, { ['data']: body });
const putAwayResult = (commandId: string) => ({
  commandId,
  movementId: '0190a3c4-0000-7000-8000-000000000f01',
  lineIds: [],
  lines: [],
});
export const networkFailure = (): Promise<Response> =>
  Promise.reject(new TypeError('Network request failed'));
export const putAwayDone = () => reply(putAwayResult('0190a3c4-0000-7000-8000-000000000001'));

/** A call the test answers by hand, whenever it likes. */
export function held() {
  let release: (response: Promise<Response>) => void = () => undefined;
  const response = new Promise<Response>((resolve) => {
    release = (answerNow) => resolve(answerNow);
  });
  return { answer: () => response, release };
}

type Held = () => Promise<Response>;
type Answer<T> = T | Held;

const isHeld = (wanted: unknown): wanted is Held => typeof wanted === 'function';

function answerOf<T>(wanted: Answer<T>): Promise<Response> {
  return isHeld(wanted) ? wanted() : reply(wanted);
}

export interface Server {
  /** The queue, one entry per read, by order of reads; the last one repeats. */
  queues: Answer<PutAwayQueuePage>[];
  /** The working context's business date, one entry per read; the last one repeats. */
  businessDates?: Answer<string | null>[];
  /** What each POST answers, in order; the last one repeats. */
  posts?: (() => Promise<Response>)[];
  /** What a scan of this code answers instead of the known unit and bin labels. */
  scans?: Record<string, () => Promise<Response>>;
}

export interface Call {
  url: string;
  method: string;
  body: string | undefined;
}

const lastOr = <T,>(list: T[], index: number): T | undefined =>
  list[Math.min(index, list.length - 1)];

function contextOf(businessDate: string | null) {
  return {
    company: null,
    division: null,
    branch: null,
    financialYear: null,
    employee: { code: 'E0042', name: 'Ravi' },
    lastSignInAt: null,
    businessDate,
  };
}

/** The API the screen uses: the working context, the queue pages, scans by code, and the put-away POST. Each test starts it, and the command ids count from one again. */
export function serverAnswers({
  queues,
  businessDates = [BUSINESS_DATE],
  posts = [],
  scans = {},
}: Server): Call[] {
  resetCommandIds();
  const calls: Call[] = [];
  let queueReads = 0;
  let contextReads = 0;
  globalThis.fetch = (input, init) => {
    const url = String(input);
    const method = init?.method ?? 'GET';
    const body = typeof init?.body === 'string' ? init.body : undefined;
    calls.push({ url, method, body });
    if (method === 'POST') {
      const posted = calls.filter((call) => call.method === 'POST').length - 1;
      return lastOr(posts, posted)?.() ?? reply({});
    }
    if (url.includes('/auth/context')) {
      contextReads += 1;
      const wanted = lastOr(businessDates, contextReads - 1) ?? null;
      return isHeld(wanted) ? wanted() : reply(contextOf(wanted));
    }
    if (url.includes('/put-away-queue')) {
      const token = url.split('pageToken=')[1];
      if (token === undefined) queueReads += 1;
      const index = token === undefined ? queueReads - 1 : Number(decodeURIComponent(token));
      return answerOf(lastOr(queues, index) ?? page([]));
    }
    const code = decodeURIComponent(url.split('scanned=')[1] ?? '');
    const byHand = scans[code];
    if (byHand !== undefined) return byHand();
    return reply(knownScans[code] ?? { scanned: code, gs1Elements: null, references: [] });
  };
  return calls;
}

export const postsTo = (calls: Call[]) => calls.filter((call) => call.method === 'POST');
/** The reads (GET) whose address holds this part. */
export const readsOf = (calls: Call[], part: string) =>
  calls.filter((call) => call.method !== 'POST' && call.url.includes(part));
export function bodyOf(call: Call | undefined): Record<string, unknown> {
  const parsed: unknown = JSON.parse(call?.body ?? '{}');
  return typeof parsed === 'object' && parsed !== null
    ? Object.fromEntries(Object.entries(parsed))
    : {};
}

function propsFor(connection: Reachability): ScreenProps {
  return {
    route: { name: 'putaway' },
    push: () => undefined,
    back: () => undefined,
    person: { employeeCode: 'E0042' },
    device: { deviceUnitCode: 'P03', deviceGateName: 'Main gate' },
    connection,
    onSignOut: () => undefined,
  };
}

// One client for the whole test: a rerender with a new one would read the queue again.
const settings = { apiBaseUrl: 'http://localhost:3000' };
const report = { callSucceeded: () => undefined, callFailed: () => undefined };

function tree(connection: Reachability) {
  return (
    <MobileUiProvider>
      <FieldApiProvider session={session} settings={settings} report={report}>
        <PutawayScreen {...propsFor(connection)} />
      </FieldApiProvider>
    </MobileUiProvider>
  );
}

export async function renderPutaway(connection: Reachability = 'online') {
  const view = await render(tree(connection));
  return {
    setConnection: (next: Reachability) => view.rerender(tree(next)),
    unmount: () => view.unmount(),
  };
}

export async function scanCode(code: string) {
  await fireEvent.changeText(screen.getByLabelText(translate('floor.dock.label')), code);
  await fireEvent.press(screen.getByLabelText(translate('floor.dock.submit')));
}

/** What the steps list says once a bin was scanned: the last part of its path. */
const labelOf = (path: string) => path.split('/').pop() ?? path;

export const scannedText = (code: string) => translate('floor.putaway.scanned', { code });

/** Scans the unit and then the bin, waiting for each step to show as done. */
export async function scanUnitAndBin(unitCode = 'PAL-0188', binPath = BIN_PATH) {
  await scanCode(unitCode);
  await screen.findByText(scannedText(unitCode));
  await scanCode(binPath);
  await screen.findByText(scannedText(labelOf(binPath)));
}

export async function pressConfirm(): Promise<void> {
  await fireEvent.press(
    screen.getByRole('button', { name: translate('floor.putaway.confirmDrop') }),
  );
}
