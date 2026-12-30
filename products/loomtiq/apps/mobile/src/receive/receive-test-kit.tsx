import { fireEvent, render, screen } from '@testing-library/react-native';
import {
  purchasingCommandErrors,
  type GoodsReceiptDetail,
  type ReceivedPackages,
  type ReceivedUnits,
  type Unloading,
  type UnloadingResult,
} from '@loomtiq/contracts';
import { translate } from '@loomtiq/i18n';
import type { Reachability } from '@loomtiq/mobile-kit';
import { resetCommandIds } from '../testing/device-mock';
import {
  answer,
  inFieldApp,
  lastOr,
  reply,
  screenPropsFor,
  type Call,
} from '../testing/field-app-frame';
import { ReceiveScreen } from './receive-screen';

/** What the receive specs share: a fake server for one goods receipt, and the screen to render. */
export const RECEIPT_ID = '0190a3c4-0000-7000-8000-0000000b0001';
export const OTHER_RECEIPT_ID = '0190a3c4-0000-7000-8000-0000000b0009';
const PERSON = { id: '0190a3c4-0000-7000-8000-0000000b0002', name: 'Ravi' };
const SUPPLIER = {
  id: '0190a3c4-0000-7000-8000-0000000b0003',
  code: 'ACME',
  name: 'Acme Textiles',
};
const ITEM = { id: '0190a3c4-0000-7000-8000-0000000b0004', code: 'TW-2/1-140', name: 'Twill' };
const ORDER_LINE_ID = '0190a3c4-0000-7000-8000-0000000b0005';
const LOCATION_ID = '0190a3c4-0000-7000-8000-0000000b0006';
export const UNLOADING_PATH = `/v1/purchasing/goods-receipts/${RECEIPT_ID}/unloading`;
export const PACKAGES_PATH = `/v1/purchasing/goods-receipts/${RECEIPT_ID}/packages`;
const RECEIPT_PATH = `/v1/purchasing/goods-receipts/${RECEIPT_ID}`;
export const FLAG_PATH = `/v1/purchasing/goods-receipts/${RECEIPT_ID}/package-issues`;
const ISSUE_REASONS_PATH = '/v1/purchasing/package-issue-reasons';
const UPLOADS_PATH = '/v1/files/uploads';
const TYPES_PATH = '/v1/purchasing/package-types';
export const UNITS_PATH = `/v1/purchasing/goods-receipts/${RECEIPT_ID}/received-units`;
export const CLOSE_PATH = `/v1/purchasing/goods-receipts/${RECEIPT_ID}/pallets/close`;
const CONTEXT_PATH = '/auth/context';
export const BUSINESS_DATE = '2026-12-18';
/** The device's clock for the specs that tick: it is the instant the server says the stretch began. */
const STRETCH_BEGAN = '2026-12-21T09:00:00.000Z';
/** The sentence the server refuses an action with when it does not fit the unloading state. */
export const REFUSAL = purchasingCommandErrors.unloadingNotAllowed.message;

/**
 * The server's real refusal of an unloading action: a 400 `WRITE-001` with the sentence in the
 * first field (`WriteError` through `WriteErrorFilter`). The other statuses are the coded refusals
 * the field client also reads as the server refusing the request.
 */
export const unloadingRefusal =
  (status = 400) =>
  () =>
    status === 400
      ? answer(400, {
          code: 'WRITE-001',
          message: 'The request is not valid.',
          fields: [{ field: 'action', message: REFUSAL }],
        })
      : answer(status, { code: 'WRITE-003', message: REFUSAL });

export const runningUnloading: Unloading = {
  state: 'running',
  workedSeconds: 2280,
  runningSince: STRETCH_BEGAN,
  events: [],
};
export const pausedUnloading: Unloading = {
  state: 'paused',
  workedSeconds: 2280,
  runningSince: null,
  events: [],
};

const quantity = (value: string, unit: string) => ({ value, unit });

/** `count` received units of one type; the unit ids count up from 1 within the type. */
function unitsOf(typeKey: string, count: number): GoodsReceiptDetail['lines'][number]['units'] {
  const idEnd = typeKey === 'roll' ? '1' : '3';
  return Array.from({ length: count }, (_, index) => ({
    unitId: `0190a3c4-0000-7000-8000-${String(index + 1).padStart(12, idEnd)}`,
    code: null,
    typeKey,
    quantity: quantity('92.4', 'M'),
    attributes: [],
    matchesDeclaredUnitId: null,
    pallet: null,
  }));
}

