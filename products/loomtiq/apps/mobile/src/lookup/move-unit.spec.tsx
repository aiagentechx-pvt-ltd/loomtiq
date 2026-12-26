import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { BackHandler } from 'react-native';
import {
  handlingUnitPaths,
  moveHandlingUnitsCommandSchema,
  type HandlingUnitView,
  type StockLine,
  type ScanResult,
} from '@loomtiq/contracts';
import { translate, type MessageKey, type MessageValues } from '@loomtiq/i18n';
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
  readsOf,
  reply,
  scanCode,
  screenPropsFor,
  type Call,
} from '../testing/field-app-frame';
import { LookupScreen } from './lookup-screen';

jest.mock('@loomtiq/mobile-kit/device', () => jest.requireActual('../testing/device-mock'));

const ROLL_ID = '0190a3c4-0000-7000-8000-000000000001';
const BOX_ID = '0190a3c4-0000-7000-8000-000000000002';
const OLD_BIN_ID = '0190a3c4-0000-7000-8000-000000000b01';
const NEW_BIN_ID = '0190a3c4-0000-7000-8000-000000000b02';
const THIRD_BIN_ID = '0190a3c4-0000-7000-8000-000000000b03';
const BUSINESS_DATE = '2026-12-18';
const NEXT_BUSINESS_DATE = '2026-12-19';
const OLD_BIN = { id: OLD_BIN_ID, code: 'F-B07-03', path: 'Fabric store/F-B07-03' };
const NEW_BIN = { id: NEW_BIN_ID, code: 'F-B08-01', path: 'Fabric store/F-B08-01' };
const THIRD_BIN = { id: THIRD_BIN_ID, code: 'F-B09-01', path: 'Fabric store/F-B09-01' };

const roll: HandlingUnitView = {
  id: ROLL_ID,
  code: 'R-0054',
  typeKey: 'roll',
  parent: null,
  location: OLD_BIN,
  attributes: [],
  children: [{ id: '0190a3c4-0000-7000-8000-000000000003', code: 'C-1', typeKey: 'cone' }],
  contents: [],
  nestedContents: [],
};
const box: HandlingUnitView = { ...roll, id: BOX_ID, code: 'B-0007', typeKey: 'box' };

const foundBin = ({ id, path }: typeof OLD_BIN): ScanResult => ({
  scanned: path,
  gs1Elements: null,
  references: [{ kind: 'location', locationId: id, path }],
});
const foundBox: ScanResult = {
  scanned: box.code,
  gs1Elements: null,
  references: [{ kind: 'handling_unit', handlingUnitId: BOX_ID, code: box.code, typeKey: 'box' }],
};
const twoBins: ScanResult = {
  ...foundBin(NEW_BIN),
  references: [...foundBin(NEW_BIN).references, ...foundBin(THIRD_BIN).references],
};
const knownScans: Record<string, ScanResult> = {
  [OLD_BIN.path]: foundBin(OLD_BIN),
  [NEW_BIN.path]: foundBin(NEW_BIN),
  [THIRD_BIN.path]: foundBin(THIRD_BIN),
  [box.code]: foundBox,
  SHARED: twoBins,
};

interface Server {
  units?: readonly HandlingUnitView[];
  /** What each move answers, in order. After the last one a move is saved. */
  moves?: (() => Promise<Response>)[];
  /** What each read of the branch date answers, in order. After the last one it is known. */
  dates?: (() => Promise<Response>)[];
  /** Replaces the answer to a scan of this code. */
  scans?: Record<string, () => Promise<Response>>;
}

const contextWith = (businessDate: string | null) => () =>
  reply({
    company: null,
    division: null,
    branch: null,
    employee: { code: 'E0042', name: 'Ravi' },
    lastSignInAt: null,
    businessDate,
  });

