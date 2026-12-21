import { act, fireEvent, screen, waitFor } from '@testing-library/react-native';
import { translate } from '@loomtiq/i18n';
import { scanRefused } from '@loomtiq/mobile-ui';
import {
  DEVICE_DAY_TIMERS,
  BIN_PATH,
  firstUnit,
  held,
  looseRow,
  networkFailure,
  page,
  readsOf,
  renderPutaway,
  reply,
  scanCode,
  scannedText,
  secondUnit,
  serverAnswers,
  thirdUnit,
  unitRow,
} from './putaway-test-kit';

// The device index loads every Expo native module; the camera is not what these tests are about.
jest.mock('@loomtiq/mobile-kit/device', () => jest.requireActual('../testing/device-mock'));
jest.mock('@loomtiq/mobile-ui', () => ({
  ...jest.requireActual<typeof import('@loomtiq/mobile-ui')>('@loomtiq/mobile-ui'),
  scanAccepted: jest.fn(),
  scanRefused: jest.fn(),
}));

beforeEach(() => {
  jest.useFakeTimers(DEVICE_DAY_TIMERS);
  jest.mocked(scanRefused).mockClear();
});
afterEach(() => jest.useRealTimers());

const INSIDE_ONE_ID = '0190a3c4-0000-7000-8000-000000000a11';
const INSIDE_NONE_ID = '0190a3c4-0000-7000-8000-000000000a12';

const titleOf = (position: number, total: number) =>
  translate('floor.putaway.title', { position, total });

/** The outline width of the card with this label: the heavy accent outline is 2, a muted card is 1. */
function outlineOfCard(labelKey: Parameters<typeof translate>[0]): unknown {
  let node = screen.getByText(translate(labelKey)).parent;
  while (node !== null) {
    const style: unknown = node.props?.style;
    const flat = Array.isArray(style) ? Object.assign({}, ...style.flat()) : style;
    if (typeof flat === 'object' && flat !== null && 'borderWidth' in flat) return flat.borderWidth;
    node = node.parent;
  }
  return undefined;
}

it('APP-FA07 TC1 two released units show "Putaway · 1 of 2" and the first unit in Take', async () => {
  serverAnswers({ queues: [page([firstUnit, secondUnit])] });
  await renderPutaway();
  expect(await screen.findByText(titleOf(1, 2))).toBeTruthy();
  expect(screen.getByText(translate('floor.putaway.take'))).toBeTruthy();
  expect(screen.getByText('PAL-0188')).toBeTruthy();
  expect(screen.getByText(translate('floor.putaway.off.noRule'))).toBeTruthy();
  expect(screen.getByText(translate('floor.putaway.binFull'))).toBeTruthy();
});

it('APP-FA07 TC1 the Take line counts the units inside a pallet, not the pallet itself, as the web table does', async () => {
  serverAnswers({ queues: [page([firstUnit])] });
  await renderPutaway();
  expect(
    await screen.findByText('pallet · 24 units inside · TW-2/1-140 Twill · L-2291'),
  ).toBeTruthy();
  expect(screen.queryByText(/25/)).toBeNull();
});

it('APP-FA07 TC1 a pallet holding one unit reads "1 unit inside"', async () => {
  serverAnswers({ queues: [page([unitRow(INSIDE_ONE_ID, 'PAL-ONE', 2)])] });
  await renderPutaway();
  expect(
    await screen.findByText('pallet · 1 unit inside · TW-2/1-140 Twill · L-2291'),
  ).toBeTruthy();
});

it('APP-FA07 TC1 a unit that holds no other unit shows only its pack type, item and lot', async () => {
  serverAnswers({ queues: [page([unitRow(INSIDE_NONE_ID, 'PAL-EMPTY', 1)])] });
  await renderPutaway();
  expect(await screen.findByText('pallet · TW-2/1-140 Twill · L-2291')).toBeTruthy();
});

