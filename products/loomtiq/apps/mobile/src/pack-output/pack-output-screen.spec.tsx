import { act, fireEvent, screen, waitFor } from '@testing-library/react-native';
import { translate } from '@loomtiq/i18n';
import {
  BUSINESS_DATE,
  NEXT_BUSINESS_DATE,
  ORDER_ID,
  ORDER_NUMBER,
  dateOf,
  idOf,
  order,
  refusedWith,
  scanOrder,
  type Server,
} from '../dispense/dispense-test-kit';
import {
  answer,
  bodyOf,
  held,
  networkFailure,
  postsTo,
  scanCode,
} from '../testing/field-app-frame';
import {
  BULK_KEY,
  PLACE_ID,
  PLACE_PATH,
  bulkStock,
  comparedUse,
  enterPacked,
  largeCan,
  notComparableUse,
  packingServer,
  piecesFields,
  pressReport,
  renderPacking,
  reported,
  scanLotAndPlace,
  smallCan,
} from './pack-test-kit';

// The device index loads every Expo native module; the camera is not what these tests are about.
jest.mock('@loomtiq/mobile-kit/device', () => jest.requireActual('../testing/device-mock'));

const doneText = (quantity: string, item: string) =>
  translate('production.pack.done', { quantity, item });

const packedLine = (itemId: string, { pieces, used }: Record<'pieces' | 'used', string>) => ({
  kind: 'packed',
  itemId,
  variantId: null,
  bulk: { stockKeyId: BULK_KEY, quantity: { value: used, unit: 'KGM' } },
  materials: [],
  pieces: [
    { toLocationId: PLACE_ID, handlingUnit: null, quantity: { value: pieces, unit: 'H87' } },
  ],
});

it('#1527 TC1 the counts of every packed item go out once, in one command', async () => {
  const calls = packingServer({ posts: [reported([comparedUse])] });
  await renderPacking();
  await scanLotAndPlace();
  await enterPacked(0, { pieces: '20', used: '21' });
  await enterPacked(1, { pieces: '4', used: '21' });
  await pressReport();
  expect(await screen.findByText(doneText('20 pcs', 'FG-CAN-1 Can 1 kg'))).toBeTruthy();
  expect(screen.getByText(doneText('4 pcs', 'FG-CAN-5 Can 5 kg'))).toBeTruthy();
  expect(postsTo(calls).map(({ url }) => new URL(url).pathname)).toEqual([
    '/v1/production/orders/report-output',
  ]);
  expect(bodyOf(postsTo(calls)[0])).toMatchObject({
    commandId: '0190a3c4-0000-7000-8000-000000000001',
    businessDate: BUSINESS_DATE,
    orderId: ORDER_ID,
    lines: [
      packedLine(smallCan.id, { pieces: '20', used: '21' }),
      packedLine(largeCan.id, { pieces: '4', used: '21' }),
    ],
  });
});

it('#1978 TC1 pieces reported after midnight on a screen opened before it carry the new date', async () => {
  const calls = packingServer({
    dates: [dateOf(BUSINESS_DATE), dateOf(NEXT_BUSINESS_DATE)],
    posts: [reported([])],
  });
  await renderPacking();
  await scanLotAndPlace();
  await enterPacked(0, { pieces: '20', used: '21' });
  await pressReport();
  await waitFor(() => expect(postsTo(calls)).toHaveLength(1));
  expect(bodyOf(postsTo(calls)[0])['businessDate']).toBe(NEXT_BUSINESS_DATE);
});

it('#1527 TC1 a packed item left empty is not reported', async () => {
  const calls = packingServer({ posts: [reported([])] });
  await renderPacking();
  await scanLotAndPlace();
  await enterPacked(1, { pieces: '4', used: '21' });
  await pressReport();
  await waitFor(() => expect(postsTo(calls)).toHaveLength(1));
  expect(bodyOf(postsTo(calls)[0])['lines']).toEqual([
    packedLine(largeCan.id, { pieces: '4', used: '21' }),
  ]);
});

it('#1527 TC1 a lot in several places is packed from the place the operator picks', async () => {
  const atTheLine = {
    ...bulkStock,
    stockKeyId: idOf('1c2'),
    location: { ...bulkStock.location, code: 'PRD-01' },
  };
  packingServer({ stock: [bulkStock, atTheLine] });
  await renderPacking();
  await scanOrder();
  await scanCode('BRINE-3');
  expect(await screen.findByText(translate('production.dispense.chooseStock'))).toBeTruthy();
  await fireEvent.press(screen.getByRole('button', { name: 'BRINE-3 · PRD-01 · 60 kg' }));
  expect(screen.getByText(translate('production.pack.from'))).toBeTruthy();
  expect(screen.queryByText(translate('production.dispense.chooseStock'))).toBeNull();
  expect(screen.getByText('BRINE-3 · PRD-01 · 60 kg')).toBeTruthy();
});

it.each([
  { status: 'quality_hold', key: 'production.pack.lotHeld' },
  { status: 'blocked', key: 'production.pack.lotBlocked' },
] as const)('#1527 TC2 a lot with status $status is refused at the scan', async (row) => {
  packingServer({ stock: [{ ...bulkStock, status: row.status }] });
  await renderPacking();
  await scanOrder();
  await scanCode('BRINE-3');
  expect(await screen.findByText(translate(row.key, { lot: 'BRINE-3' }))).toBeTruthy();
  expect(screen.queryByText(translate('production.pack.from'))).toBeNull();
});

