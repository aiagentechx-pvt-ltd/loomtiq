import { act, screen, waitFor } from '@testing-library/react-native';
import { translate } from '@loomtiq/i18n';
import { scanRefused } from '@loomtiq/mobile-ui';
import {
  BUSINESS_DATE,
  CLOSE_PATH,
  RECEIPT_ID,
  palletOf,
  palletTypes,
  press,
  receiptReply,
  renderReceive,
  runningUnloading,
  serverAnswers,
  unitsReply,
  workingContext,
  type Server,
} from './receive-test-kit';
import {
  bodyOf,
  held,
  networkFailure,
  postsTo,
  readsOf,
  reply,
  scanCode,
} from '../testing/field-app-frame';

jest.mock('@loomtiq/mobile-kit/device', () => jest.requireActual('../testing/device-mock'));
// A refused scan's vibration is looked at, not felt.
jest.mock('@loomtiq/mobile-ui', () => {
  const kit = jest.requireActual<typeof import('@loomtiq/mobile-ui')>('@loomtiq/mobile-ui');
  return { ...kit, scanRefused: jest.fn() };
});

const NEXT_BUSINESS_DATE = '2026-12-19';
const dateOf = (businessDate: string | null) => () => reply({ ...workingContext, businessDate });
const today = dateOf(BUSINESS_DATE);
const tomorrow = dateOf(NEXT_BUSINESS_DATE);

beforeEach(() => jest.mocked(scanRefused).mockClear());

const recorded = () =>
  reply({
    commandId: '0190a3c4-0000-7000-8000-000000000001',
    goodsReceiptId: RECEIPT_ID,
    packageId: '0190a3c4-0000-7000-8000-222222222221',
    unitId: '0190a3c4-0000-7000-8000-0000000c0001',
    code: 'R-0001',
    pallet: { code: 'PAL-1', typeKey: 'pallet', unitCount: 1 },
  });
const closed = () =>
  reply({
    commandId: '0190a3c4-0000-7000-8000-000000000001',
    goodsReceiptId: RECEIPT_ID,
    palletCode: 'PAL-1',
    unitCount: 3,
  });

const textsOf = (key: Parameters<typeof translate>[0]) =>
  screen.queryAllByText(translate(key), { includeHiddenElements: true });

/** The unloading screen with the pallet PAL-1 in hand. */
async function withPallet(server: Partial<Server>) {
  const calls = serverAnswers({
    receipts: [receiptReply(runningUnloading)],
    types: () => reply(palletTypes),
    ...server,
  });
  const view = await renderReceive();
  await waitFor(() => expect(screen.getByText(translate('floor.receive.scanPallet'))).toBeTruthy());
  await scanCode('PAL-1');
  await screen.findByText(translate('floor.receive.takeAnother'));
  return { calls, ...view };
}

it('#1978 TC2 a package scanned after midnight on a screen opened before it carries the new date', async () => {
  const { calls } = await withPallet({ context: [today, tomorrow], posts: [recorded] });
  await scanCode('R-0001');
  await waitFor(() => expect(postsTo(calls)).toHaveLength(1));
  expect(bodyOf(postsTo(calls)[0])['businessDate']).toBe(NEXT_BUSINESS_DATE);
});

it('#1978 TC2 a pallet closed after midnight on a screen opened before it carries the new date', async () => {
  const { calls } = await withPallet({
    units: [unitsReply([], [palletOf('PAL-1', 3)])],
    context: [today, tomorrow],
    posts: [closed],
  });
  await press('floor.receive.closePallet');
  await press('floor.receive.closeYes');
  await waitFor(() => expect(postsTo(calls)).toHaveLength(1));
  expect(postsTo(calls)[0]?.url).toContain(CLOSE_PATH);
  expect(bodyOf(postsTo(calls)[0])['businessDate']).toBe(NEXT_BUSINESS_DATE);
});

it('#1978 TC3 a scan without an answer from before midnight goes again after it with its first id and date', async () => {
  const { calls } = await withPallet({
    context: [today, today, tomorrow],
    posts: [networkFailure, recorded],
  });
  await scanCode('R-0001');
  await screen.findByText(translate('floor.receive.record.unknown'));
  await press('floor.receive.sendAgain');
  await waitFor(() => expect(postsTo(calls)).toHaveLength(2));
  const [first, second] = postsTo(calls).map(bodyOf);
  expect(second).toEqual(first);
  expect(first?.['businessDate']).toBe(BUSINESS_DATE);
});

it.each([
  ['cannot be read', networkFailure, 'floor.receive.off.dateFailed'],
  ['is not set any more', dateOf(null), 'floor.receive.off.noBranchDate'],
] as const)(
  '#1978 TC4 when the date %s at the scan nothing is sent, and the scan is refused with the reason',
  async (_name, dateRead, reason) => {
    const { calls } = await withPallet({ context: [today, dateRead] });
    await scanCode('R-0001');
    await waitFor(() => expect(scanRefused).toHaveBeenCalledTimes(1));
    expect(textsOf(reason).length).toBeGreaterThan(0);
    expect(postsTo(calls)).toHaveLength(0);
  },
);

it('#1978 TC2 a scan while the date for the one before is read is refused, and one unit is recorded', async () => {
  const slow = held();
  const { calls } = await withPallet({ context: [today, slow.answer], posts: [recorded] });
  await scanCode('R-0001');
  await scanCode('R-0002');
  expect(textsOf('floor.receive.off.sending').length).toBeGreaterThan(0);
  await act(async () => slow.release(tomorrow()));
  await waitFor(() => expect(postsTo(calls)).toHaveLength(1));
  expect(bodyOf(postsTo(calls)[0])['packageId']).toBe('0190a3c4-0000-7000-8000-222222222221');
});

it('#1978 TC4 a scan whose screen is left while the date is read is not sent', async () => {
  const slow = held();
  const { calls, back } = await withPallet({ context: [today, slow.answer] });
  await scanCode('R-0001');
  await back();
  await act(async () => slow.release(tomorrow()));
  expect(postsTo(calls)).toHaveLength(0);
});

it('#1978 TC4 a date that a lost connection kept from being read is read again when it returns', async () => {
  const { calls, setConnection } = await withPallet({
    context: [today, networkFailure, tomorrow],
    posts: [recorded],
  });
  await scanCode('R-0001');
  await waitFor(() => expect(scanRefused).toHaveBeenCalledTimes(1));
  await setConnection('offline');
  await setConnection('online');
  await waitFor(() => expect(readsOf(calls, '/auth/context')).toHaveLength(3));
  await scanCode('R-0001');
  await waitFor(() => expect(postsTo(calls)).toHaveLength(1));
  expect(bodyOf(postsTo(calls)[0])['businessDate']).toBe(NEXT_BUSINESS_DATE);
});
