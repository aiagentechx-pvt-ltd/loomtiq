import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import {
  handlingUnitPaths,
  qualityHoldReasonCode,
  type HandlingUnitView,
  type HoldReason,
  type StockLine,
} from '@loomtiq/contracts';
import { translate, type MessageKey } from '@loomtiq/i18n';
import type { Reachability } from '@loomtiq/mobile-kit';
import { resetCommandIds } from '../testing/device-mock';
import {
  COMMAND_ID_V7,
  answer,
  bodyOf,
  held,
  inFieldApp,
  networkFailure,
  postsTo,
  reply,
  scanCode,
  screenPropsFor,
  type Call,
} from '../testing/field-app-frame';
import { LookupScreen } from './lookup-screen';

jest.mock('@loomtiq/mobile-kit/device', () => jest.requireActual('../testing/device-mock'));

const ROLL_ID = '0190a3c4-0000-7000-8000-000000000001';
const ITEM_ID = '0190a3c4-0000-7000-8000-000000000006';
const BIN = {
  id: '0190a3c4-0000-7000-8000-000000000b01',
  code: 'F-B07-03',
  path: 'Fabric store/F-B07-03',
};
const BUSINESS_DATE = '2026-12-18';
const NEXT_BUSINESS_DATE = '2026-12-19';
const reasonOf = (code: string, label: string): HoldReason => ({
  code,
  label,
  messageKey: `pack.sample.${code}`,
});
const DAMAGE = reasonOf('damage_suspected', 'Damage suspected');
const RECOUNT = reasonOf('recount', 'To be counted again');

const lineWith = (overrides: Partial<StockLine> = {}): StockLine => ({
  stockKeyId: '0190a3c4-0000-7000-8000-000000000003',
  item: { id: ITEM_ID, code: 'TW-140', name: 'Twill' },
  variant: null,
  location: { ...BIN, type: 'bin' },
  status: 'available',
  statusReason: null,
  stateKey: 'available',
  segment: null,
  onHand: { value: '90.8', unit: 'MTR' },
  reserved: null,
  availableToPromise: null,
  lot: null,
  handlingUnit: null,
  lastMovementAt: '2026-11-20T08:00:00.000Z',
  ...overrides,
});
const heldBy = (reasonCode: string): Partial<StockLine> => ({
  status: 'quality_hold',
  statusReason: reasonCode,
});
const unitWith = (overrides: Partial<HandlingUnitView> = {}): HandlingUnitView => ({
  id: ROLL_ID,
  code: 'R-0054',
  typeKey: 'roll',
  parent: null,
  location: BIN,
  attributes: [],
  children: [],
  contents: [lineWith()],
  nestedContents: [],
  ...overrides,
});

interface Server {
  unit?: HandlingUnitView;
  reasons?: readonly HoldReason[];
  /** What each read of the reasons answers, in order. After the last one they are known. */
  reasonReads?: (() => Promise<Response>)[];
  /** What each hold answers, in order. After the last one a hold is saved. */
  holds?: (() => Promise<Response>)[];
  /** The branch date each read of it answers, in order. After the last one it is `BUSINESS_DATE`. */
  dates?: string[];
}