/** Units by id, scans by code, the branch date, and moves: a saved move changes the place of its unit. */
function serverAnswers({ units = [roll, box], moves = [], dates = [], scans = {} }: Server = {}) {
  resetCommandIds();
  const calls: Call[] = [];
  const places = new Map(units.map((unit) => [unit.id, unit.location]));
  const bins = [OLD_BIN, NEW_BIN, THIRD_BIN];

  const save = (call: Call) => {
    const { lines, commandId } = moveHandlingUnitsCommandSchema.parse(bodyOf(call));
    const unit = units.find(({ id }) => id === lines[0]?.handlingUnitId);
    const bin = bins.find(({ id }) => id === lines[0]?.toLocationId);
    if (unit !== undefined && bin !== undefined) places.set(unit.id, bin);
    return reply({ commandId, movementId: ROLL_ID, lineIds: [], lines: [] });
  };

  globalThis.fetch = (input, init) => {
    const url = String(input);
    const call: Call = {
      url,
      method: init?.method ?? 'GET',
      body: typeof init?.body === 'string' ? init.body : undefined,
    };
    calls.push(call);
    if (call.method === 'POST') return moves.shift()?.() ?? save(call);
    if (url.includes('/auth/context')) return (dates.shift() ?? contextWith(BUSINESS_DATE))();
    if (url.includes('/inventory/scan')) {
      const code = decodeURIComponent(url.split('scanned=')[1] ?? '');
      const known = knownScans[code] ?? { scanned: code, gs1Elements: null, references: [] };
      return scans[code]?.() ?? reply(known);
    }
    const unit = units.find(({ id }) => url.endsWith(`/handling-units/${id}`));
    return unit === undefined
      ? answer(404, {})
      : reply({ ...unit, location: places.get(unit.id) ?? null });
  };
  return calls;
}

const words = (key: MessageKey, values?: MessageValues) => translate(key, values);
const button = (key: MessageKey) => screen.getByRole('button', { name: words(key) });
const press = (key: MessageKey) => fireEvent.press(button(key));
const lookup = (connection: Reachability) => {
  const route = { name: 'lookup', handlingUnitId: ROLL_ID, code: roll.code } as const;
  return inFieldApp(<LookupScreen {...screenPropsFor(route, connection)} />);
};

async function openCard(connection: Reachability = 'online') {
  const view = await render(lookup(connection));
  await screen.findByText(roll.code);
  return { setConnection: (next: Reachability) => view.rerender(lookup(next)) };
}

/** Opens the step from the card and scans the bin. */
async function readyToConfirm(server?: Server) {
  const calls = serverAnswers(server);
  const view = await openCard();
  await press('floor.lookup.moveToBin');
  await scanCode(NEW_BIN.path);
  await screen.findByText(NEW_BIN.code);
  return { calls, ...view };
}

async function expectOff(key: MessageKey, reason: MessageKey) {
  await waitFor(() => expect(button(key).props.accessibilityHint).toBe(words(reason)));
  expect(button(key)).toBeDisabled();
}

it('#1776 TC1 moves a unit to the scanned bin, and its card shows the new place', async () => {
  const { calls } = await readyToConfirm();
  await press('floor.lookup.move.confirm');
  expect(await screen.findByText(words('floor.lookup.move.done'))).toBeTruthy();
  expect(await screen.findByText(NEW_BIN.code)).toBeTruthy();
  expect(screen.queryByText(OLD_BIN.code)).toBeNull();
  expect(button('floor.lookup.moveToBin')).toBeEnabled();

  const [move, ...others] = postsTo(calls);
  expect(others).toHaveLength(0);
  expect(move?.url).toContain(handlingUnitPaths.transfer);
  const { commandId, businessDate, lines } = bodyOf(move);
  expect(String(commandId)).toMatch(COMMAND_ID_V7);
  expect(businessDate).toBe(BUSINESS_DATE);
  expect(lines).toEqual([{ handlingUnitId: ROLL_ID, toLocationId: NEW_BIN_ID }]);
});

