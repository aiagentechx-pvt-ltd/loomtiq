import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import {
  qualityHoldReasonCode,
  type HandlingUnitView,
  type LedgerPage,
  type ScanResult,
  type StockLine,
  type UnitLastResult,
  type StockPage,
} from '@loomtiq/contracts';
import { translate } from '@loomtiq/i18n';
import type { SignInSession } from '@loomtiq/mobile-kit';
import { MobileUiProvider } from '@loomtiq/mobile-ui';
import { PASS_CODE, passSheet, unloadingRow } from '../testing/scanned-delivery';
import { FieldApiProvider } from '../api/field-api-context';
import type { AppRoute, ScreenProps } from '../navigation/routes';
import { LookupScreen } from './lookup-screen';
import * as placeCard from './place-card';
import * as unitCard from './unit-card';

// The device index loads every Expo native module; the camera is not what these tests are about.
jest.mock('@loomtiq/mobile-kit/device', () => ({ BarcodeCamera: () => null }));

const session: SignInSession = {
  signIn: jest.fn().mockResolvedValue(undefined),
  accessToken: jest.fn().mockResolvedValue('token'),
  signOut: jest.fn().mockResolvedValue({ signedOut: true, revokeFailed: false }),
};

const ROLL_ID = '0190a3c4-0000-7000-8000-000000000001';
const BOX_ID = '0190a3c4-0000-7000-8000-000000000002';
const STOCK_KEY_ID = '0190a3c4-0000-7000-8000-000000000003';
const SECOND_KEY_ID = '0190a3c4-0000-7000-8000-000000000004';
const LOT_ID = '0190a3c4-0000-7000-8000-000000000005';
const ITEM_ID = '0190a3c4-0000-7000-8000-000000000006';
const VARIANT_ID = '0190a3c4-0000-7000-8000-000000000007';
const PALLET_ID = '0190a3c4-0000-7000-8000-000000000009';
const CRATE_ID = '0190a3c4-0000-7000-8000-00000000000a';
const BIN_ID = '0190a3c4-0000-7000-8000-000000000008';
const MOVEMENT_IDS = [
  '0190a3c4-0000-7000-8000-000000000011',
  '0190a3c4-0000-7000-8000-000000000012',
  '0190a3c4-0000-7000-8000-000000000013',
];
const INSTANT = '2026-11-20T08:00:00.000Z';

const stockLine = (stockKeyId: string, overrides: Partial<StockLine> = {}): StockLine => ({
  stockKeyId,
  item: { id: ITEM_ID, code: 'TW-2/1-140', name: 'Twill' },
  variant: { id: VARIANT_ID, code: 'NVY', label: 'Navy' },
  location: { id: BIN_ID, code: 'F-B07-03', type: 'bin', path: 'Fabric store/F-B07-03' },
  status: 'available',
  statusReason: null,
  stateKey: 'available',
  segment: null,
  onHand: { value: '1', unit: 'ROLL' },
  reserved: null,
  availableToPromise: null,
  lot: {
    id: LOT_ID,
    code: 'L-2291',
    attributes: [{ code: 'shade', value: 'B', source: 'supplier' }],
  },
  handlingUnit: null,
  lastMovementAt: INSTANT,
  ...overrides,
});

const roll: HandlingUnitView = {
  id: ROLL_ID,
  code: 'R-0054',
  typeKey: 'roll',
  parent: null,
  location: { id: BIN_ID, code: 'F-B07-03', path: 'Fabric store/F-B07-03' },
  attributes: [{ code: 'length', value: '90.8', unit: 'm', source: 'measured' }],
  children: [],
  contents: [stockLine(STOCK_KEY_ID)],
  nestedContents: [],
};

const box: HandlingUnitView = {
  ...roll,
  id: BOX_ID,
  code: 'B-0007',
  attributes: [],
  contents: [stockLine(STOCK_KEY_ID), stockLine(SECOND_KEY_ID)],
};

const pallet: HandlingUnitView = {
  ...roll,
  id: PALLET_ID,
  code: 'P-0003',
  typeKey: 'pallet',
  attributes: [{ code: 'height', value: '1.2', unit: 'm', source: 'measured' }],
  children: [
    { id: ROLL_ID, code: 'R-0054', typeKey: 'roll' },
    { id: BOX_ID, code: 'B-0007', typeKey: 'box' },
    { id: CRATE_ID, code: 'C-0009', typeKey: 'crate' },
  ],
  contents: [],
};

const crate: HandlingUnitView = {
  ...roll,
  id: CRATE_ID,
  code: 'C-0009',
  typeKey: 'crate',
  contents: [stockLine(SECOND_KEY_ID)],
};

const place = (code: string) => ({ locationId: BIN_ID, code, status: 'available' }) as const;

/** Newest first, as the ledger answers. */
const ledger: LedgerPage = {
  nextPageToken: null,
  rows: [
    ['released', '2026-11-20'],
    ['put_away', '2026-11-17'],
    ['received', '2026-11-05'],
  ].map(([movementType, businessDate], index) => ({
    movementId: MOVEMENT_IDS[index] ?? ROLL_ID,
    lineId: ROLL_ID,
    movementType: movementType ?? '',
    postedAt: INSTANT,
    businessDate: businessDate ?? '',
    from: place('RCV'),
    to: place('F-B07-03'),
    quantity: { value: '1', unit: 'ROLL' },
    baseQuantity: { value: '1', unit: 'ROLL' },
    reasonCode: null,
    sourceDocument: null,
    postedBy: { id: ROLL_ID, name: 'Ravi' },
    reversalOf: null,
  })),
};