it('APP-FA07 TC1 a second page of the queue counts in the total and loose lines are counted apart', async () => {
  serverAnswers({
    queues: [page([firstUnit, looseRow], '1'), page([secondUnit, thirdUnit])],
  });
  await renderPutaway();
  expect(await screen.findByText(titleOf(1, 3))).toBeTruthy();
  expect(screen.getByText(translate('floor.putaway.looseLines.one'))).toBeTruthy();
});

it('APP-FA07 TC1 two loose lines read "2 loose lines"', async () => {
  serverAnswers({ queues: [page([firstUnit, looseRow, { ...looseRow, rowKey: 'loose-2' }])] });
  await renderPutaway();
  expect(
    await screen.findByText(translate('floor.putaway.looseLines.many', { count: 2 })),
  ).toBeTruthy();
});

it('APP-FA07 TC1 the title has no "0 of 0" while the queue loads', async () => {
  const slow = held();
  serverAnswers({ queues: [slow.answer] });
  await renderPutaway();
  expect(await screen.findByText(translate('floor.putaway.loading'))).toBeTruthy();
  expect(screen.getByText(translate('floor.home.putaway'))).toBeTruthy();
  expect(screen.queryByText(titleOf(0, 0))).toBeNull();
  await act(async () => slow.release(reply(page([]))));
});

it('APP-FA07 TC7 an empty queue says "Nothing waits for put-away" under the plain title', async () => {
  serverAnswers({ queues: [page([])] });
  await renderPutaway();
  expect(await screen.findByText(translate('floor.putaway.empty'))).toBeTruthy();
  expect(screen.getByText(translate('floor.home.putaway'))).toBeTruthy();
  expect(screen.queryByText(titleOf(0, 0))).toBeNull();
});

it('APP-FA07 TC7 a queue with only loose lines is empty and counts them', async () => {
  serverAnswers({ queues: [page([looseRow])] });
  await renderPutaway();
  expect(await screen.findByText(translate('floor.putaway.empty'))).toBeTruthy();
  expect(screen.getByText(translate('floor.putaway.looseLines.one'))).toBeTruthy();
});

it('APP-FA07 TC7 a queue that cannot be read says so under the plain title and offers Try again', async () => {
  serverAnswers({ queues: [networkFailure, page([firstUnit])] });
  await renderPutaway();
  expect(await screen.findByText(translate('floor.putaway.failed'))).toBeTruthy();
  expect(screen.queryByText(titleOf(0, 0))).toBeNull();
  await fireEvent.press(screen.getByRole('button', { name: translate('floor.putaway.tryAgain') }));
  expect(await screen.findByText('PAL-0188')).toBeTruthy();
});

it('APP-FA07 TC7 a queue that cannot be read is read again by itself when the connection returns', async () => {
  const calls = serverAnswers({ queues: [networkFailure, page([firstUnit])] });
  const { setConnection } = await renderPutaway('offline');
  await screen.findByText(translate('floor.putaway.failed'));
  await setConnection('online');
  expect(await screen.findByText('PAL-0188')).toBeTruthy();
  expect(readsOf(calls, '/put-away-queue')).toHaveLength(2);
});

it('APP-FA07 TC7 a late reply of an older queue read never replaces a newer one', async () => {
  const older = held();
  serverAnswers({ queues: [older.answer, page([secondUnit])] });
  const { setConnection } = await renderPutaway('offline');
  await setConnection('online');
  expect(await screen.findByText('PAL-0189')).toBeTruthy();
  await act(async () => older.release(reply(page([firstUnit]))));
  expect(screen.getByText('PAL-0189')).toBeTruthy();
  expect(screen.queryByText('PAL-0188')).toBeNull();
});

