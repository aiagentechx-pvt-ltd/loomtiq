import { act, fireEvent, screen, waitFor } from '@testing-library/react-native';
import { inventoryCommandErrors, receivedUnitErrors } from '@loomtiq/contracts';
import { translate } from '@loomtiq/i18n';
import { scanAccepted, scanRefused } from '@loomtiq/mobile-ui';
import { barcodeCamera } from '../testing/device-mock';
import {
  answer,
  bodyOf,
  held,
  networkFailure,
  postsTo,
  reply,
  scanCode,
} from '../testing/field-app-frame';
import {
  RECEIPT_ID,
  packagesOf,
  palletOf,
  palletTypes,
  press,
  receiptReadsOf,
  receiptReply,
  renderReceive,
  runningUnloading,
  serverAnswers,
  stateOf,
  unitsReply,
  type Server,
} from './receive-test-kit';

// What a read's vibration says is looked at, not felt.
jest.mock('@loomtiq/mobile-ui', () => {
  const kit = jest.requireActual<typeof import('@loomtiq/mobile-ui')>('@loomtiq/mobile-ui');
  return { ...kit, scanAccepted: jest.fn(), scanRefused: jest.fn() };
});
jest.mock('@loomtiq/mobile-kit/device', () => jest.requireActual('../testing/device-mock'));

const packageIdAt = (index: number) => packagesOf().rows[index]?.packageId ?? '';

const recorded = () =>
  reply({
    commandId: '0190a3c4-0000-7000-8000-000000000001',
    goodsReceiptId: RECEIPT_ID,
    packageId: packageIdAt(0),
    unitId: '0190a3c4-0000-7000-8000-0000000c0001',
    code: 'R-0001',
    pallet: { code: 'PAL-1', typeKey: 'pallet', unitCount: 1 },
  });
const refusedWith =
  ({ code, message }: { code: string; message: string }) =>
  () =>
    answer(422, { code, message, fields: [{ field: 'packageId', message }] });

/** Opens the camera for many packages, with pallet PAL-1 in hand. */
async function renderBatch(server: Partial<Server> = {}) {
  const calls = serverAnswers({
    receipts: [receiptReply(runningUnloading)],
    types: () => reply(palletTypes),
    ...server,
  });
  await renderReceive();
  await waitFor(() => expect(screen.getByText(translate('floor.receive.scanPallet'))).toBeTruthy());
  await scanCode('PAL-1');
  await press('floor.receive.batch.open');
  jest.mocked(scanAccepted).mockClear();
  jest.mocked(scanRefused).mockClear();
  return calls;
}

const readCodes = (...codes: string[]) =>
  act(async () => {
    for (const code of codes) barcodeCamera.onCode(code);
  });
const pressNamed = (name: string) => fireEvent.press(screen.getByRole('button', { name }));
const pressDone = (count: number) => pressNamed(`Done · review ${count}`);
const pressBack = () => fireEvent.press(screen.getByLabelText(translate('floor.frame.back')));
const progress = (recordedCount: number, count: number) =>
  `${recordedCount} of ${count} packages recorded`;

it('#1846 TC1 refuses a foreign package at once with its reason', async () => {
  const calls = await renderBatch();
  await readCodes('X-9');
  expect(screen.getByText('✕ X-9 · Not on this delivery')).toBeTruthy();
  expect(scanRefused).toHaveBeenCalledTimes(1);
  expect(scanAccepted).not.toHaveBeenCalled();
  expect(postsTo(calls)).toHaveLength(0);
});

it('#1846 TC1 refuses a package that is recorded already', async () => {
  const [declared] = packagesOf().rows;
  if (declared === undefined) throw new Error('The delivery declares no package.');
  const unit = {
    unitId: '0190a3c4-0000-7000-8000-0000000c0001',
    packageId: declared.packageId,
    code: declared.packageCode,
    typeKey: declared.typeKey,
    quantity: declared.quantity,
    attributes: [],
    palletCode: 'PAL-1',
    receivedAt: '2026-12-21T08:40:00.000Z',
    receivedBy: { id: '0190a3c4-0000-7000-8000-0000000b0002', name: 'Ravi' },
  };
  await renderBatch({ units: [unitsReply([unit], [palletOf('PAL-1', 1)])] });
  await readCodes('R-0001');
  expect(screen.getByText('✕ R-0001 · Already recorded on this delivery')).toBeTruthy();
});