/** What a bin holds: a navy twill roll in a lot, and a lot-less denim roll in a different quantity. */
const binStock = [
  stockLine(STOCK_KEY_ID, { onHand: { value: '90.800000', unit: 'MTR' } }),
  stockLine(SECOND_KEY_ID, {
    item: { id: ITEM_ID, code: 'DN-9', name: 'Denim' },
    variant: null,
    lot: null,
    onHand: { value: '2.500000', unit: 'ROLL' },
  }),
];

const scanFinding = (view: HandlingUnitView): ScanResult => ({
  scanned: view.code,
  gs1Elements: null,
  references: [
    { kind: 'handling_unit', handlingUnitId: view.id, code: view.code, typeKey: view.typeKey },
  ],
});

const stockPage = (
  rows: readonly StockLine[] = binStock,
  nextPageToken: string | null = null,
): StockPage => ({
  rows: [...rows],
  nextPageToken,
});

function reply(status: number, body: unknown): Response {
  return { ok: status < 400, status, json: () => Promise.resolve({ ['data']: body }) } as Response;
}

interface Server {
  units?: readonly HandlingUnitView[];
  ledgerStatus?: number;
  scans?: Record<string, ScanResult>;
  /** Replaces the answer to a unit read, to fail it or hold it back. */
  unitAnswer?: (unit: HandlingUnitView) => Promise<Response>;
  /** Replaces the answer to a ledger read, to fail it or hold it back. */
  ledgerAnswer?: () => Promise<Response>;
  /** Replaces the answer to a stock read, by the query it carries. */
  stockAnswer?: (query: URLSearchParams) => Promise<Response>;
  /** Replaces the answer to the read of the last inspection results. */
  resultAnswer?: () => Promise<Response>;
  /** Replaces the answer to a scan, to hold it back. */
  scanAnswer?: () => Promise<Response>;
}

/** The API the screen reads: handling units by id, the ledger, stock, and scans by code. */
function serverAnswers({
  units = [],
  ledgerStatus = 200,
  scans = {},
  unitAnswer,
  ledgerAnswer,
  stockAnswer,
  resultAnswer,
  scanAnswer,
}: Server = {}) {
  return jest.spyOn(globalThis, 'fetch').mockImplementation((url) => {
    const address = String(url);
    if (address.includes('/inventory/ledger')) {
      return ledgerAnswer?.() ?? Promise.resolve(reply(ledgerStatus, ledger));
    }
    if (address.includes('/quality/unit-last-results')) {
      return resultAnswer?.() ?? Promise.resolve(reply(200, { units: [] }));
    }
    if (address.includes('/inventory/stock')) {
      const query = new URLSearchParams(address.split('?')[1]);
      return stockAnswer?.(query) ?? Promise.resolve(reply(200, stockPage()));
    }
    if (address.includes('/inventory/scan')) {
      if (scanAnswer !== undefined) return scanAnswer();
      const code = decodeURIComponent(address.split('scanned=')[1] ?? '');
      return Promise.resolve(
        reply(200, scans[code] ?? { scanned: code, gs1Elements: null, references: [] }),
      );
    }
    const unit = units.find((candidate) => address.endsWith(`/handling-units/${candidate.id}`));
    if (unit === undefined) return Promise.resolve(reply(404, {}));
    return unitAnswer?.(unit) ?? Promise.resolve(reply(200, unit));
  });
}

/** An answer the test releases itself, so two reads can overlap. */
function heldAnswer() {
  let release: (response: Response) => void = () => undefined;
  const response = new Promise<Response>((resolve) => {
    release = resolve;
  });
  return { response, release };
}

const lookupOf = (unit: HandlingUnitView): AppRoute => ({
  name: 'lookup',
  handlingUnitId: unit.id,
  code: unit.code,
});

/** A read that never reaches the server. */
const networkDown = () => Promise.reject(new TypeError('Network request failed'));

const callsTo = (fetchSpy: jest.SpyInstance, part: string) =>
  fetchSpy.mock.calls.filter(([url]) => String(url).includes(part));

async function renderLookup(route: AppRoute) {
  const props: ScreenProps = {
    route,
    push: jest.fn(),
    back: jest.fn(),
    person: { employeeCode: 'E0042' },
    device: { deviceUnitCode: 'P03', deviceGateName: 'Main gate' },
    connection: 'online',
    onSignOut: jest.fn(),
  };
  await render(
    <MobileUiProvider>
      <FieldApiProvider
        session={session}
        settings={{ apiBaseUrl: 'http://localhost:3000' }}
        report={{ callSucceeded: jest.fn(), callFailed: jest.fn() }}
      >
        <LookupScreen {...props} />
      </FieldApiProvider>
    </MobileUiProvider>,
  );
  return props;
}

async function scanCode(code: string) {
  await fireEvent.changeText(screen.getByLabelText(translate('floor.dock.label')), code);
  await fireEvent.press(screen.getByLabelText(translate('floor.dock.submit')));
}

afterEach(() => jest.restoreAllMocks());

it('APP-FA05 TC1 a roll with a lot and a length shows its code, item, lot, attribute and place', async () => {
  serverAnswers({ units: [roll] });
  await renderLookup(lookupOf(roll));
  expect(await screen.findByText('R-0054')).toBeTruthy();
  expect(screen.getByText(translate('floor.lookup.status.available'))).toBeTruthy();
  expect(screen.getByText('TW-2/1-140 Twill · Navy')).toBeTruthy();
  expect(screen.getByText('L-2291')).toBeTruthy();
  expect(screen.getByText('shade')).toBeTruthy();
  expect(screen.getByText('length')).toBeTruthy();
  expect(screen.getByText('90.8 m')).toBeTruthy();
  expect(screen.getByText('F-B07-03')).toBeTruthy();
});

