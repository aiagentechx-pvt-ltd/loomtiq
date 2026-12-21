import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import type { HandlingUnitView, LedgerPage, ScanResult } from '@loomtiq/contracts';
import { translate } from '@loomtiq/i18n';
import type { SignInSession } from '@loomtiq/mobile-kit';
import { MobileUiProvider } from '@loomtiq/mobile-ui';
import { FieldApiProvider } from '../api/field-api-context';
import type { ScreenProps } from '../navigation/routes';
import { LookupScreen } from './lookup-screen';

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
const BIN_ID = '0190a3c4-0000-7000-8000-000000000008';
const MOVEMENT_IDS = [
  '0190a3c4-0000-7000-8000-000000000011',
  '0190a3c4-0000-7000-8000-000000000012',
  '0190a3c4-0000-7000-8000-000000000013',
];
const INSTANT = '2026-11-20T08:00:00.000Z';

const stockLine = (stockKeyId: string): HandlingUnitView['contents'][number] => ({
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
};

const box: HandlingUnitView = {
  ...roll,
  id: BOX_ID,
  code: 'B-0007',
  attributes: [],
  contents: [stockLine(STOCK_KEY_ID), stockLine(SECOND_KEY_ID)],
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

const scanFinding = (view: HandlingUnitView): ScanResult => ({
  scanned: view.code,
  gs1Elements: null,
  references: [
    { kind: 'handling_unit', handlingUnitId: view.id, code: view.code, typeKey: view.typeKey },
  ],
});

function reply(status: number, body: unknown): Response {
  return { ok: status < 400, status, json: () => Promise.resolve({ ['data']: body }) } as Response;
}

interface Server {
  units?: readonly HandlingUnitView[];
  ledgerStatus?: number;
  scans?: Record<string, ScanResult>;
}

/** The API the screen reads: handling units by id, the ledger, and scans by code. */
function serverAnswers({ units = [], ledgerStatus = 200, scans = {} }: Server = {}) {
  return jest.spyOn(globalThis, 'fetch').mockImplementation((url) => {
    const address = String(url);
    if (address.includes('/inventory/ledger')) return Promise.resolve(reply(ledgerStatus, ledger));
    if (address.includes('/inventory/scan')) {
      const code = decodeURIComponent(address.split('scanned=')[1] ?? '');
      return Promise.resolve(
        reply(200, scans[code] ?? { scanned: code, gs1Elements: null, references: [] }),
      );
    }
    const unit = units.find((candidate) => address.endsWith(`/handling-units/${candidate.id}`));
    return Promise.resolve(unit === undefined ? reply(404, {}) : reply(200, unit));
  });
}

const callsTo = (fetchSpy: jest.SpyInstance, part: string) =>
  fetchSpy.mock.calls.filter(([url]) => String(url).includes(part));

async function renderLookup(handlingUnitId: string) {
  const props: ScreenProps = {
    route: { name: 'lookup', handlingUnitId },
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
  await renderLookup(ROLL_ID);
  expect(await screen.findByText('R-0054')).toBeTruthy();
  expect(screen.getByText(translate('floor.lookup.status.available'))).toBeTruthy();
  expect(screen.getByText('TW-2/1-140 Twill · Navy')).toBeTruthy();
  expect(screen.getByText('L-2291')).toBeTruthy();
  expect(screen.getByText('shade B')).toBeTruthy();
  expect(screen.getByText('length 90.8 m')).toBeTruthy();
  expect(screen.getByText('F-B07-03')).toBeTruthy();
  expect(screen.getByText(translate('floor.lookup.off.inspection'))).toBeTruthy();
});

it('APP-FA05 TC1 a unit that is blocked shows the blocked status', async () => {
  const blocked = {
    ...roll,
    contents: [{ ...stockLine(STOCK_KEY_ID), status: 'blocked' as const }],
  };
  serverAnswers({ units: [blocked] });
  await renderLookup(ROLL_ID);
  expect(await screen.findByText(translate('floor.lookup.status.blocked'))).toBeTruthy();
});

it('APP-FA05 TC2 a unit with one stock key shows its last three movements, newest first, in branch dates', async () => {
  const fetchSpy = serverAnswers({ units: [roll] });
  await renderLookup(ROLL_ID);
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
  await renderLookup(BOX_ID);
  expect(await screen.findByText(translate('floor.lookup.off.historyKeys'))).toBeTruthy();
  expect(callsTo(fetchSpy, '/inventory/ledger')).toHaveLength(0);
});

it('APP-FA05 TC2 a refused history read shows the no-permission reason', async () => {
  serverAnswers({ units: [roll], ledgerStatus: 403 });
  await renderLookup(ROLL_ID);
  expect(await screen.findByText(translate('floor.lookup.off.historyForbidden'))).toBeTruthy();
});

it('APP-FA05 TC3 a unit nothing matches says so and the dock stays ready for the next scan', async () => {
  serverAnswers({ units: [] });
  await renderLookup(ROLL_ID);
  expect(await screen.findByText(translate('floor.home.noMatch', { code: ROLL_ID }))).toBeTruthy();
  expect(screen.queryByText(translate('floor.lookup.moveToBin'))).toBeNull();
  expect(screen.getByLabelText(translate('floor.dock.label'))).toBeTruthy();
});

it('APP-FA05 TC3 a scan nothing matches names the scanned code', async () => {
  serverAnswers({ units: [roll] });
  await renderLookup(ROLL_ID);
  await screen.findByText('R-0054');
  await scanCode('NOPE-1');
  expect(await screen.findByText(translate('floor.home.noMatch', { code: 'NOPE-1' }))).toBeTruthy();
});

it('APP-FA05 TC4 each turned-off action shows its reason and a press does nothing', async () => {
  const fetchSpy = serverAnswers({ units: [roll] });
  const { push, back } = await renderLookup(ROLL_ID);
  await screen.findByText('R-0054');
  await waitFor(() => expect(callsTo(fetchSpy, '/inventory/ledger')).toHaveLength(1));
  const calls = fetchSpy.mock.calls.length;
  const actions = [
    ['floor.lookup.moveToBin', 'floor.lookup.off.moveToBin'],
    ['floor.lookup.putOnHold', 'floor.lookup.off.putOnHold'],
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
  await renderLookup(ROLL_ID);
  await screen.findByText('R-0054');
  await scanCode('B-0007');
  expect(await screen.findByText('B-0007')).toBeTruthy();
  expect(screen.queryByText('R-0054')).toBeNull();
});

it('APP-FA05 a scan that finds a place is refused because that lookup is not built yet', async () => {
  const bin = {
    scanned: 'F-B07-03',
    gs1Elements: null,
    references: [{ kind: 'location', locationId: BIN_ID, path: 'Fabric store/F-B07-03' }],
  } satisfies ScanResult;
  serverAnswers({ units: [roll], scans: { 'F-B07-03': bin } });
  await renderLookup(ROLL_ID);
  await screen.findByText('R-0054');
  await scanCode('F-B07-03');
  expect(await screen.findByText(translate('floor.off.notBuilt'))).toBeTruthy();
  expect(screen.getByText('R-0054')).toBeTruthy();
});

it('APP-FA05 Back leaves the lookup', async () => {
  serverAnswers({ units: [roll] });
  const { back } = await renderLookup(ROLL_ID);
  await fireEvent.press(screen.getByLabelText(translate('floor.frame.back')));
  expect(back).toHaveBeenCalledTimes(1);
});
