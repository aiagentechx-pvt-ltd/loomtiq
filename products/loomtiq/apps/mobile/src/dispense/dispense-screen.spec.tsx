import { act, fireEvent, screen, waitFor } from '@testing-library/react-native';
import { translate } from '@loomtiq/i18n';
import {
  answer,
  bodyOf,
  held,
  networkFailure,
  postsTo,
  readsOf,
  reply,
  scanCode,
} from '../testing/field-app-frame';
import {
  BUSINESS_DATE,
  FLOOR_KEY,
  LINE_ID,
  ORDER_ID,
  ORDER_NUMBER,
  STORE_KEY,
  dispenseReady,
  knownScans,
  dispensedTo,
  enterQuantity,
  floorStock,
  order,
  pressSend,
  refusedWith,
  renderDispense,
  saltLine,
  scanOrder,
  sendOffReason,
  serverAnswers,
  storeStock,
  type Server,
} from './dispense-test-kit';

// The device index loads every Expo native module; the camera is not what these tests are about.
jest.mock('@loomtiq/mobile-kit/device', () => jest.requireActual('../testing/device-mock'));

const ABOVE_LIMIT = 'The total dispensed would be above the upper limit of the line.';
const doneText = (quantity: string) =>
  translate('production.dispense.done', { quantity, item: 'RM-SALT' });
const quantityField = () => screen.queryByLabelText(translate('production.dispense.quantity'));

it('#1526 TC1 a scanned order and lot with a typed weight go out as one dispense command', async () => {
  const calls = serverAnswers({ posts: [dispensedTo('17.5')] });
  await renderDispense();
  await dispenseReady('12.5');
  expect(
    screen.getByText(translate('production.dispense.toGo', { quantity: '15 kg' })),
  ).toBeTruthy();
  await pressSend();
  expect(await screen.findByText(doneText('12.5 kg'))).toBeTruthy();
  expect(postsTo(calls).map(({ url }) => new URL(url).pathname)).toEqual([
    '/v1/production/orders/dispense',
  ]);
  expect(bodyOf(postsTo(calls)[0])).toMatchObject({
    commandId: '0190a3c4-0000-7000-8000-000000000001',
    businessDate: BUSINESS_DATE,
    orderLineId: LINE_ID,
    stockKeyId: STORE_KEY,
    quantity: { value: '12.5', unit: 'KGM' },
  });
});

it('#1526 TC1 the weight on the label fills the quantity in', async () => {
  serverAnswers();
  await renderDispense();
  await scanOrder();
  await scanCode('LOT-WEIGHED');
  await waitFor(() => expect(quantityField()?.props.value).toBe('12.5'));
});

it('#1526 TC1 a second lot for the same order counts from the total after the first', async () => {
  const calls = serverAnswers({ posts: [dispensedTo('17.5'), dispensedTo('20')] });
  await renderDispense();
  await dispenseReady('12.5');
  await pressSend();
  await waitFor(() => expect(quantityField()).toBeNull());
  await scanCode('LOT-7');
  expect(
    await screen.findByText(translate('production.dispense.toGo', { quantity: '2.5 kg' })),
  ).toBeTruthy();
  await enterQuantity('2.5');
  await pressSend();
  await waitFor(() => expect(postsTo(calls)).toHaveLength(2));
  const [first, second] = postsTo(calls).map((call) => bodyOf(call)['commandId']);
  expect(second).not.toBe(first);
});

it('#1526 TC1 a lot in several places is taken from the place the operator picks', async () => {
  const calls = serverAnswers({
    stock: [storeStock, floorStock],
    posts: [dispensedTo('7')],
  });
  await renderDispense();
  await scanOrder();
  await scanCode('LOT-7');
  expect(await screen.findByText(translate('production.dispense.chooseStock'))).toBeTruthy();
  expect(quantityField()).toBeNull();
  await fireEvent.press(screen.getByRole('button', { name: 'LOT-7 · PRD-01 · 3 kg' }));
  await enterQuantity('2');
  await pressSend();
  await waitFor(() => expect(postsTo(calls)).toHaveLength(1));
  expect(bodyOf(postsTo(calls)[0])['stockKeyId']).toBe(FLOOR_KEY);
});