/** One unit, the reasons, the branch date, and holds: a saved hold puts the available stock on hold. */
function serverAnswers(server: Server = {}) {
  resetCommandIds();
  const { reasons = [DAMAGE, RECOUNT], reasonReads = [], holds = [], dates = [] } = server;
  const calls: Call[] = [];
  let unit = server.unit ?? unitWith();

  const save = (call: Call) => {
    const { commandId, reasonCode } = bodyOf(call);
    const holdLine = (line: StockLine): StockLine =>
      line.status === 'available' ? { ...line, ...heldBy(String(reasonCode)) } : line;
    unit = {
      ...unit,
      contents: unit.contents.map(holdLine),
      nestedContents: unit.nestedContents.map(holdLine),
    };
    return reply({ commandId, movementId: ROLL_ID, lineIds: [], lines: [] });
  };

  globalThis.fetch = (input, init) => {
    const url = String(input);
    const body = typeof init?.body === 'string' ? init.body : undefined;
    const call: Call = { url, method: init?.method ?? 'GET', body };
    calls.push(call);
    if (call.method === 'POST') return holds.shift()?.() ?? save(call);
    if (url.includes('/hold-reasons')) return reasonReads.shift()?.() ?? reply({ reasons });
    if (url.includes('/auth/context')) {
      const employee = { code: 'E0042', name: 'Ravi' };
      const place = { company: null, division: null, branch: null };
      const businessDate = dates.shift() ?? BUSINESS_DATE;
      return reply({ ...place, employee, lastSignInAt: null, businessDate });
    }
    if (url.includes('/inventory/ledger')) return reply({ rows: [], nextPageToken: null });
    if (url.includes('/inventory/scan')) {
      const { id: handlingUnitId, code, typeKey } = unit;
      const reference = { kind: 'handling_unit', handlingUnitId, code, typeKey };
      return reply({ scanned: code, gs1Elements: null, references: [reference] });
    }
    return url.endsWith(`/handling-units/${unit.id}`) ? reply(unit) : answer(404, {});
  };
  const setUnit = (next: HandlingUnitView) => {
    unit = next;
  };
  return { calls, setUnit };
}

const words = (key: MessageKey) => translate(key);
const button = (key: MessageKey) => screen.getByRole('button', { name: words(key) });
const press = (key: MessageKey) => fireEvent.press(button(key));
const pressBack = () => fireEvent.press(screen.getByLabelText(words('floor.frame.back')));
const lookup = (connection: Reachability) => {
  const route = { name: 'lookup', handlingUnitId: ROLL_ID, code: 'R-0054' } as const;
  return inFieldApp(<LookupScreen {...screenPropsFor(route, connection)} />);
};

async function openCard(server?: Server, connection: Reachability = 'online') {
  const { calls, setUnit } = serverAnswers(server);
  const view = await render(lookup(connection));
  await screen.findByText('R-0054');
  return { calls, setUnit, setConnection: (next: Reachability) => view.rerender(lookup(next)) };
}

async function openStep(server?: Server) {
  const opened = await openCard(server);
  await waitFor(() => expect(button('floor.lookup.putOnHold')).toBeEnabled());
  await press('floor.lookup.putOnHold');
  return opened;
}

/** Opens the step from the card and chooses the reason. */
async function readyToConfirm(server?: Server) {
  const opened = await openStep(server);
  await fireEvent.press(screen.getByRole('button', { name: DAMAGE.label }));
  await waitFor(() => expect(button('floor.lookup.hold.confirm')).toBeEnabled());
  return opened;
}

async function expectOff(key: MessageKey, reason: MessageKey) {
  await waitFor(() => expect(button(key).props.accessibilityHint).toBe(words(reason)));
  expect(button(key)).toBeDisabled();
}

it('#1777 TC1 holds a unit with a reason of the pack, and its card shows both', async () => {
  const { calls } = await readyToConfirm();
  await press('floor.lookup.hold.confirm');
  expect(await screen.findByText(words('floor.lookup.hold.done'))).toBeTruthy();
  expect(await screen.findByText(words('floor.lookup.status.on_hold'))).toBeTruthy();
  expect(screen.getByText(DAMAGE.label)).toBeTruthy();
  await expectOff('floor.lookup.putOnHold', 'floor.lookup.hold.off.held');

  const [hold, ...others] = postsTo(calls);
  expect(others).toHaveLength(0);
  expect(hold?.url).toContain(handlingUnitPaths.changeStatus);
  expect(bodyOf(hold)).toEqual({
    commandId: expect.stringMatching(COMMAND_ID_V7),
    businessDate: BUSINESS_DATE,
    change: 'hold',
    reasonCode: DAMAGE.code,
    lines: [{ handlingUnitId: ROLL_ID }],
  });
});