it('#1776 TC1 tells that moving a unit takes it off the unit that carries it', async () => {
  serverAnswers({ units: [{ ...roll, parent: { id: BOX_ID, code: 'PAL-1', typeKey: 'pallet' } }] });
  await openCard();
  await press('floor.lookup.moveToBin');
  expect(
    screen.getByText(words('floor.lookup.move.leavesParent', { parent: 'PAL-1' })),
  ).toBeTruthy();
});

it.each([
  ['place_zone_mismatch', 'floor.lookup.move.zoneRefused'],
  ['route_not_allowed', 'floor.lookup.move.routeRefused'],
] as const)(
  '#1776 TC2 says why a bin refuses the unit (%s), and takes another bin as a new move',
  async (code, refusal) => {
    const refused = () => answer(422, { code, message: 'Refused.' });
    const { calls } = await readyToConfirm({ moves: [refused] });
    await press('floor.lookup.move.confirm');
    expect(await screen.findByText(words(refusal, { place: NEW_BIN.code }))).toBeTruthy();

    await scanCode(THIRD_BIN.path);
    await screen.findByText(THIRD_BIN.code);
    await press('floor.lookup.move.confirm');
    await screen.findByText(words('floor.lookup.move.done'));
    const [first, second] = postsTo(calls).map(bodyOf);
    expect(second?.['lines']).toEqual([{ handlingUnitId: ROLL_ID, toLocationId: THIRD_BIN_ID }]);
    expect(second?.['commandId']).not.toBe(first?.['commandId']);
  },
);

it('#1776 TC2 shows the sentence of the server for another refusal', async () => {
  const message = 'There is not enough unreserved stock at this stock key.';
  const refused = () => answer(422, { code: 'insufficient_stock', message });
  await readyToConfirm({ moves: [refused] });
  await press('floor.lookup.move.confirm');
  expect(await screen.findByText(message)).toBeTruthy();
});

it.each([
  [OLD_BIN.path, words('floor.lookup.move.samePlace', { place: OLD_BIN.code })],
  [box.code, words('floor.putaway.notOneBin')],
  ['SHARED', words('floor.putaway.notOneBin')],
  ['NOPE', words('floor.home.noMatch', { code: 'NOPE' })],
])('#1776 TC2 a scan of %s is no bin to move to', async (code, refusal) => {
  serverAnswers();
  await openCard();
  await press('floor.lookup.moveToBin');
  await scanCode(code);
  expect(await screen.findByText(refusal)).toBeTruthy();
  expect(screen.queryByText(words('floor.lookup.move.confirm'))).toBeNull();
});

it('#1776 TC3 posts a repeated move once: the same command goes again, and the bin stays', async () => {
  const { calls } = await readyToConfirm({ moves: [networkFailure] });
  await press('floor.lookup.move.confirm');
  expect(await screen.findByText(words('floor.lookup.move.unknown'))).toBeTruthy();

  await scanCode(THIRD_BIN.path);
  expect(await screen.findByText(words('floor.putaway.locked'))).toBeTruthy();
  expect(screen.getByText(NEW_BIN.code)).toBeTruthy();

  await press('floor.lookup.move.confirm');
  await screen.findByText(words('floor.lookup.move.done'));
  const [first, second] = postsTo(calls);
  expect(second?.body).toBe(first?.body);
});

it('#1776 TC3 a worker who leaves the step and comes back sends the same command again', async () => {
  const { calls } = await readyToConfirm({ moves: [networkFailure] });
  await press('floor.lookup.move.confirm');
  await screen.findByText(words('floor.lookup.move.unknown'));
  await fireEvent.press(screen.getByLabelText(words('floor.frame.back')));
  await waitFor(() => button('floor.lookup.moveToBin'));
  await press('floor.lookup.moveToBin');
  expect(screen.getByText(NEW_BIN.code)).toBeTruthy();
  await press('floor.lookup.move.confirm');
  await screen.findByText(words('floor.lookup.move.done'));
  const [first, second] = postsTo(calls);
  expect(second?.body).toBe(first?.body);
});