it('#1526 TC1 a handling unit is taken by its own label', async () => {
  serverAnswers();
  await renderDispense();
  await scanOrder();
  await scanCode('DRUM-1');
  await waitFor(() => expect(quantityField()).toBeTruthy());
});

it.each(['', '0', '-2', '1,5', 'abc'])(
  '#1526 TC1 a quantity of "%s" is not sent',
  async (quantity) => {
    const calls = serverAnswers();
    await renderDispense();
    await dispenseReady(quantity);
    await pressSend();
    expect(await screen.findByText(translate('production.dispense.quantityInvalid'))).toBeTruthy();
    expect(postsTo(calls)).toHaveLength(0);
  },
);

it.each([
  { why: 'above the limit', code: 'order_line_above_limit', message: ABOVE_LIMIT },
  { why: 'expired', code: 'stock_expired', message: 'This stock has expired.' },
  { why: 'held', code: 'order_stock_held', message: 'This stock is on hold.' },
])('#1526 TC2 stock refused as $why shows the words of the server and stays open', async (row) => {
  const calls = serverAnswers({ posts: [refusedWith(row.code, row.message)] });
  await renderDispense();
  await dispenseReady('30');
  await pressSend();
  expect(await screen.findByText(row.message)).toBeTruthy();
  expect(postsTo(calls)).toHaveLength(1);
  expect(quantityField()?.props.value).toBe('30');
  expect(screen.queryByText(doneText('30 kg'))).toBeNull();
});

it('#1526 TC3 after someone else accepted a deviation the same quantity passes as a new command', async () => {
  const raised = { ...saltLine, upperLimit: { value: '40', unit: 'KGM' } };
  const calls = serverAnswers({
    orders: [order, { ...order, lines: [raised] }],
    posts: [refusedWith('order_line_above_limit', ABOVE_LIMIT), dispensedTo('35')],
  });
  await renderDispense();
  await dispenseReady('30');
  await pressSend();
  expect(await screen.findByText(ABOVE_LIMIT)).toBeTruthy();
  expect(
    await screen.findByText(
      translate('production.dispense.limits', { lower: '19 kg', upper: '40 kg' }),
    ),
  ).toBeTruthy();
  await pressSend();
  expect(await screen.findByText(doneText('30 kg'))).toBeTruthy();
  const [refused, passed] = postsTo(calls).map(bodyOf);
  expect(passed?.['commandId']).not.toBe(refused?.['commandId']);
});

it('#1526 TC4 a lot of an item the order does not need is refused at the scan', async () => {
  const calls = serverAnswers();
  await renderDispense();
  await scanOrder();
  await scanCode('LOT-OTHER');
  expect(
    await screen.findByText(translate('production.dispense.otherItem', { code: 'LOT-OTHER' })),
  ).toBeTruthy();
  expect(quantityField()).toBeNull();
  expect(readsOf(calls, '/v1/inventory/stock')).toHaveLength(0);
});

it('#1526 TC4 a lot of which nothing is left says so', async () => {
  serverAnswers({ stock: [] });
  await renderDispense();
  await scanOrder();
  await scanCode('LOT-7');
  expect(
    await screen.findByText(translate('production.dispense.nothingLeft', { code: 'LOT-7' })),
  ).toBeTruthy();
});

it.each([
  {
    why: 'finished line',
    label: 'LOT-7',
    lines: [
      {
        ...saltLine,
        finished: { by: { id: ORDER_ID, name: 'Mina' }, at: '2026-12-18T08:00:00.000Z' },
      },
    ],
  },
  {
    why: 'line that packing uses up',
    label: 'LOT-BRINE',
    lines: [{ ...saltLine, packedOutputNo: 1, item: order.item }],
  },
])('#1526 TC4 a lot is not taken for a $why', async ({ lines, label }) => {
  const stock = [{ ...storeStock, item: lines[0]?.item ?? order.item }];
  serverAnswers({ orders: [{ ...order, lines }], stock });
  await renderDispense();
  await scanOrder();
  await scanCode(label);
  expect(
    await screen.findByText(translate('production.dispense.otherItem', { code: label })),
  ).toBeTruthy();
});