const lastResultOf = (overrides: Partial<UnitLastResult> = {}) => {
  const result: UnitLastResult = {
    handlingUnitCode: 'R-0054',
    measures: [
      { code: 'points', label: '4-point', decimals: 1, value: '18.700000' },
      { code: 'width', label: 'Width', decimals: 0, value: '148.000000' },
    ],
    grade: 'B',
    verdict: 'pass',
    finishedAt: '2026-11-19T08:00:00.000Z',
    ...overrides,
  };
  return () => Promise.resolve(reply(200, { units: [result] }));
};

it('#1844 TC1 a unit shows the figures and the grade of its last inspection in the words of the standard', async () => {
  const fetchSpy = serverAnswers({ units: [roll], resultAnswer: lastResultOf() });
  await renderLookup(lookupOf(roll));
  expect(await screen.findByText('18.7 · B')).toBeTruthy();
  expect(screen.getByText('4-point')).toBeTruthy();
  expect(screen.getByText('Width')).toBeTruthy();
  expect(screen.getByText('148')).toBeTruthy();
  const [url] = callsTo(fetchSpy, '/unit-last-results')[0] ?? [];
  expect(String(url)).toContain('/v1/quality/unit-last-results?handlingUnitCodes=R-0054');
});

it('#1844 TC1 a result with no figure and no grade shows its verdict', async () => {
  const resultAnswer = lastResultOf({ measures: [], grade: null, verdict: 'within_tolerance' });
  serverAnswers({ units: [roll], resultAnswer });
  await renderLookup(lookupOf(roll));
  expect(await screen.findByText('Within tolerance')).toBeTruthy();
});

it('#1844 TC2 a unit without a result says that it was not inspected', async () => {
  serverAnswers({ units: [roll] });
  await renderLookup(lookupOf(roll));
  expect(await screen.findByText('Not inspected')).toBeTruthy();
});

it.each([
  [403, 'floor.lookup.result.forbidden'],
  [500, 'floor.lookup.result.failed'],
] as const)(
  '#1844 TC3 results that answer %i are said to be missing, and the rest shows',
  async (status, key) => {
    serverAnswers({
      units: [roll],
      resultAnswer: () => Promise.resolve(reply(status, {})),
    });
    await renderLookup(lookupOf(roll));
    expect(await screen.findByText(translate(key))).toBeTruthy();
    expect(screen.getByText('F-B07-03')).toBeTruthy();
    expect(screen.queryByText('Not inspected')).toBeNull();
  },
);

it('APP-FA05 TC1 a unit that is blocked shows the blocked status', async () => {
  const blocked = {
    ...roll,
    contents: [{ ...stockLine(STOCK_KEY_ID), status: 'blocked' as const }],
  };
  serverAnswers({ units: [blocked] });
  await renderLookup(lookupOf(roll));
  expect(await screen.findByText(translate('floor.lookup.status.blocked'))).toBeTruthy();
});

it('APP-FA05 TC2 a unit with one stock key shows its last three movements, newest first, in branch dates', async () => {
  const fetchSpy = serverAnswers({ units: [roll] });
  await renderLookup(lookupOf(roll));
  expect(await screen.findByText('released · F-B07-03')).toBeTruthy();
  const texts = ['20 Nov 2026', '17 Nov 2026', '5 Nov 2026'];
  texts.forEach((text) => expect(screen.getByText(text)).toBeTruthy());
  const shown = screen.getAllByText(/^\d+ [A-Z][a-z]{2} \d{4}$/).map((node) => node.props.children);
  expect(shown).toEqual(texts);
  const [ledgerUrl] = callsTo(fetchSpy, '/inventory/ledger')[0] ?? [];
  expect(String(ledgerUrl)).toContain(`stockKeyId=${STOCK_KEY_ID}&pageSize=3`);
});

it('APP-FA05 TC2 a unit with several stock keys turns its history off with a reason and asks for none', async () => {
  const fetchSpy = serverAnswers({ units: [box] });
  await renderLookup(lookupOf(box));
  expect(await screen.findByText(translate('floor.lookup.off.historyKeys'))).toBeTruthy();
  expect(callsTo(fetchSpy, '/inventory/ledger')).toHaveLength(0);
});

it('APP-FA05 TC2 a refused history read shows the no-permission reason', async () => {
  serverAnswers({ units: [roll], ledgerStatus: 403 });
  await renderLookup(lookupOf(roll));
  expect(await screen.findByText(translate('floor.lookup.off.historyForbidden'))).toBeTruthy();
});

it('APP-FA05 TC3 a unit nothing matches says so and the dock stays ready for the next scan', async () => {
  serverAnswers({ units: [] });
  await renderLookup(lookupOf(roll));
  expect(await screen.findByText(translate('floor.home.noMatch', { code: 'R-0054' }))).toBeTruthy();
  expect(screen.queryByText(translate('floor.lookup.moveToBin'))).toBeNull();
  expect(screen.getByLabelText(translate('floor.dock.label'))).toBeTruthy();
});

it('APP-FA05 TC3 a scan nothing matches names the scanned code', async () => {
  serverAnswers({ units: [roll] });
  await renderLookup(lookupOf(roll));
  await screen.findByText('R-0054');
  await scanCode('NOPE-1');
  expect(await screen.findByText(translate('floor.home.noMatch', { code: 'NOPE-1' }))).toBeTruthy();
});

it('APP-FA05 TC4 each turned-off action shows its reason and a press does nothing', async () => {
  const fetchSpy = serverAnswers({ units: [roll] });
  const { push, back } = await renderLookup(lookupOf(roll));
  await screen.findByText('R-0054');
  await waitFor(() => expect(callsTo(fetchSpy, '/inventory/ledger')).toHaveLength(1));
  const calls = fetchSpy.mock.calls.length;
  const actions = [
    ['floor.lookup.printLabel', 'floor.lookup.off.printLabel'],
    ['floor.lookup.reportIssue', 'floor.lookup.off.reportIssue'],
  ] as const;
  for (const [label, reason] of actions) {
    const button = screen.getByText(translate(label)).parent;
    expect(button?.props.accessibilityHint).toBe(translate(reason));
    expect(screen.getAllByText(translate(reason), { includeHiddenElements: true }).length).toBe(1);
    await fireEvent.press(screen.getByText(translate(label)));
  }
  expect(fetchSpy.mock.calls).toHaveLength(calls);
  expect(push).not.toHaveBeenCalled();
  expect(back).not.toHaveBeenCalled();
});