it('#1776 TC3 Back waits for the answer to a move that is being sent', async () => {
  const slow = held();
  const refused = () => answer(422, { code: 'place_zone_mismatch', message: 'Refused.' });
  await readyToConfirm({ moves: [slow.answer] });
  await press('floor.lookup.move.confirm');
  await fireEvent.press(screen.getByLabelText(words('floor.frame.back')));
  expect(screen.getByText(words('floor.lookup.move.from'))).toBeTruthy();
  expect(screen.getByText(words('floor.lookup.move.off.sending'))).toBeTruthy();
  await act(async () => slow.release(refused()));
  expect(
    await screen.findByText(words('floor.lookup.move.zoneRefused', { place: NEW_BIN.code })),
  ).toBeTruthy();
});

it('#1776 TC3 while the move is sent a second press sends nothing and a scan is refused with the reason', async () => {
  const slow = held();
  const { calls } = await readyToConfirm({ moves: [slow.answer] });
  await press('floor.lookup.move.confirm');
  await expectOff('floor.lookup.move.confirm', 'floor.lookup.move.off.sending');
  const scansBefore = readsOf(calls, '/inventory/scan').length;
  await press('floor.lookup.move.confirm');
  await scanCode(THIRD_BIN.path);
  expect(await screen.findByText(words('floor.lookup.move.off.sending'))).toBeTruthy();
  expect(postsTo(calls)).toHaveLength(1);
  expect(readsOf(calls, '/inventory/scan')).toHaveLength(scansBefore);
  await act(async () => slow.release(networkFailure()));
});

it('#1776 TC3 two presses at once send one move', async () => {
  const { calls } = await readyToConfirm({ moves: [networkFailure] });
  const { onClick } = button('floor.lookup.move.confirm').props;
  // Both in one step, before the button can be drawn as off.
  await act(async () => {
    onClick();
    onClick();
  });
  await screen.findByText(words('floor.lookup.move.unknown'));
  expect(postsTo(calls)).toHaveLength(1);
});

it('#1776 TC2 the bin scanned before cannot be sent while another one is read', async () => {
  const slow = held();
  await readyToConfirm({ scans: { [THIRD_BIN.path]: slow.answer } });
  await scanCode(THIRD_BIN.path);
  expect(screen.queryByText(words('floor.lookup.move.confirm'))).toBeNull();
  expect(screen.queryByText(NEW_BIN.code)).toBeNull();
  await act(async () => slow.release(reply(foundBin(THIRD_BIN))));
  expect(await screen.findByText(THIRD_BIN.code)).toBeTruthy();
  expect(button('floor.lookup.move.confirm')).toBeEnabled();
});

it('#1776 TC3 a move that was saved before closes the step and asks to check it', async () => {
  const saved = () => answer(409, { code: 'idempotency_conflict', message: 'Used already.' });
  await readyToConfirm({ moves: [saved] });
  await press('floor.lookup.move.confirm');
  expect(await screen.findByText(words('floor.send.alreadySaved'))).toBeTruthy();
  expect(await screen.findByText(words('floor.lookup.moveToBin'))).toBeTruthy();
});

it('#1776 TC4 says that a move needs the network, on the card and in the step', async () => {
  serverAnswers();
  const { setConnection } = await openCard('offline');
  await expectOff('floor.lookup.moveToBin', 'floor.off.needsNetwork');
  await setConnection('online');
  await press('floor.lookup.moveToBin');
  await scanCode(NEW_BIN.path);
  await screen.findByText(NEW_BIN.code);
  await setConnection('offline');
  await expectOff('floor.lookup.move.confirm', 'floor.off.needsNetwork');
});