it.each([
  { why: 'unknown', orders: undefined, code: 'PRO-99999' },
  { why: 'completed', orders: [{ ...order, status: 'completed' as const }], code: ORDER_NUMBER },
])('#1526 TC4 an order number that is $why is refused at the scan', async ({ orders, code }) => {
  serverAnswers({ orders });
  await renderDispense();
  await scanCode(code);
  expect(
    await screen.findByText(translate('production.dispense.orderNotFound', { number: code })),
  ).toBeTruthy();
});

it('#1526 TC5 a lost answer sends the same command again and shows one result', async () => {
  const calls = serverAnswers({ posts: [networkFailure, dispensedTo('17.5')] });
  await renderDispense();
  await dispenseReady('12.5');
  await pressSend();
  expect(await screen.findByText(translate('production.dispense.sendFailed'))).toBeTruthy();
  expect(quantityField()).toBeNull();
  await scanCode('LOT-WEIGHED');
  expect(await screen.findByText(translate('production.dispense.locked'))).toBeTruthy();
  await pressSend();
  expect(await screen.findAllByText(doneText('12.5 kg'))).toHaveLength(1);
  const [first, second] = postsTo(calls).map(bodyOf);
  expect(second).toEqual(first);
});

it('#1526 TC5 an answer that the first send was saved shows it as done, to be checked', async () => {
  const saved = refusedWith('idempotency_conflict', 'Already saved.');
  const calls = serverAnswers({ posts: [networkFailure, saved] });
  await renderDispense();
  await dispenseReady('12.5');
  await pressSend();
  await screen.findByText(translate('production.dispense.sendFailed'));
  await pressSend();
  expect(await screen.findByText(translate('floor.send.alreadySaved'))).toBeTruthy();
  await waitFor(() => expect(readsOf(calls, ORDER_ID)).toHaveLength(2));
  expect(quantityField()).toBeNull();
});

it('#1526 TC5 a dispensing without an answer is still there after the screen was left', async () => {
  const calls = serverAnswers({ posts: [networkFailure, dispensedTo('17.5')] });
  const { leave } = await renderDispense();
  await dispenseReady('12.5');
  await pressSend();
  await screen.findByText(translate('production.dispense.sendFailed'));
  await leave();
  await renderDispense();
  expect(await screen.findByText(translate('production.dispense.sendFailed'))).toBeTruthy();
  await pressSend();
  expect(await screen.findByText(doneText('12.5 kg'))).toBeTruthy();
  const [first, second] = postsTo(calls).map(bodyOf);
  expect(second).toEqual(first);
});

it.each([
  { answered: 'as saved', late: dispensedTo('17.5') },
  { answered: 'with a failure', late: networkFailure },
])(
  '#1526 TC5 an older send answered late $answered leaves the newer dispensing to send again',
  async ({ late }) => {
    const slowSend = held();
    const calls = serverAnswers({
      posts: [slowSend.answer, dispensedTo('17.5'), networkFailure, dispensedTo('20')],
    });
    const first = await renderDispense();
    await dispenseReady('12.5');
    await pressSend();
    await first.leave();
    const second = await renderDispense();
    await pressSend();
    await screen.findByText(doneText('12.5 kg'));
    await scanCode('LOT-7');
    await waitFor(() => expect(quantityField()).toBeTruthy());
    await enterQuantity('2.5');
    await pressSend();
    await screen.findByText(translate('production.dispense.sendFailed'));
    await act(async () => slowSend.release(late()));
    await second.leave();
    await renderDispense();
    await pressSend();
    expect(await screen.findByText(doneText('2.5 kg'))).toBeTruthy();
    const [, , newer, repeated] = postsTo(calls).map(bodyOf);
    expect(repeated).toEqual(newer);
  },
);