it('#1527 TC2 a lot of another item is refused at the scan', async () => {
  packingServer();
  await renderPacking();
  await scanOrder();
  await scanCode('LOT-7');
  expect(
    await screen.findByText(translate('production.pack.otherLot', { code: 'LOT-7' })),
  ).toBeTruthy();
});

it('#1527 TC2 after a refused lot the lot before it cannot be reported', async () => {
  packingServer();
  await renderPacking();
  await scanLotAndPlace();
  await enterPacked(0, { pieces: '40', used: '42' });
  await scanCode('LOT-7');
  await screen.findByText(translate('production.pack.otherLot', { code: 'LOT-7' }));
  expect(piecesFields()).toHaveLength(0);
  expect(screen.queryByText(translate('production.pack.from'))).toBeNull();
});

it('#1527 TC2 a scan made while another is read stops both, and the place is scanned again', async () => {
  const slowScan = held();
  const reads: Server['reads'] = {};
  packingServer({ reads });
  await renderPacking();
  await scanLotAndPlace();
  reads['/v1/inventory/scan'] = slowScan.answer;
  await scanCode('BRINE-3');
  await scanCode('STO-02');
  expect(
    await screen.findByText(translate('production.off.scannedTooSoon', { code: 'STO-02' })),
  ).toBeTruthy();
  expect(screen.queryByText(translate('production.pack.from'))).toBeNull();
  expect(screen.queryByText(translate('production.pack.to'))).toBeNull();
  await act(async () => slowScan.release(answer(500, {})));
  expect(screen.queryByText(translate('floor.home.scanFailed'))).toBeNull();
});

it('#1527 TC2 an order without packed items is refused at the scan', async () => {
  packingServer({ orders: [order] });
  await renderPacking();
  await scanCode(ORDER_NUMBER);
  expect(
    await screen.findByText(translate('production.pack.nothingToPack', { number: ORDER_NUMBER })),
  ).toBeTruthy();
});

it('#1527 TC3 the expected use and the loss of the lot show after the send', async () => {
  packingServer({ posts: [reported([comparedUse])] });
  await renderPacking();
  await scanLotAndPlace();
  await enterPacked(0, { pieces: '40', used: '42' });
  await pressReport();
  expect(
    await screen.findByText(translate('production.pack.expected', { quantity: '40 kg' })),
  ).toBeTruthy();
  expect(screen.getByText(translate('production.pack.loss', { quantity: '2 kg' }))).toBeTruthy();
});

it('#1527 TC3 a lot that cannot be compared says which value it lacks', async () => {
  packingServer({ posts: [reported([notComparableUse])] });
  await renderPacking();
  await scanLotAndPlace();
  await enterPacked(0, { pieces: '40', used: '42' });
  await pressReport();
  expect(
    await screen.findByText(translate('production.pack.lossUnknown', { attribute: 'density' })),
  ).toBeTruthy();
});

it('#1527 TC4 a retry after a lost answer sends the same command, also after leaving the screen', async () => {
  const calls = packingServer({ posts: [networkFailure, reported([comparedUse])] });
  const { leave } = await renderPacking();
  await scanLotAndPlace();
  await enterPacked(0, { pieces: '40', used: '42' });
  await pressReport();
  await screen.findByText(translate('production.pack.sendFailed'));
  await leave();
  await renderPacking();
  expect(await screen.findByText('40 pcs · 42 kg')).toBeTruthy();
  expect(
    screen.queryByText(translate('production.pack.count', { item: 'FG-CAN-5 Can 5 kg' })),
  ).toBeNull();
  await pressReport();
  expect(await screen.findByText(doneText('40 pcs', 'FG-CAN-1 Can 1 kg'))).toBeTruthy();
  const [first, second] = postsTo(calls).map(bodyOf);
  expect(second).toEqual(first);
});

it('#1527 TC4 a refusal shows the words of the server and keeps what was entered', async () => {
  const refusal = 'This stock has expired.';
  packingServer({ posts: [refusedWith('stock_expired', refusal)] });
  await renderPacking();
  await scanLotAndPlace();
  await enterPacked(0, { pieces: '40', used: '42' });
  await pressReport();
  expect(await screen.findByText(refusal)).toBeTruthy();
  expect(piecesFields()[0]?.props.value).toBe('40');
});

it.each([
  { why: 'a count of zero', pieces: '0', used: '42' },
  { why: 'a decimal count', pieces: '1.5', used: '42' },
  { why: 'no count', pieces: '', used: '42' },
  { why: 'nothing used', pieces: '40', used: '' },
  { why: 'nothing entered', pieces: '', used: '' },
])('#1527 TC5 $why is refused by the screen', async ({ pieces, used }) => {
  const calls = packingServer();
  await renderPacking();
  await scanLotAndPlace();
  await enterPacked(0, { pieces, used });
  await pressReport();
  expect(await screen.findByText(translate('production.pack.countInvalid'))).toBeTruthy();
  expect(postsTo(calls)).toHaveLength(0);
});

it('#1527 TC5 another place keeps the counts, another lot clears them', async () => {
  packingServer();
  await renderPacking();
  await scanLotAndPlace();
  await enterPacked(0, { pieces: '40', used: '42' });
  await scanCode(PLACE_PATH);
  await waitFor(() => expect(piecesFields()[0]?.props.value).toBe('40'));
  await scanCode('BRINE-3');
  await waitFor(() => expect(piecesFields()[0]?.props.value).toBe(''));
});

it('#1527 TC6 the texts come from the catalogue of the chosen language', async () => {
  packingServer();
  await renderPacking('hi');
  expect(await screen.findByText('पैक करें')).toBeTruthy();
  expect(screen.queryByText(translate('production.pack.title'))).toBeNull();
});