it('#1776 TC4 a bin scanned without the network leaves no earlier bin to move to', async () => {
  const slow = held();
  const { setConnection } = await readyToConfirm({ scans: { [THIRD_BIN.path]: slow.answer } });
  await scanCode(THIRD_BIN.path);
  await setConnection('offline');
  await scanCode(OLD_BIN.path);
  expect(await screen.findByText(words('floor.off.needsNetwork'))).toBeTruthy();
  await act(async () => slow.release(reply(foundBin(THIRD_BIN))));
  await setConnection('online');
  expect(screen.queryByText(words('floor.lookup.move.confirm'))).toBeNull();
});

const forbidden = () => answer(403, { code: 'AUTH-005', message: 'No access.' });

it('#1776 TC4 turns the action off with its reason once the server says the person may not move stock', async () => {
  const { calls } = await readyToConfirm({ moves: [forbidden] });
  await press('floor.lookup.move.confirm');
  await expectOff('floor.lookup.moveToBin', 'floor.lookup.move.forbidden');
  expect(postsTo(calls)).toHaveLength(1);
});

const signedOut = () => answer(401, { code: 'AUTH-001', message: 'Sign in.' });

it.each([
  ['an ended sign-in', signedOut, 'floor.putaway.signedOut'],
  ['a missing permission', forbidden, 'floor.lookup.move.forbidden'],
] as const)(
  '#1776 TC3 %s on the second send keeps the first one locked and ready to send again',
  async (_reason, unjudged, notice) => {
    const { calls } = await readyToConfirm({ moves: [networkFailure, unjudged] });
    await press('floor.lookup.move.confirm');
    await screen.findByText(words('floor.lookup.move.unknown'));
    await press('floor.lookup.move.confirm');
    await screen.findByText(words(notice));
    await scanCode(THIRD_BIN.path);
    expect(await screen.findByText(words('floor.putaway.locked'))).toBeTruthy();
    await press('floor.lookup.move.confirm');
    await screen.findByText(words('floor.lookup.move.done'));
    expect(new Set(postsTo(calls).map((call) => call.body)).size).toBe(1);
  },
);

it('#1978 TC1 a move confirmed after midnight on a step opened before it carries the new date', async () => {
  const { calls } = await readyToConfirm({
    dates: [contextWith(BUSINESS_DATE), contextWith(NEXT_BUSINESS_DATE)],
  });
  await press('floor.lookup.move.confirm');
  await screen.findByText(words('floor.lookup.move.done'));
  expect(bodyOf(postsTo(calls)[0])['businessDate']).toBe(NEXT_BUSINESS_DATE);
});

it('#1978 TC3 a move without an answer from before midnight goes again after it with its first id and date', async () => {
  const today = contextWith(BUSINESS_DATE);
  const { calls } = await readyToConfirm({
    dates: [today, today, contextWith(NEXT_BUSINESS_DATE)],
    moves: [networkFailure],
  });
  await press('floor.lookup.move.confirm');
  await screen.findByText(words('floor.lookup.move.unknown'));
  await press('floor.lookup.move.confirm');
  await screen.findByText(words('floor.lookup.move.done'));
  const [first, second] = postsTo(calls);
  expect(second?.body).toBe(first?.body);
  expect(bodyOf(first)['businessDate']).toBe(BUSINESS_DATE);
});

it('#1978 TC4 when the date cannot be read at the confirm the move is not sent, and Back is free again', async () => {
  const slow = held();
  const { calls } = await readyToConfirm({ dates: [contextWith(BUSINESS_DATE), slow.answer] });
  await press('floor.lookup.move.confirm');
  await fireEvent.press(screen.getByLabelText(words('floor.frame.back')));
  expect(screen.getByText(words('floor.lookup.move.off.sending'))).toBeTruthy();
  await act(async () => slow.release(networkFailure()));
  await expectOff('floor.lookup.move.confirm', 'floor.putaway.off.dateFailed');
  expect(screen.queryByText(words('floor.lookup.move.off.sending'))).toBeNull();
  expect(postsTo(calls)).toHaveLength(0);
  await press('floor.putaway.tryAgain');
  await waitFor(() => expect(button('floor.lookup.move.confirm')).toBeEnabled());
  await fireEvent.press(screen.getByLabelText(words('floor.frame.back')));
  expect(await screen.findByText(words('floor.lookup.moveToBin'))).toBeTruthy();
});