it('APP-FA05 scanning another unit in the dock replaces the card', async () => {
  serverAnswers({ units: [roll, box], scans: { 'B-0007': scanFinding(box) } });
  await renderLookup(lookupOf(roll));
  await screen.findByText('R-0054');
  await scanCode('B-0007');
  expect(await screen.findByText('B-0007')).toBeTruthy();
  expect(screen.queryByText('R-0054')).toBeNull();
});

it('APP-FA05 a scan that finds a place opens that place and replaces the unit card', async () => {
  const bin = {
    scanned: 'F-B07-03',
    gs1Elements: null,
    references: [{ kind: 'location', locationId: BIN_ID, path: 'Fabric store/F-B07-03' }],
  } satisfies ScanResult;
  serverAnswers({ units: [roll], scans: { 'F-B07-03': bin } });
  await renderLookup(lookupOf(roll));
  await screen.findByText('R-0054');
  await scanCode('F-B07-03');
  expect(await screen.findByText('Fabric store/F-B07-03')).toBeTruthy();
  expect(screen.queryByText('R-0054')).toBeNull();
  expect(screen.queryByText(translate('floor.off.notBuilt'))).toBeNull();
});

it('APP-FA05 Back leaves the lookup', async () => {
  serverAnswers({ units: [roll] });
  const { back } = await renderLookup(lookupOf(roll));
  await fireEvent.press(screen.getByLabelText(translate('floor.frame.back')));
  expect(back).toHaveBeenCalledTimes(1);
});

it('APP-FA05 TC1 a pallet that holds only other units still shows its place, attributes and how many units it holds', async () => {
  serverAnswers({ units: [pallet] });
  await renderLookup(lookupOf(pallet));
  expect(await screen.findByText('P-0003')).toBeTruthy();
  expect(screen.getByText(translate('floor.lookup.holdsUnits', { count: 3 }))).toBeTruthy();
  expect(screen.getByText('F-B07-03')).toBeTruthy();
  expect(screen.getByText('height')).toBeTruthy();
  expect(screen.getByText('1.2 m')).toBeTruthy();
  expect(screen.queryByText(translate('floor.lookup.empty'))).toBeNull();
});

it('APP-FA05 TC1 a unit with no stock and no units says it holds nothing', async () => {
  const empty = { ...pallet, children: [] };
  serverAnswers({ units: [empty] });
  await renderLookup(lookupOf(empty));
  expect(await screen.findByText(translate('floor.lookup.empty'))).toBeTruthy();
  expect(screen.queryByText(translate('floor.lookup.holdsUnits', { count: 0 }))).toBeNull();
});

it('APP-FA05 TC1 attributes are labelled by their code and their value carries its unit', async () => {
  serverAnswers({ units: [roll] });
  await renderLookup(lookupOf(roll));
  await screen.findByText('R-0054');
  expect(screen.getByText('length')).toBeTruthy();
  expect(screen.getByText('90.8 m')).toBeTruthy();
  expect(screen.getByText('shade')).toBeTruthy();
  expect(screen.getByText('B')).toBeTruthy();
});

it('APP-FA05 TC1 a unit with lines of different items lists each item, lot and quantity', async () => {
  const mixed = {
    ...box,
    contents: [
      stockLine(STOCK_KEY_ID),
      {
        ...stockLine(SECOND_KEY_ID),
        item: { id: ITEM_ID, code: 'DN-9', name: 'Denim' },
        variant: null,
        lot: { id: LOT_ID, code: 'L-3000', attributes: [] },
        onHand: { value: '2.500000', unit: 'ROLL' },
      },
    ],
  };
  serverAnswers({ units: [mixed] });
  await renderLookup(lookupOf(mixed));
  expect(await screen.findByText('TW-2/1-140 Twill · Navy · L-2291 · 1 ROLL')).toBeTruthy();
  expect(screen.getByText('DN-9 Denim · L-3000 · 2.5 ROLL')).toBeTruthy();
});

it('APP-FA05 TC1 a unit whose lines agree on item and lot shows them once', async () => {
  serverAnswers({ units: [box] });
  await renderLookup(lookupOf(box));
  await screen.findByText('B-0007');
  expect(screen.getAllByText('TW-2/1-140 Twill · Navy')).toHaveLength(1);
  expect(screen.getAllByText('L-2291')).toHaveLength(1);
});

it('APP-FA05 TC1 lines with different statuses show the most restrictive one', async () => {
  const lines = [
    {
      ...stockLine(STOCK_KEY_ID),
      status: 'quality_hold' as const,
      statusReason: qualityHoldReasonCode,
    },
    { ...stockLine(SECOND_KEY_ID), status: 'damaged' as const },
    { ...stockLine(SECOND_KEY_ID), status: 'available' as const },
  ];
  const mixed = { ...box, contents: lines };
  serverAnswers({ units: [mixed] });
  await renderLookup(lookupOf(mixed));
  expect(await screen.findByText(translate('floor.lookup.status.damaged'))).toBeTruthy();
  expect(screen.queryByText(translate('floor.lookup.status.quality_hold'))).toBeNull();
});