/** A receipt of one line holding `unitsReceived` units of type `roll`, and `cartons` of type `carton`. */
export function receiptOf(
  unloading: Unloading,
  unitsReceived = 74,
  cartons = 0,
): GoodsReceiptDetail {
  return {
    id: RECEIPT_ID,
    number: null,
    version: 1,
    status: 'draft',
    businessDate: '2026-12-21',
    supplier: SUPPLIER,
    expectedReceiptId: null,
    deliveryNoteRef: 'PL-77134',
    vehicleRef: 'TRK-4471',
    startedAt: '2026-12-21T08:00:00.000Z',
    confirmedAt: null,
    createdBy: PERSON,
    lastSavedBy: PERSON,
    needsApproval: false,
    movementId: null,
    unloading,
    waitingCharge: null,
    photoFileIds: [],
    note: null,
    packageIssues: [],
    lines: [
      {
        lineId: '0190a3c4-0000-7000-8000-0000000b0007',
        lineNumber: 1,
        purchaseOrder: { id: '0190a3c4-0000-7000-8000-0000000b0008', number: 'PO-1' },
        purchaseOrderLineId: ORDER_LINE_ID,
        item: ITEM,
        variant: null,
        expectedQuantity: quantity('120', 'EA'),
        countedQuantity: quantity(String(unitsReceived), 'EA'),
        acceptedQuantity: quantity(String(unitsReceived), 'EA'),
        toLocation: { id: LOCATION_ID, code: 'RCV' },
        lot: null,
        units: [...unitsOf('roll', unitsReceived), ...unitsOf('carton', cartons)],
        discrepancies: [],
        replacesClaims: [],
        toleranceCheck: {
          openQuantity: quantity('120', 'EA'),
          overPercent: '10',
          underPercent: '10',
          approvalBeyond: false,
          result: 'within',
        },
        needsApproval: false,
      },
    ],
  };
}

/** `declared` packages of type `roll`: R-0001 with the supplier's number SUP-0001, and so on. */
export function packagesOf(declared = 120): ReceivedPackages {
  return {
    goodsReceiptId: RECEIPT_ID,
    reasonsMissing: 0,
    rows: Array.from({ length: declared }, (_, index) => {
      const number = String(index + 1).padStart(4, '0');
      return {
        packageId: `0190a3c4-0000-7000-8000-${String(index + 1).padStart(12, '2')}`,
        packageCode: `R-${number}`,
        label: `SUP-${number}`,
        typeKey: 'roll',
        lotCode: 'L-2292',
        purchaseOrderLineId: ORDER_LINE_ID,
        keptInUnits: true,
        quantity: quantity('92.4', 'M'),
        declaredGrossWeight: quantity('31.2', 'KG'),
        weighing: null,
      };
    }),
  };
}

/** A pack that does not say what its types may hold: recording is off. */
const packageTypes = { rows: [{ typeKey: 'roll', label: 'Rolls', attributes: [] }] };

/** The pack's reasons for flagging a package. */
export const issueReasons = {
  rows: [
    { code: 'wet', label: 'Wet package' },
    { code: 'torn', label: 'Torn wrapping' },
  ],
};

/** A pack whose pallet may hold rolls and cartons, and whose roll and carton hold nothing. */
export const palletTypes = {
  rows: [
    { typeKey: 'roll', label: 'Rolls', attributes: [], mayContain: [] },
    { typeKey: 'carton', label: 'Cartons', attributes: [], mayContain: [] },
    { typeKey: 'pallet', label: 'Pallet', attributes: [], mayContain: ['roll', 'carton'] },
  ],
};
/** A second type that may hold rolls: a new pallet then asks which. */
export const twoPalletTypes = {
  rows: [
    ...palletTypes.rows,
    { typeKey: 'crate', label: 'Crate', attributes: [], mayContain: ['roll'] },
  ],
};

export const unitsReply =
  (units: ReceivedUnits['units'], pallets: ReceivedUnits['pallets']) => (): Promise<Response> =>
    reply({ goodsReceiptId: RECEIPT_ID, units, pallets });

export const palletOf = (
  code: string,
  unitCount: number,
  { closedAt = null, typeKey = 'pallet' }: { closedAt?: string | null; typeKey?: string } = {},
): ReceivedUnits['pallets'][number] => ({
  code,
  typeKey,
  unitCount,
  openedAt: '2026-12-21T08:30:00.000Z',
  closedAt,
  closedBy: closedAt === null ? null : PERSON,
});

export const workingContext = {
  company: null,
  division: null,
  branch: null,
  employee: { code: 'E0042', name: 'Ravi' },
  lastSignInAt: null,
  businessDate: BUSINESS_DATE,
};

export const unloadingResult = (state: UnloadingResult['state']): UnloadingResult => ({
  commandId: '0190a3c4-0000-7000-8000-000000000001',
  goodsReceiptId: RECEIPT_ID,
  state,
  workedSeconds: 2280,
});

type Answer = () => Promise<Response>;

export interface Server {
  /** The receipt, one entry per read, by order of reads; the last one repeats. */
  receipts: Answer[];
  /** What each unloading POST answers, in order; the last one repeats. */
  posts?: Answer[];
  packages?: Answer;
  types?: Answer;
  issueReasons?: Answer;
  /** What finishing each upload answers, in order; the last one repeats. Without one every file is stored. */
  completes?: Answer[];
  /** The received units and pallets, one entry per read; the last one repeats. */
  units?: Answer[];
  /** The working context, one entry per read; the last one repeats. */
  context?: Answer[];
}