it('#1846 TC2 records each package once, in the order they were read, on the pallet in hand', async () => {
  const calls = await renderBatch({ posts: [recorded] });
  // SUP-0002 is the supplier's number on the label of R-0002.
  await readCodes('R-0003', 'R-0001', 'R-0002', 'SUP-0002', 'R-0001');
  expect(scanAccepted).toHaveBeenCalledTimes(3);
  expect(postsTo(calls)).toHaveLength(0);
  await pressDone(3);
  expect(await screen.findByText(progress(3, 3))).toBeTruthy();
  const bodies = postsTo(calls).map(bodyOf);
  expect(bodies.map((body) => body['packageId'])).toEqual([2, 0, 1].map(packageIdAt));
  expect(new Set(bodies.map((body) => body['commandId'])).size).toBe(3);
  expect(bodies[0]?.['pallet']).toEqual({ code: 'PAL-1', typeKey: 'pallet' });
});

it('#1846 TC2 the delivery is read again once, and Back to the delivery shows it', async () => {
  const calls = await renderBatch({
    receipts: [receiptReply(runningUnloading, 74), receiptReply(runningUnloading, 76)],
    posts: [recorded],
  });
  const readsBefore = receiptReadsOf(calls).length;
  await readCodes('R-0001', 'R-0002');
  await pressDone(2);
  await screen.findByText(progress(2, 2));
  await press('floor.receive.batch.close');
  expect(await screen.findByText('76 / 120')).toBeTruthy();
  expect(receiptReadsOf(calls)).toHaveLength(readsBefore + 1);
});

it('#1846 TC3 keeps a package that failed with its reason, and sends only that one again', async () => {
  const limit = receivedUnitErrors.receivedUnitsLimitReached;
  const calls = await renderBatch({ posts: [recorded, refusedWith(limit), recorded, recorded] });
  await readCodes('R-0001', 'R-0002', 'R-0003');
  await pressDone(3);
  expect(await screen.findByText(progress(2, 3))).toBeTruthy();
  expect(screen.getByText(limit.message)).toBeTruthy();
  await pressNamed('Send 1 again');
  expect(await screen.findByText(progress(3, 3))).toBeTruthy();
  const bodies = postsTo(calls).map(bodyOf);
  expect(bodies.map((body) => body['packageId'])).toEqual([0, 1, 2, 1].map(packageIdAt));
  expect(bodies[3]?.['commandId']).not.toBe(bodies[1]?.['commandId']);
});

it('#1846 TC3 a send with no answer holds the rest back, and goes again as it was', async () => {
  const calls = await renderBatch({ posts: [networkFailure, recorded] });
  await readCodes('R-0001', 'R-0002');
  await pressDone(2);
  expect(await screen.findByText(translate('floor.receive.record.unknown'))).toBeTruthy();
  expect(screen.getByText('Waiting')).toBeTruthy();
  expect(postsTo(calls)).toHaveLength(1);
  await pressNamed('Send 2 again');
  expect(await screen.findByText(progress(2, 2))).toBeTruthy();
  const [first, again] = postsTo(calls);
  expect(again?.body).toBe(first?.body);
});

it('#1846 TC3 a package that an earlier send had saved counts as recorded', async () => {
  const saved = refusedWith(inventoryCommandErrors.idempotencyConflict);
  await renderBatch({ posts: [networkFailure, saved] });
  await readCodes('R-0001');
  await pressDone(1);
  await screen.findByText(translate('floor.receive.record.unknown'));
  await pressNamed('Send 1 again');
  expect(await screen.findByText(progress(1, 1))).toBeTruthy();
});

it('#1846 TC3 a pallet that was closed meanwhile holds the rest back and is put down', async () => {
  const closed = receivedUnitErrors.palletClosed;
  const calls = await renderBatch({ posts: [refusedWith(closed)] });
  await readCodes('R-0001', 'R-0002');
  await pressDone(2);
  expect(await screen.findByText(closed.message)).toBeTruthy();
  expect(postsTo(calls)).toHaveLength(1);
  expect(screen.queryByText('Send 2 again')).toBeNull();
  await press('floor.receive.batch.close');
  await press('floor.receive.batch.leave');
  expect(await screen.findByText(translate('floor.receive.scanPallet'))).toBeTruthy();
});