it('APP-FA05 TC2 a movement from a document shows the document, otherwise the place it went to', async () => {
  const received = {
    ...ledger,
    rows: ledger.rows.map((row) =>
      row.movementType === 'put_away'
        ? { ...row, sourceDocument: { type: 'grn', id: null, code: 'GRN-0907' } }
        : row,
    ),
  };
  serverAnswers({ units: [roll], ledgerAnswer: () => Promise.resolve(reply(200, received)) });
  await renderLookup(lookupOf(roll));
  expect(await screen.findByText('put_away · GRN-0907')).toBeTruthy();
  expect(screen.getByText('released · F-B07-03')).toBeTruthy();
});

it('APP-FA05 TC3 a unit read the person may not make says they may not look up stock', async () => {
  serverAnswers({ units: [roll], unitAnswer: () => Promise.resolve(reply(403, {})) });
  await renderLookup(lookupOf(roll));
  expect(await screen.findByText(translate('floor.home.scanForbidden'))).toBeTruthy();
});

it('APP-FA05 TC3 a unit read that cannot reach the server says it needs the network', async () => {
  serverAnswers({ units: [roll], unitAnswer: networkDown });
  await renderLookup(lookupOf(roll));
  expect(await screen.findByText(translate('floor.off.needsNetwork'))).toBeTruthy();
});

it('APP-FA05 TC3 a unit reply that does not match the contract says it could not be checked', async () => {
  serverAnswers({ units: [roll], unitAnswer: () => Promise.resolve(reply(200, { id: 'x' })) });
  await renderLookup(lookupOf(roll));
  expect(await screen.findByText(translate('floor.home.scanFailed'))).toBeTruthy();
});

it('APP-FA05 TC2 a history read that cannot reach the server turns the history off with its reason', async () => {
  serverAnswers({ units: [roll], ledgerAnswer: networkDown });
  await renderLookup(lookupOf(roll));
  expect(await screen.findByText(translate('floor.lookup.historyFailed'))).toBeTruthy();
  expect(screen.getByText('R-0054')).toBeTruthy();
});

it('APP-FA05 TC2 a history reply that does not match the contract turns the history off with its reason', async () => {
  serverAnswers({ units: [roll], ledgerAnswer: () => Promise.resolve(reply(200, { rows: 1 })) });
  await renderLookup(lookupOf(roll));
  expect(await screen.findByText(translate('floor.lookup.historyFailed'))).toBeTruthy();
});

it('APP-FA05 TC2 a stock key with no movements says so', async () => {
  const none = { nextPageToken: null, rows: [] };
  serverAnswers({ units: [roll], ledgerAnswer: () => Promise.resolve(reply(200, none)) });
  await renderLookup(lookupOf(roll));
  expect(await screen.findByText(translate('floor.lookup.historyEmpty'))).toBeTruthy();
});

it('APP-FA05 a unit answer that arrives after a newer scan does not replace the newer card', async () => {
  const held = heldAnswer();
  serverAnswers({
    units: [roll, box],
    scans: { 'B-0007': scanFinding(box) },
    unitAnswer: (unit) => (unit.id === ROLL_ID ? held.response : Promise.resolve(reply(200, unit))),
  });
  await renderLookup(lookupOf(roll));
  await scanCode('B-0007');
  expect(await screen.findByText('B-0007')).toBeTruthy();
  await act(async () => {
    held.release(reply(200, roll));
  });
  expect(screen.getByText('B-0007')).toBeTruthy();
  expect(screen.queryByText('R-0054')).toBeNull();
});

it('APP-FA05 a late not-found for one unit never names the code of the next scan', async () => {
  const held = heldAnswer();
  serverAnswers({
    units: [roll, box],
    scans: { 'B-0007': scanFinding(box) },
    unitAnswer: (unit) => (unit.id === ROLL_ID ? held.response : Promise.resolve(reply(200, unit))),
  });
  await renderLookup(lookupOf(roll));
  await scanCode('B-0007');
  await screen.findByText('B-0007');
  await act(async () => {
    held.release(reply(404, {}));
  });
  expect(screen.getByText('B-0007')).toBeTruthy();
  expect(screen.queryByText(translate('floor.home.noMatch', { code: 'B-0007' }))).toBeNull();
  expect(screen.queryByText(translate('floor.home.noMatch', { code: 'R-0054' }))).toBeNull();
});

it('APP-FA05 a history answer that arrives after a newer scan does not replace the newer history', async () => {
  const held = heldAnswer();
  const issued = {
    ...ledger,
    rows: ledger.rows.slice(0, 1).map((row) => ({ ...row, movementType: 'issued' })),
  };
  let ledgerReads = 0;
  serverAnswers({
    units: [roll, crate],
    scans: { 'C-0009': scanFinding(crate) },
    ledgerAnswer: () => {
      ledgerReads += 1;
      return ledgerReads === 1 ? held.response : Promise.resolve(reply(200, issued));
    },
  });
  await renderLookup(lookupOf(roll));
  await screen.findByText('R-0054');
  await scanCode('C-0009');
  expect(await screen.findByText('issued · F-B07-03')).toBeTruthy();
  await act(async () => {
    held.release(reply(200, ledger));
  });
  expect(screen.getByText('issued · F-B07-03')).toBeTruthy();
  expect(screen.queryByText('released · F-B07-03')).toBeNull();
});

it('APP-FA05 a lookup opened without a unit shows the scan hint and reads nothing', async () => {
  const fetchSpy = serverAnswers();
  await renderLookup({ name: 'lookup' });
  expect(screen.getAllByText(translate('floor.lookup.hint')).length).toBeGreaterThan(0);
  expect(screen.queryByText(translate('floor.lookup.loading'))).toBeNull();
  expect(callsTo(fetchSpy, '/handling-units/')).toHaveLength(0);
});