describe('a unit that holds stock waiting for quality', () => {
  const stockLine: StockLine = {
    stockKeyId: '0190a3c4-0000-7000-8000-0000000a0101',
    item: { id: '0190a3c4-0000-7000-8000-0000000a0102', code: 'TW-2/1-140', name: 'Twill' },
    variant: null,
    location: { ...OLD_BIN, type: 'bin' },
    status: 'available',
    statusReason: null,
    stateKey: 'available',
    segment: null,
    onHand: { value: '1', unit: 'ROLL' },
    reserved: null,
    availableToPromise: null,
    lot: null,
    handlingUnit: null,
    lastMovementAt: '2026-11-20T08:00:00.000Z',
  };
  const waiting = { ...stockLine, status: 'quality_hold', statusReason: 'awaiting_qc' } as const;
  const damagedByHand = { ...waiting, statusReason: 'damaged_wrapping' } as const;

  it.each([
    ['in the unit itself', { contents: [waiting] }],
    ['beside available stock', { contents: [stockLine, waiting] }],
    ['in a unit nested in it', { contents: [], nestedContents: [waiting] }],
  ])('#1776 TC4 is not offered the move: %s', async (_where, stock) => {
    serverAnswers({ units: [{ ...roll, ...stock }] });
    await openCard();
    await expectOff('floor.lookup.moveToBin', 'floor.lookup.move.off.quality');
  });

  it('#1776 TC4 stock on hold for another reason can still be moved', async () => {
    serverAnswers({ units: [{ ...roll, contents: [damagedByHand] }] });
    await openCard();
    expect(button('floor.lookup.moveToBin')).toBeEnabled();
  });
});

it('#1776 TC4 says that an empty unit has no place to move from', async () => {
  serverAnswers({ units: [{ ...roll, location: null }] });
  await openCard();
  await expectOff('floor.lookup.moveToBin', 'floor.lookup.move.off.noPlace');
});

it('#1776 TC4 says that the branch has no date', async () => {
  await readyToConfirm({ dates: [contextWith(null)] });
  await expectOff('floor.lookup.move.confirm', 'floor.lookup.move.off.noBranchDate');
});

it('#1776 TC4 reads the branch date again after it could not be read', async () => {
  await readyToConfirm({ dates: [() => answer(500, {})] });
  await expectOff('floor.lookup.move.confirm', 'floor.putaway.off.dateFailed');
  await press('floor.putaway.tryAgain');
  await waitFor(() => expect(button('floor.lookup.move.confirm')).toBeEnabled());
});

it('#1776 the answer to a scan made before the step does not replace the unit', async () => {
  const slow = held();
  serverAnswers({ scans: { [box.code]: slow.answer } });
  await openCard();
  await scanCode(box.code);
  await press('floor.lookup.moveToBin');
  await act(async () => slow.release(reply(foundBox)));
  await fireEvent.press(screen.getByLabelText(words('floor.frame.back')));
  await waitFor(() => button('floor.lookup.moveToBin'));
  expect(await screen.findByText(roll.code)).toBeTruthy();
  expect(screen.queryByText(box.code)).toBeNull();
});

it('#1776 the Android Back button returns from the step to the card', async () => {
  const subscribe = jest.spyOn(BackHandler, 'addEventListener');
  serverAnswers();
  await openCard();
  await press('floor.lookup.moveToBin');
  const [, onBack] = subscribe.mock.calls.at(-1) ?? [];
  await act(async () => {
    expect(onBack?.()).toBe(true);
  });
  expect(await screen.findByText(words('floor.lookup.putOnHold'))).toBeTruthy();
  subscribe.mockRestore();
});