it('#1846 TC4 asks before codes that were not sent are lost, and staying keeps them', async () => {
  const calls = await renderBatch();
  await readCodes('R-0001', 'R-0002');
  await pressBack();
  const question = translate('floor.receive.batch.leaveAsk', { count: 2 });
  expect(screen.getByText(question)).toBeTruthy();
  await press('floor.receive.batch.stay');
  expect(screen.queryByText(question)).toBeNull();
  expect(screen.getByRole('button', { name: 'Done · review 2' })).toBeTruthy();
  await pressBack();
  await press('floor.receive.batch.leave');
  expect(screen.getByText(translate('floor.receive.batch.open'))).toBeTruthy();
  expect(postsTo(calls)).toHaveLength(0);
});

it('#1846 TC3 a package that someone recorded first is not sent again', async () => {
  const received = refusedWith(receivedUnitErrors.packageAlreadyReceived);
  await renderBatch({ posts: [received] });
  await readCodes('R-0001');
  await pressDone(1);
  expect(await screen.findByText('Already recorded on this delivery')).toBeTruthy();
  await press('floor.receive.batch.close');
  expect(screen.getByText(translate('floor.receive.batch.open'))).toBeTruthy();
});

it('#1846 TC3 the package with no answer goes again before one that was refused', async () => {
  const limit = refusedWith(receivedUnitErrors.receivedUnitsLimitReached);
  const calls = await renderBatch({ posts: [limit, networkFailure, recorded] });
  await readCodes('R-0001', 'R-0002');
  await pressDone(2);
  await screen.findByText(translate('floor.receive.record.unknown'));
  await pressNamed('Send 2 again');
  await screen.findByText(progress(2, 2));
  const posts = postsTo(calls);
  expect(posts[2]?.body).toBe(posts[1]?.body);
  expect(bodyOf(posts[3])['packageId']).toBe(packageIdAt(0));
});

it('#1846 TC4 a send with no answer stays with the delivery when the person leaves', async () => {
  const calls = await renderBatch({ posts: [networkFailure, recorded] });
  await readCodes('R-0001', 'R-0002');
  await pressDone(2);
  await screen.findByText(translate('floor.receive.record.unknown'));
  await pressBack();
  await press('floor.receive.batch.leave');
  expect(screen.getByText(translate('floor.receive.record.unknown'))).toBeTruthy();
  expect(stateOf('floor.receive.batch.open')).toEqual({ disabled: true });
  await press('floor.receive.sendAgain');
  await waitFor(() => expect(stateOf('floor.receive.batch.open')).toEqual({ disabled: false }));
  const [first, again] = postsTo(calls);
  expect(again?.body).toBe(first?.body);
});

it('#1846 TC4 leaves without asking when only a send with no answer is left', async () => {
  await renderBatch({ posts: [networkFailure] });
  await readCodes('R-0001');
  await pressDone(1);
  await screen.findByText(translate('floor.receive.record.unknown'));
  await pressBack();
  expect(screen.getByText(translate('floor.receive.sendAgain'))).toBeTruthy();
});

it('#1846 TC4 asks before a package that failed is lost', async () => {
  await renderBatch({ posts: [refusedWith(receivedUnitErrors.receivedUnitsLimitReached)] });
  await readCodes('R-0001');
  await pressDone(1);
  await screen.findByText(receivedUnitErrors.receivedUnitsLimitReached.message);
  await pressBack();
  expect(screen.getByText(translate('floor.receive.batch.leaveAsk', { count: 1 }))).toBeTruthy();
});

it('#1846 TC4 Back waits while a package is being sent', async () => {
  const sending = held();
  await renderBatch({ posts: [sending.answer] });
  await readCodes('R-0001');
  await pressDone(1);
  await pressBack();
  expect(screen.getByText('Sending')).toBeTruthy();
  await act(async () => sending.release(recorded()));
  expect(await screen.findByText(progress(1, 1))).toBeTruthy();
  await pressBack();
  expect(screen.getByText(translate('floor.receive.batch.open'))).toBeTruthy();
});

it('#1846 the camera for many packages is off while a scan has no answer', async () => {
  serverAnswers({
    receipts: [receiptReply(runningUnloading)],
    types: () => reply(palletTypes),
    posts: [networkFailure],
  });
  await renderReceive();
  await waitFor(() => expect(screen.getByText(translate('floor.receive.scanPallet'))).toBeTruthy());
  await scanCode('PAL-1');
  await scanCode('R-0001');
  await screen.findByText(translate('floor.receive.sendAgain'));
  expect(stateOf('floor.receive.batch.open')).toEqual({ disabled: true });
});