const BIN_PATH = 'Fabric store/F-B07-03';
const OTHER_BIN_ID = '0190a3c4-0000-7000-8000-00000000000b';
const OTHER_BIN_PATH = 'Fabric store/F-B08-01';
const GTIN = '09506000134352';
const ITEM = { id: ITEM_ID, code: 'TW-2/1-140', name: 'Twill' };
const placeRoute: AppRoute = { name: 'lookup', locationId: BIN_ID, code: BIN_PATH };
const variantRoute: AppRoute = { name: 'lookup', variantId: VARIANT_ID, code: GTIN, item: ITEM };
const lotRoute: AppRoute = { name: 'lookup', lotId: LOT_ID, code: 'L-2291', item: ITEM };
const placeFinding = { kind: 'location', locationId: BIN_ID, path: BIN_PATH } as const;
const lotFinding = {
  kind: 'lot',
  lotId: LOT_ID,
  item: ITEM,
  code: 'L-2291',
  originLotCode: null,
} as const;
const scanOf = (...references: ScanResult['references']): ScanResult => ({
  scanned: 'X',
  gs1Elements: null,
  references,
});
const stockCalls = (fetchSpy: jest.SpyInstance) => callsTo(fetchSpy, '/inventory/stock');

it('#988 TC1 a place shows its path and each stock line with its quantity in the unit symbol', async () => {
  const fetchSpy = serverAnswers();
  await renderLookup(placeRoute);
  expect(await screen.findByText('TW-2/1-140 Twill · Navy · L-2291 · 90.8 m')).toBeTruthy();
  expect(screen.getByText(BIN_PATH)).toBeTruthy();
  expect(screen.getByText('DN-9 Denim · 2.5 ROLL')).toBeTruthy();
  const [url] = stockCalls(fetchSpy)[0] ?? [];
  expect(String(url)).toContain(`/v1/inventory/stock?locationId=${BIN_ID}&pageSize=50`);
});

it('APP-FA06 TC1 every stock line shows its status, an available one too, with the unit card words', async () => {
  const lines = [stockLine(STOCK_KEY_ID), stockLine(SECOND_KEY_ID, { status: 'blocked' })];
  serverAnswers({ stockAnswer: () => Promise.resolve(reply(200, stockPage(lines))) });
  await renderLookup(placeRoute);
  expect(await screen.findByText(translate('floor.lookup.status.available'))).toBeTruthy();
  expect(screen.getByText(translate('floor.lookup.status.blocked'))).toBeTruthy();
});

it('APP-FA06 TC1 two units of the same lot in one bin differ by their unit code', async () => {
  const unitOf = (code: string) => ({ id: ROLL_ID, code, typeKey: 'roll', attributes: [] });
  const lines = [
    stockLine(STOCK_KEY_ID, { handlingUnit: unitOf('R-0054') }),
    stockLine(SECOND_KEY_ID, { handlingUnit: unitOf('R-0055') }),
  ];
  serverAnswers({ stockAnswer: () => Promise.resolve(reply(200, stockPage(lines))) });
  await renderLookup(placeRoute);
  expect(
    await screen.findByText('TW-2/1-140 Twill · Navy · L-2291 · R-0054 · 1 ROLL'),
  ).toBeTruthy();
  expect(screen.getByText('TW-2/1-140 Twill · Navy · L-2291 · R-0055 · 1 ROLL')).toBeTruthy();
});

it('APP-FA06 TC1 a place with more stock than the first page says so above the lines', async () => {
  const paged = stockPage(binStock, 'next');
  serverAnswers({ stockAnswer: () => Promise.resolve(reply(200, paged)) });
  await renderLookup(placeRoute);
  const notice = translate('floor.lookup.stockMore', { count: 2 });
  expect(await screen.findByText(notice)).toBeTruthy();
  const tree = JSON.stringify(screen.toJSON());
  expect(tree.indexOf(notice)).toBeLessThan(tree.indexOf('DN-9 Denim'));
});

it('APP-FA06 TC1 a place whose stock fits one page does not say more is hidden', async () => {
  serverAnswers();
  await renderLookup(placeRoute);
  await screen.findByText('DN-9 Denim · 2.5 ROLL');
  expect(screen.queryByText(translate('floor.lookup.stockMore', { count: 2 }))).toBeNull();
});

it('APP-FA06 TC1 a place with no stock directly in it says so, not that its inner places are empty', async () => {
  serverAnswers({ stockAnswer: () => Promise.resolve(reply(200, stockPage([]))) });
  await renderLookup(placeRoute);
  expect(await screen.findByText('No stock directly in this place')).toBeTruthy();
  expect(screen.getByText(BIN_PATH)).toBeTruthy();
});

it('APP-FA06 TC1 a stock read the person may not make says they may not look up stock', async () => {
  serverAnswers({ stockAnswer: () => Promise.resolve(reply(403, {})) });
  await renderLookup(placeRoute);
  expect(await screen.findByText(translate('floor.home.scanForbidden'))).toBeTruthy();
});

it('APP-FA06 TC1 a stock read that cannot reach the server says it needs the network', async () => {
  serverAnswers({ stockAnswer: networkDown });
  await renderLookup(placeRoute);
  expect(await screen.findByText(translate('floor.off.needsNetwork'))).toBeTruthy();
});

it('APP-FA06 TC1 a stock reply that breaks the contract says the stock could not be loaded', async () => {
  serverAnswers({ stockAnswer: () => Promise.resolve(reply(200, { rows: 1 })) });
  await renderLookup(placeRoute);
  expect(await screen.findByText('Stock could not be loaded')).toBeTruthy();
  expect(screen.queryByText(translate('floor.home.scanFailed'))).toBeNull();
});

it('APP-FA06 TC2 a variant shows its item and label and its stock lines with lot, place, quantity and unit', async () => {
  const fetchSpy = serverAnswers();
  await renderLookup(variantRoute);
  expect(await screen.findByText('L-2291 · F-B07-03 · 90.8 m')).toBeTruthy();
  expect(screen.getByText(GTIN)).toBeTruthy();
  expect(screen.getByText('TW-2/1-140 Twill · Navy')).toBeTruthy();
  const [url] = stockCalls(fetchSpy)[0] ?? [];
  expect(String(url)).toContain(`/v1/inventory/stock?variantId=${VARIANT_ID}&pageSize=50`);
});