it('#1978 TC1 a hold confirmed after midnight on a step opened before it carries the new date', async () => {
  const { calls } = await readyToConfirm({ dates: [BUSINESS_DATE, NEXT_BUSINESS_DATE] });
  await press('floor.lookup.hold.confirm');
  await screen.findByText(words('floor.lookup.hold.done'));
  expect(bodyOf(postsTo(calls)[0])['businessDate']).toBe(NEXT_BUSINESS_DATE);
});

it('#1777 TC1 holds a unit whose stock is all in the units inside it', async () => {
  const pallet = unitWith({ contents: [], nestedContents: [lineWith()] });
  await readyToConfirm({ unit: pallet });
  await press('floor.lookup.hold.confirm');
  expect(await screen.findByText(DAMAGE.label)).toBeTruthy();
  expect(screen.getByText(words('floor.lookup.status.on_hold'))).toBeTruthy();
  await expectOff('floor.lookup.putOnHold', 'floor.lookup.hold.off.held');
});

it('#1777 TC1 shows the code of a reason that the pack no longer lists', async () => {
  await openCard({ unit: unitWith({ contents: [lineWith(heldBy('old_reason'))] }) });
  expect(await screen.findByText('old_reason')).toBeTruthy();
});

it('#1777 TC1 the reason can be changed until the hold is confirmed', async () => {
  const { calls } = await readyToConfirm();
  await fireEvent.press(screen.getByRole('button', { name: RECOUNT.label }));
  await press('floor.lookup.hold.confirm');
  await screen.findByText(words('floor.lookup.hold.done'));
  expect(bodyOf(postsTo(calls)[0])['reasonCode']).toBe(RECOUNT.code);
});

it("#1777 TC2 leaves quality's stock to quality", async () => {
  await openCard({ unit: unitWith({ contents: [lineWith(heldBy(qualityHoldReasonCode))] }) });
  await expectOff('floor.lookup.putOnHold', 'floor.lookup.hold.off.quality');
  expect(screen.getByText(words('floor.lookup.status.quality_hold'))).toBeTruthy();
  expect(screen.queryByText(words('floor.lookup.hold.heldFor'))).toBeNull();
});

it('#1777 TC2 holds the available stock of a unit that also has stock waiting for quality', async () => {
  const contents = [lineWith(), lineWith(heldBy(qualityHoldReasonCode))];
  await openCard({ unit: unitWith({ contents }) });
  await waitFor(() => expect(button('floor.lookup.putOnHold')).toBeEnabled());
});

it('#1777 TC2 stock held without a reason is on hold, and does not wait for quality', async () => {
  const contents = [lineWith({ status: 'quality_hold' })];
  await openCard({ unit: unitWith({ contents }) });
  await expectOff('floor.lookup.putOnHold', 'floor.lookup.hold.off.held');
  expect(screen.getByText(words('floor.lookup.status.on_hold'))).toBeTruthy();
});

it.each([
  ['an empty unit', [], 'floor.lookup.hold.off.empty'],
  ['blocked stock', [lineWith({ status: 'blocked' })], 'floor.lookup.hold.off.notAvailable'],
] as const)('#1777 TC2 has nothing to hold in %s', async (_unit, contents, reason) => {
  await openCard({ unit: unitWith({ contents: [...contents] }) });
  await expectOff('floor.lookup.putOnHold', reason);
});

it('#1777 TC3 posts a repeated hold once: the same command goes again, and the reason stays', async () => {
  const { calls } = await readyToConfirm({ holds: [networkFailure] });
  await press('floor.lookup.hold.confirm');
  expect(await screen.findByText(words('floor.lookup.hold.unknown'))).toBeTruthy();
  expect(screen.queryByRole('button', { name: RECOUNT.label })).toBeNull();

  await pressBack();
  await waitFor(() => expect(button('floor.lookup.putOnHold')).toBeEnabled());
  await press('floor.lookup.putOnHold');
  expect(screen.getByText(DAMAGE.label)).toBeTruthy();
  await press('floor.lookup.hold.confirm');
  await screen.findByText(words('floor.lookup.hold.done'));
  const [first, second] = postsTo(calls);
  expect(second?.body).toBe(first?.body);
});

