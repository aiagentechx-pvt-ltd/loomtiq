import { fireEvent, render, screen } from '@testing-library/react-native';
import type {
  PutAwayQueuePage,
  PutAwayQueueRow,
  PutAwaySuggestion,
  ScanResult,
} from '@loomtiq/contracts';
import { translate } from '@loomtiq/i18n';
import type { Reachability } from '@loomtiq/mobile-kit';
import { resetCommandIds } from '../testing/device-mock';
import {
  inFieldApp,
  lastOr,
  reply,
  screenPropsFor,
  scanCode,
  type Call,
} from '../testing/field-app-frame';
import { PutawayScreen } from './putaway-screen';

/** What the put-away specs share: the units and bins of a fake server, its answers, and the screen to render. */
export {
  COMMAND_ID_V7,
  answer,
  bodyOf,
  held,
  networkFailure,
  postsTo,
  readsOf,
  reply,
  scanCode,
} from '../testing/field-app-frame';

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

const putAwayResult = (commandId: string) => ({
  commandId,
  movementId: '0190a3c4-0000-7000-8000-000000000f01',
  lineIds: [],
  lines: [],
});
export const putAwayDone = () => reply(putAwayResult('0190a3c4-0000-7000-8000-000000000001'));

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
  /** What each suggestion read answers, by order of reads; the last one repeats. With none, no place is free. */
  suggestions?: Answer<PutAwaySuggestion[]>[];
  /** What a scan of this code answers instead of the known unit and bin labels. */
  scans?: Record<string, () => Promise<Response>>;
}

export function contextOf(businessDate: string | null) {
  return {
    company: null,
    division: null,
    branch: null,
    employee: { code: 'E0042', name: 'Ravi' },
    lastSignInAt: null,
    businessDate,
  };
}

/** The suggestion read of a server with no free place: one answer for each unit asked. */
function nothingFreeFor(url: string): PutAwaySuggestion[] {
  const asked = new URL(url).searchParams.get('handlingUnitIds') ?? '';
  return asked
    .split(',')
    .map((handlingUnitId) => ({ handlingUnitId, place: null, noPlace: 'nothing_free' }));
}

/** A suggestion for a unit: this bin, in this zone. */
export function suggestionFor(
  handlingUnitId: string,
  place: { id: string; path: string },
): PutAwaySuggestion {
  return {
    handlingUnitId,
    place: {
      ...place,
      code: place.path.split('/').pop() ?? place.path,
      zoneKey: 'fast',
      used: 2,
      capacityUnits: 10,
      reasonKeys: ['zone_matches_status', 'has_room'],
    },
    noPlace: null,
  };
}

/** The API the screen uses: the working context, the queue pages, scans by code, and the put-away POST. Each test starts it, and the command ids count from one again. */
export function serverAnswers({
  queues,
  businessDates = [BUSINESS_DATE],
  posts = [],
  scans = {},
  suggestions,
}: Server): Call[] {
  resetCommandIds();
  const calls: Call[] = [];
  let queueReads = 0;
  let contextReads = 0;
  let suggestionReads = 0;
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
    if (url.includes('/put-away-suggestions')) {
      suggestionReads += 1;
      const wanted = lastOr(suggestions ?? [], suggestionReads - 1);
      return answerOf(wanted ?? nothingFreeFor(url));
    }
    const code = decodeURIComponent(url.split('scanned=')[1] ?? '');
    const byHand = scans[code];
    if (byHand !== undefined) return byHand();
    return reply(knownScans[code] ?? { scanned: code, gs1Elements: null, references: [] });
  };
  return calls;
}

const tree = (connection: Reachability) =>
  inFieldApp(<PutawayScreen {...screenPropsFor({ name: 'putaway' }, connection)} />);

export async function renderPutaway(connection: Reachability = 'online') {
  const view = await render(tree(connection));
  return {
    setConnection: (next: Reachability) => view.rerender(tree(next)),
    unmount: () => view.unmount(),
    /** The screen goes, as with Back. The app and its sign-in stay. */
    back: () => view.rerender(inFieldApp(<></>)),
  };
}

/** The outline width of the card with this label: the heavy accent outline is 2, a muted card is 1. */
export function outlineOfCard(labelKey: Parameters<typeof translate>[0]): unknown {
  let node = screen.getByText(translate(labelKey)).parent;
  while (node !== null) {
    const style: unknown = node.props?.style;
    const flat = Array.isArray(style) ? Object.assign({}, ...style.flat()) : style;
    if (typeof flat === 'object' && flat !== null && 'borderWidth' in flat) return flat.borderWidth;
    node = node.parent;
  }
  return undefined;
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