it('APP-FA06 TC2 a variant with no stock says no stock of this item', async () => {
  serverAnswers({ stockAnswer: () => Promise.resolve(reply(200, stockPage([]))) });
  await renderLookup(variantRoute);
  expect(await screen.findByText('No stock of this item')).toBeTruthy();
  expect(screen.queryByText('No stock directly in this place')).toBeNull();
});

it('APP-FA06 TC2 a variant whose stock read is refused still shows its code and item', async () => {
  serverAnswers({ stockAnswer: () => Promise.resolve(reply(403, {})) });
  await renderLookup(variantRoute);
  expect(await screen.findByText(translate('floor.home.scanForbidden'))).toBeTruthy();
  expect(screen.getByText(GTIN)).toBeTruthy();
  expect(screen.getByText('TW-2/1-140 Twill')).toBeTruthy();
});

it('#1843 TC1 a lot shows its stock in each place with its state, and a total per unit of measure', async () => {
  const inBin = (code: string) => ({ ...stockLine(STOCK_KEY_ID).location, code });
  const lines = [
    stockLine(STOCK_KEY_ID, { onHand: { value: '90.8', unit: 'MTR' } }),
    stockLine(SECOND_KEY_ID, {
      location: inBin('F-B08-01'),
      status: 'blocked',
      onHand: { value: '0.35', unit: 'MTR' },
    }),
    stockLine('0190a3c4-0000-7000-8000-000000000033', { onHand: { value: '2', unit: 'ROLL' } }),
  ];
  const fetchSpy = serverAnswers({
    stockAnswer: () => Promise.resolve(reply(200, stockPage(lines))),
  });
  await renderLookup(lotRoute);
  expect(await screen.findByText('F-B07-03 · Navy · 90.8 m')).toBeTruthy();
  expect(screen.getByText('F-B08-01 · Navy · 0.35 m')).toBeTruthy();
  expect(screen.getByText(translate('floor.lookup.status.blocked'))).toBeTruthy();
  expect(screen.getByText('91.15 m')).toBeTruthy();
  expect(screen.getByText('2 ROLL')).toBeTruthy();
  expect(screen.getByText('TW-2/1-140 Twill')).toBeTruthy();
  const [url] = stockCalls(fetchSpy)[0] ?? [];
  expect(String(url)).toContain(`/v1/inventory/stock?lotId=${LOT_ID}&pageSize=50`);
});

it('#1843 TC1 a lot with more stock than the first page shows no total', async () => {
  const paged = stockPage([stockLine(STOCK_KEY_ID)], 'next');
  serverAnswers({ stockAnswer: () => Promise.resolve(reply(200, paged)) });
  await renderLookup(lotRoute);
  expect(await screen.findByText(translate('floor.lookup.stockMore', { count: 1 }))).toBeTruthy();
  expect(screen.queryByText(translate('floor.lookup.stockTotal'))).toBeNull();
});

it('#1843 TC2 a lot without stock says so', async () => {
  serverAnswers({ stockAnswer: () => Promise.resolve(reply(200, stockPage([]))) });
  await renderLookup(lotRoute);
  expect(await screen.findByText('No stock of this lot')).toBeTruthy();
});

it('#1843 TC3 a stock read of a lot that fails can be tried again', async () => {
  let isDown = true;
  serverAnswers({
    stockAnswer: () => (isDown ? networkDown() : Promise.resolve(reply(200, stockPage()))),
  });
  await renderLookup(lotRoute);
  const retry = await screen.findByText(translate('floor.receive.tryAgain'));
  isDown = false;
  await fireEvent.press(retry);
  expect(await screen.findByText(translate('floor.lookup.stock'))).toBeTruthy();
  expect(screen.queryByText(translate('floor.receive.tryAgain'))).toBeNull();
});

it('APP-FA06 TC4 several references are listed to pick from and a tap opens the one tapped', async () => {
  serverAnswers({ scans: { X: scanOf(placeFinding, lotFinding) } });
  await renderLookup({ name: 'lookup' });
  await scanCode('X');
  expect(
    await screen.findByText(translate('floor.home.severalMatches', { code: 'X' })),
  ).toBeTruthy();
  await fireEvent.press(screen.getByText('L-2291'));
  expect(await screen.findByText('F-B07-03 · Navy · 90.8 m')).toBeTruthy();
  expect(screen.queryByText(translate('floor.home.severalMatches', { code: 'X' }))).toBeNull();
});

it('APP-FA06 TC4 a tap on a place in the pick list opens its stock', async () => {
  serverAnswers({ scans: { X: scanOf(placeFinding, lotFinding) } });
  await renderLookup({ name: 'lookup' });
  await scanCode('X');
  await fireEvent.press(await screen.findByText(BIN_PATH));
  expect(await screen.findByText('DN-9 Denim · 2.5 ROLL')).toBeTruthy();
});

const otherBinStock = stockPage([
  stockLine(SECOND_KEY_ID, { onHand: { value: '7', unit: 'BOX' } }),
]);
const otherBinText = 'TW-2/1-140 Twill · Navy · L-2291 · 7 BOX';
const firstBinText = 'TW-2/1-140 Twill · Navy · L-2291 · 90.8 m';
const otherBinFinding = {
  kind: 'location',
  locationId: OTHER_BIN_ID,
  path: OTHER_BIN_PATH,
} as const;