it('APP-FA07 TC1 the scan field asks for the unit first, then for the bin', async () => {
  serverAnswers({ queues: [page([firstUnit])] });
  await renderPutaway();
  expect(await screen.findByPlaceholderText(translate('floor.putaway.scanUnitHint'))).toBeTruthy();
  await scanCode('PAL-0188');
  expect(await screen.findByPlaceholderText(translate('floor.putaway.scanBinHint'))).toBeTruthy();
});

it('APP-FA07 TC1 the "Put it in" card is muted until a bin is scanned', async () => {
  serverAnswers({ queues: [page([firstUnit])] });
  await renderPutaway();
  await screen.findByText('PAL-0188');
  expect(outlineOfCard('floor.putaway.putIn')).toBe(1);
  await scanCode('PAL-0188');
  await screen.findByText(scannedText('PAL-0188'));
  await scanCode(BIN_PATH);
  await screen.findByText(scannedText('F-B07-03'));
  expect(outlineOfCard('floor.putaway.putIn')).toBe(2);
});

it('APP-FA07 TC2 another unit at step 1 is refused with vibration and the step stays', async () => {
  serverAnswers({ queues: [page([firstUnit, secondUnit])] });
  await renderPutaway();
  await screen.findByText('PAL-0188');
  await scanCode('PAL-0189');
  expect(
    await screen.findByText(translate('floor.putaway.wrongUnit', { code: 'PAL-0188' })),
  ).toBeTruthy();
  expect(scanRefused).toHaveBeenCalledTimes(1);
  expect(screen.getByText(translate('floor.putaway.scanUnit', { code: 'PAL-0188' }))).toBeTruthy();
});

it('APP-FA07 TC2 a bin scanned at step 1 is refused and the step stays', async () => {
  serverAnswers({ queues: [page([firstUnit])] });
  await renderPutaway();
  await screen.findByText('PAL-0188');
  await scanCode(BIN_PATH);
  expect(
    await screen.findByText(translate('floor.putaway.wrongUnit', { code: 'PAL-0188' })),
  ).toBeTruthy();
  expect(scanRefused).toHaveBeenCalledTimes(1);
  expect(screen.getByText(translate('floor.putaway.scanUnit', { code: 'PAL-0188' }))).toBeTruthy();
});

it('APP-FA07 TC2 a unit scanned at step 2 is not a bin and the unit step stays done', async () => {
  serverAnswers({ queues: [page([firstUnit])] });
  await renderPutaway();
  await screen.findByText('PAL-0188');
  await scanCode('PAL-0188');
  await screen.findByText(scannedText('PAL-0188'));
  await scanCode('PAL-0188');
  expect(await screen.findByText(translate('floor.putaway.notOneBin'))).toBeTruthy();
  expect(scanRefused).toHaveBeenCalledTimes(1);
  expect(screen.getByText(scannedText('PAL-0188'))).toBeTruthy();
});

it('APP-FA07 TC2 a bin code that matches nothing is refused and the unit step stays done', async () => {
  serverAnswers({ queues: [page([firstUnit])] });
  await renderPutaway();
  await screen.findByText('PAL-0188');
  await scanCode('PAL-0188');
  await screen.findByText(scannedText('PAL-0188'));
  await scanCode('NOPE');
  expect(await screen.findByText(translate('floor.home.noMatch', { code: 'NOPE' }))).toBeTruthy();
  expect(screen.getByText(scannedText('PAL-0188'))).toBeTruthy();
});

it('APP-FA07 TC2 a label that holds only the bin code matches nothing: the server finds a bin by its full path', async () => {
  serverAnswers({ queues: [page([firstUnit])] });
  await renderPutaway();
  await screen.findByText('PAL-0188');
  await scanCode('PAL-0188');
  await screen.findByText(scannedText('PAL-0188'));
  await scanCode('F-B07-03');
  expect(
    await screen.findByText(translate('floor.home.noMatch', { code: 'F-B07-03' })),
  ).toBeTruthy();
  await waitFor(() => expect(scanRefused).toHaveBeenCalledTimes(1));
});