it('#1526 TC5 when a second scan comes too soon, the first one is not taken either', async () => {
  const slowScan = held();
  serverAnswers({ reads: { '/v1/inventory/scan': slowScan.answer } });
  await renderDispense();
  await scanOrder();
  await scanCode('LOT-WEIGHED');
  await scanCode('LOT-7');
  await screen.findByText(translate('production.off.scannedTooSoon', { code: 'LOT-7' }));
  await act(async () =>
    slowScan.release(reply({ scanned: 'LOT-WEIGHED', ...knownScans['LOT-WEIGHED'] })),
  );
  expect(quantityField()).toBeNull();
  expect(
    screen.getByText(translate('production.off.scannedTooSoon', { code: 'LOT-7' })),
  ).toBeTruthy();
});

it('#1526 TC5 nothing can be sent while a scan of other stock has no answer', async () => {
  const slowScan = held();
  const reads: Server['reads'] = {};
  serverAnswers({ reads });
  await renderDispense();
  await dispenseReady('12.5');
  reads['/v1/inventory/scan'] = slowScan.answer;
  await scanCode('DRUM-1');
  await waitFor(() => expect(sendOffReason()).toBe(translate('production.off.scanning')));
});

it('#1526 TC5 after a refused scan the stock before it cannot be sent for it', async () => {
  serverAnswers();
  await renderDispense();
  await dispenseReady('12.5');
  await scanCode('LOT-OTHER');
  await screen.findByText(translate('production.dispense.otherItem', { code: 'LOT-OTHER' }));
  expect(quantityField()).toBeNull();
  expect(
    screen.queryByRole('button', { name: translate('production.dispense.confirm') }),
  ).toBeNull();
});

it('#1526 TC5 the late answer of a scan does not bring back an order that was left', async () => {
  const slowScan = held();
  serverAnswers({ reads: { '/v1/inventory/scan': slowScan.answer } });
  await renderDispense();
  await scanOrder();
  await scanCode('LOT-7');
  await fireEvent.press(
    screen.getByRole('button', { name: translate('production.dispense.otherOrder') }),
  );
  await act(async () => slowScan.release(answer(500, {})));
  expect(screen.queryByText(ORDER_NUMBER)).toBeNull();
  expect(screen.queryByText(translate('floor.home.scanFailed'))).toBeNull();
});

it('#1526 TC5 a slow read of the order does not undo the total of a newer dispensing', async () => {
  const slowOrder = held();
  const reads: Server['reads'] = {};
  serverAnswers({
    reads,
    posts: [refusedWith('order_line_above_limit', ABOVE_LIMIT), dispensedTo('17.5')],
  });
  await renderDispense();
  await dispenseReady('30');
  reads[`/v1/production/orders/${ORDER_ID}`] = slowOrder.answer;
  await pressSend();
  await screen.findByText(ABOVE_LIMIT);
  await enterQuantity('12.5');
  await pressSend();
  await screen.findByText(doneText('12.5 kg'));
  await act(async () => slowOrder.release(reply(order)));
  await scanCode('LOT-7');
  expect(
    await screen.findByText(translate('production.dispense.toGo', { quantity: '2.5 kg' })),
  ).toBeTruthy();
});

it('#1526 TC2 a person who may not see production orders is told so', async () => {
  const forbidden = () => answer(403, { code: 'AUTH-005', message: 'No.' });
  serverAnswers({ reads: { '/v1/production/orders': forbidden } });
  await renderDispense();
  await scanCode(ORDER_NUMBER);
  expect(await screen.findByText(translate('production.dispense.orderForbidden'))).toBeTruthy();
});

it('#1526 TC5 offline, the send is off with its reason', async () => {
  const calls = serverAnswers();
  const { setConnection } = await renderDispense();
  await dispenseReady('12.5');
  await setConnection('offline');
  expect(sendOffReason()).toBe(translate('floor.off.needsNetwork'));
  await pressSend();
  expect(postsTo(calls)).toHaveLength(0);
});

it('#1526 TC6 the texts come from the catalogue of the chosen language', async () => {
  serverAnswers();
  await renderDispense('online', 'hi');
  expect(await screen.findByText('सामग्री निकालें')).toBeTruthy();
  expect(screen.queryByText(translate('production.dispense.title'))).toBeNull();
});