it('APP-FA06 scanning a place in the dock replaces the card of the one before', async () => {
  serverAnswers({
    scans: { B2: scanOf(otherBinFinding) },
    stockAnswer: (query) =>
      Promise.resolve(
        reply(200, query.get('locationId') === OTHER_BIN_ID ? otherBinStock : stockPage()),
      ),
  });
  await renderLookup(placeRoute);
  await screen.findByText(firstBinText);
  await scanCode('B2');
  expect(await screen.findByText(otherBinText)).toBeTruthy();
  expect(screen.queryByText(firstBinText)).toBeNull();
  expect(screen.queryByText(BIN_PATH)).toBeNull();
});

it('APP-FA06 a stock answer that arrives after a newer scan does not replace the newer stock', async () => {
  const held = heldAnswer();
  serverAnswers({
    scans: { B2: scanOf(otherBinFinding) },
    stockAnswer: (query) =>
      query.get('locationId') === BIN_ID
        ? held.response
        : Promise.resolve(reply(200, otherBinStock)),
  });
  await renderLookup(placeRoute);
  await scanCode('B2');
  expect(await screen.findByText(otherBinText)).toBeTruthy();
  await act(async () => {
    held.release(reply(200, stockPage()));
  });
  expect(screen.getByText(otherBinText)).toBeTruthy();
  expect(screen.queryByText(firstBinText)).toBeNull();
});

it('APP-FA06 a unit answer that arrives after a scan of a place does not draw the unit', async () => {
  const held = heldAnswer();
  serverAnswers({
    units: [roll],
    scans: { B2: scanOf(otherBinFinding) },
    unitAnswer: () => held.response,
    stockAnswer: () => Promise.resolve(reply(200, otherBinStock)),
  });
  await renderLookup(lookupOf(roll));
  await scanCode('B2');
  expect(await screen.findByText(otherBinText)).toBeTruthy();
  await act(async () => {
    held.release(reply(200, roll));
  });
  expect(screen.queryByText('R-0054')).toBeNull();
  expect(screen.getByText(otherBinText)).toBeTruthy();
});

it('APP-FA06 a place scanned again reads its stock again', async () => {
  const fetchSpy = serverAnswers({ scans: { B1: scanOf(placeFinding) } });
  await renderLookup(placeRoute);
  await screen.findByText(firstBinText);
  await scanCode('B1');
  await waitFor(() => expect(stockCalls(fetchSpy)).toHaveLength(2));
  expect(await screen.findByText(firstBinText)).toBeTruthy();
});

it('APP-FA06 the card of the unit before is gone in the render that follows a scan of a place', async () => {
  const unitCardRenders = jest.spyOn(unitCard, 'UnitCard');
  const scan = heldAnswer();
  serverAnswers({
    units: [roll],
    scanAnswer: () => scan.response,
    stockAnswer: () => Promise.resolve(reply(200, otherBinStock)),
  });
  await renderLookup(lookupOf(roll));
  await screen.findByText('R-0054');
  await scanCode('B2');
  unitCardRenders.mockClear();
  await act(async () => {
    scan.release(reply(200, scanOf(otherBinFinding)));
  });
  await screen.findByText(otherBinText);
  expect(unitCardRenders).not.toHaveBeenCalled();
});

it('APP-FA06 the frame of the place before is gone in the render that follows a scan of a unit', async () => {
  const held = heldAnswer();
  const scan = heldAnswer();
  const referenceRenders = jest.spyOn(placeCard, 'ReferenceView');
  serverAnswers({
    units: [roll],
    scanAnswer: () => scan.response,
    unitAnswer: () => held.response,
  });
  await renderLookup(placeRoute);
  await screen.findByText(firstBinText);
  await scanCode('R-0054');
  referenceRenders.mockClear();
  await act(async () => {
    scan.release(reply(200, scanFinding(roll)));
  });
  expect(await screen.findByText(translate('floor.lookup.loading'))).toBeTruthy();
  expect(referenceRenders).not.toHaveBeenCalled();
  expect(screen.queryByText(BIN_PATH)).toBeNull();
});

it('APP-FA06 a unit scanned after a unit shows loading, not the first unit, until its own answer', async () => {
  const held = heldAnswer();
  const scan = heldAnswer();
  serverAnswers({
    units: [roll, box],
    scanAnswer: () => scan.response,
    unitAnswer: (unit) => (unit.id === BOX_ID ? held.response : Promise.resolve(reply(200, unit))),
  });
  await renderLookup(lookupOf(roll));
  await screen.findByText('R-0054');
  const unitCardRenders = jest.spyOn(unitCard, 'UnitCard');
  await scanCode('B-0007');
  unitCardRenders.mockClear();
  await act(async () => {
    scan.release(reply(200, scanFinding(box)));
  });
  expect(await screen.findByText(translate('floor.lookup.loading'))).toBeTruthy();
  expect(unitCardRenders).not.toHaveBeenCalled();
  expect(screen.queryByText('R-0054')).toBeNull();
});

it('#1848 TC1 the gate pass of a delivery being unloaded opens receiving from the lookup too', async () => {
  const fetchSpy = serverAnswers({ units: [roll] });
  const answered = fetchSpy.getMockImplementation();
  fetchSpy.mockImplementation((url, init) => {
    const address = String(url);
    if (address.includes('/gate-passes/lookup')) return Promise.resolve(reply(200, passSheet));
    if (address.includes('/inbound-board')) {
      return Promise.resolve(reply(200, { rows: [unloadingRow], nextPageToken: null }));
    }
    return answered?.(url, init) ?? Promise.reject(new Error(`No answer for ${address}`));
  });
  const { push } = await renderLookup(lookupOf(roll));
  await scanCode(PASS_CODE);
  const receiving = { name: 'receiving', goodsReceiptId: unloadingRow.goodsReceiptId };
  await waitFor(() => expect(push).toHaveBeenCalledWith(receiving));
  expect(screen.getByText('F-B07-03')).toBeTruthy();
});