/** The file id the files routes give to the upload with this number, counted from 1. */
export const fileIdOf = (upload: number) =>
  `0190a3c4-0000-7000-8000-${String(upload).padStart(12, 'f')}`;

/** The three calls of the files routes: a ticket, the bytes, and complete. */
function filesRoutes(completes: Answer[]) {
  let tickets = 0;
  let completed = 0;
  return (path: string): Promise<Response> => {
    if (path === UPLOADS_PATH) {
      tickets += 1;
      const url = `/files/uploads/${tickets}/content?token=t`;
      return reply({ uploadId: String(tickets), url, method: 'PUT', headers: {} });
    }
    if (!path.endsWith('/complete')) return Promise.resolve(new Response(null, { status: 204 }));
    completed += 1;
    const stored = {
      attachmentId: fileIdOf(Number(path.split('/').at(-2))),
      name: 'photo.jpg',
      size: 3,
      contentType: 'image/jpeg',
    };
    return lastOr(completes, completed - 1)?.() ?? reply(stored);
  };
}

/** A receipt answer for the server: the receipt as it reads with this unloading. */
export const receiptReply =
  (unloading: Unloading, unitsReceived?: number, cartons?: number): Answer =>
  () =>
    reply(receiptOf(unloading, unitsReceived, cartons));

/** The API the screen uses: the receipt, its declared packages, the package types and the unloading POST. */
export function serverAnswers({
  receipts,
  posts = [],
  packages = () => reply(packagesOf()),
  types = () => reply(packageTypes),
  issueReasons: reasonsAnswer = () => reply(issueReasons),
  completes = [],
  units = [unitsReply([], [])],
  context = [() => reply(workingContext)],
}: Server): Call[] {
  resetCommandIds();
  const calls: Call[] = [];
  const answerFiles = filesRoutes(completes);
  let receiptReads = 0;
  let unitReads = 0;
  let contextReads = 0;
  globalThis.fetch = (input, init) => {
    const url = new URL(String(input), 'http://localhost');
    const method = init?.method ?? 'GET';
    const body = typeof init?.body === 'string' ? init.body : undefined;
    calls.push({ url: String(input), method, body });
    if (url.pathname.startsWith(UPLOADS_PATH)) return answerFiles(url.pathname);
    if (method === 'POST') {
      const posted =
        calls.filter((call) => call.method === 'POST' && !call.url.includes(UPLOADS_PATH)).length -
        1;
      return lastOr(posts, posted)?.() ?? reply({});
    }
    if (url.pathname === PACKAGES_PATH) return packages();
    if (url.pathname === TYPES_PATH) return types();
    if (url.pathname === ISSUE_REASONS_PATH) return reasonsAnswer();
    if (url.pathname === CONTEXT_PATH) {
      contextReads += 1;
      return lastOr(context, contextReads - 1)?.() ?? reply({});
    }
    if (url.pathname === UNITS_PATH) {
      unitReads += 1;
      return lastOr(units, unitReads - 1)?.() ?? reply({});
    }
    if (url.pathname !== RECEIPT_PATH) return reply({});
    receiptReads += 1;
    return lastOr(receipts, receiptReads - 1)?.() ?? reply({});
  };
  return calls;
}

/** The reads of the goods receipt itself (not its packages). */
export const receiptReadsOf = (calls: Call[]) =>
  calls.filter(
    (call) =>
      call.method === 'GET' && new URL(call.url, 'http://localhost').pathname === RECEIPT_PATH,
  );

const tree = (connection: Reachability, locale?: string, goodsReceiptId = RECEIPT_ID) =>
  inFieldApp(
    <ReceiveScreen {...screenPropsFor({ name: 'receiving', goodsReceiptId }, connection)} />,
    locale,
  );

/** The screen is one instance: it can show another receipt and come back, as the route stack does. */
export async function renderReceive(connection: Reachability = 'online', locale?: string) {
  const view = await render(tree(connection, locale));
  return {
    setConnection: (next: Reachability) => view.rerender(tree(next, locale)),
    /** The screen goes, as with Back. The app and its sign-in stay. */
    back: () => view.rerender(inFieldApp(<></>, locale)),
    showReceipt: (goodsReceiptId: string) => view.rerender(tree('online', locale, goodsReceiptId)),
  };
}

type Words = Parameters<typeof translate>[0];

const buttonNamed = (key: Words, locale?: string) =>
  screen.getByRole('button', { name: translate(key, undefined, locale) });

/** What a button says about itself to a screen reader: `{ disabled: true }` when it is turned off. */
export const stateOf = (key: Words) => buttonNamed(key).props.accessibilityState;

export async function press(key: Words, locale?: string) {
  await fireEvent.press(buttonNamed(key, locale));
}

export const subtitleOf = (clock: string) =>
  translate('floor.receive.subtitle', { vehicle: 'TRK-4471', clock });