it('#1777 TC3 a hold that landed without an answer is over: after a release the next one is new', async () => {
  const { calls, setUnit } = await readyToConfirm({ holds: [networkFailure] });
  await press('floor.lookup.hold.confirm');
  await screen.findByText(words('floor.lookup.hold.unknown'));
  setUnit(unitWith({ contents: [lineWith(heldBy(DAMAGE.code))] }));
  await pressBack();
  await expectOff('floor.lookup.putOnHold', 'floor.lookup.hold.off.held');

  setUnit(unitWith());
  await scanCode('R-0054');
  await waitFor(() => expect(button('floor.lookup.putOnHold')).toBeEnabled());
  await press('floor.lookup.putOnHold');
  await fireEvent.press(screen.getByRole('button', { name: RECOUNT.label }));
  await waitFor(() => expect(button('floor.lookup.hold.confirm')).toBeEnabled());
  await press('floor.lookup.hold.confirm');
  await screen.findByText(words('floor.lookup.hold.done'));
  const [first, second] = postsTo(calls).map(bodyOf);
  expect(second?.['reasonCode']).toBe(RECOUNT.code);
  expect(second?.['commandId']).not.toBe(first?.['commandId']);
});

it('#1777 TC3 while the hold is sent Back waits, and the reason and Confirm are off', async () => {
  const slow = held();
  const message = 'Stock in this unit is being counted.';
  const { calls } = await readyToConfirm({ holds: [slow.answer] });
  await press('floor.lookup.hold.confirm');
  await expectOff('floor.lookup.hold.confirm', 'floor.lookup.hold.off.sending');
  expect(screen.queryByRole('button', { name: RECOUNT.label })).toBeNull();
  await pressBack();
  expect(screen.getByText(words('floor.lookup.hold.off.sending'))).toBeTruthy();
  await act(async () => slow.release(answer(422, { code: 'stock_in_count', message })));
  expect(await screen.findByText(message)).toBeTruthy();
  expect(postsTo(calls)).toHaveLength(1);
});

it('#1777 TC3 a refused hold is over: the next one is a new command', async () => {
  const refused = () => answer(422, { code: 'insufficient_stock', message: 'Reserved.' });
  const { calls } = await readyToConfirm({ holds: [refused] });
  await press('floor.lookup.hold.confirm');
  await screen.findByText('Reserved.');
  await press('floor.lookup.hold.confirm');
  await screen.findByText(words('floor.lookup.hold.done'));
  const [first, second] = postsTo(calls).map(bodyOf);
  expect(second?.['commandId']).not.toBe(first?.['commandId']);
});

it('#1777 TC4 needs reasons', async () => {
  await openCard({ reasons: [] });
  await expectOff('floor.lookup.putOnHold', 'floor.lookup.hold.off.noReasons');
});

it('#1777 TC4 reads the reasons again with the next scan after they could not be read', async () => {
  await openCard({ reasonReads: [() => answer(500, {})] });
  await expectOff('floor.lookup.putOnHold', 'floor.lookup.hold.off.reasonsFailed');
  await scanCode('R-0054');
  await waitFor(() => expect(button('floor.lookup.putOnHold')).toBeEnabled());
});

it('#1777 TC4 reads the reasons when the connection returns', async () => {
  const { setConnection } = await openCard({ reasonReads: [networkFailure] }, 'offline');
  await expectOff('floor.lookup.putOnHold', 'floor.off.needsNetwork');
  await setConnection('online');
  await waitFor(() => expect(button('floor.lookup.putOnHold')).toBeEnabled());
});

it('#1777 turns the action off once the server says the person may not hold stock', async () => {
  await readyToConfirm({ holds: [() => answer(403, { code: 'AUTH-005', message: 'No access.' })] });
  await press('floor.lookup.hold.confirm');
  await expectOff('floor.lookup.putOnHold', 'floor.lookup.hold.forbidden');
  expect(button('floor.lookup.moveToBin')).toBeEnabled();
});
