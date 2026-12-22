import { act, screen } from '@testing-library/react-native';
import { translate } from '@loomtiq/i18n';
import { scanAccepted, scanRefused } from '@loomtiq/mobile-ui';
import { reply, scanCode } from '../testing/field-app-frame';
import {
  stateOf,
  pausedUnloading,
  press,
  unloadingResult,
  receiptReply,
  packagesOf,
  renderReceive,
  runningUnloading,
  serverAnswers,
  subtitleOf,
} from './receive-test-kit';

// The camera is not what these tests are about, and a scan's vibration is looked at, not felt.
jest.mock('@loomtiq/mobile-ui', () => ({
  ...jest.requireActual<typeof import('@loomtiq/mobile-ui')>('@loomtiq/mobile-ui'),
  scanAccepted: jest.fn(),
  scanRefused: jest.fn(),
}));
jest.mock('@loomtiq/mobile-kit/device', () => jest.requireActual('../testing/device-mock'));

beforeEach(() => {
  jest.mocked(scanAccepted).mockClear();
  jest.mocked(scanRefused).mockClear();
});

/** A button's reason is hidden from screen readers (it is its hint), so it is looked for as hidden. */
const reasonsOf = (key: Parameters<typeof translate>[0]) =>
  screen.getAllByText(translate(key), { includeHiddenElements: true });

describe('the unloading clock', () => {
  beforeEach(() => jest.useFakeTimers({ now: new Date('2026-12-21T09:00:00.000Z') }));
  afterEach(() => jest.useRealTimers());

  it('APP-FA09 TC1 the clock ticks on the second of the stretch, not a second after the screen opened', async () => {
    const stretchBegan = new Date(Date.now() - 700).toISOString();
    serverAnswers({
      receipts: [receiptReply({ ...runningUnloading, runningSince: stretchBegan })],
    });
    await renderReceive();
    expect(await screen.findByText(subtitleOf('00:38:00'))).toBeTruthy();
    await act(async () => jest.advanceTimersByTimeAsync(300));
    expect(screen.getByText(subtitleOf('00:38:01'))).toBeTruthy();
  });

  it('APP-FA09 TC1 after a resume the first reading counts the stretch already run, not the time the screen opened', async () => {
    serverAnswers({
      receipts: [
        receiptReply(pausedUnloading),
        () => {
          const stretchBegan = new Date(Date.now() - 2500).toISOString();
          return receiptReply({ ...runningUnloading, runningSince: stretchBegan })();
        },
      ],
      posts: [() => reply(unloadingResult('running'))],
    });
    await renderReceive();
    await screen.findByText(subtitleOf('00:38:00'));
    await act(async () => jest.advanceTimersByTimeAsync(600_000));
    await press('floor.receive.resume');
    expect(await screen.findByText(subtitleOf('00:38:02'))).toBeTruthy();
  });

  it('APP-FA09 TC1 a running unloading with 2280 worked seconds reads 00:38:00 and ticks', async () => {
    serverAnswers({ receipts: [receiptReply(runningUnloading)] });
    await renderReceive();
    expect(await screen.findByText(subtitleOf('00:38:00'))).toBeTruthy();
    expect(screen.getByText(translate('floor.receive.title', { number: 'PL-77134' }))).toBeTruthy();
    await act(async () => jest.advanceTimersByTimeAsync(1000));
    expect(screen.getByText(subtitleOf('00:38:01'))).toBeTruthy();
    await act(async () => jest.advanceTimersByTimeAsync(59_000));
    expect(screen.getByText(subtitleOf('00:39:00'))).toBeTruthy();
  });

  it('APP-FA09 TC1 a paused unloading shows the seconds worked and does not tick', async () => {
    serverAnswers({ receipts: [receiptReply(pausedUnloading)] });
    await renderReceive();
    expect(await screen.findByText(subtitleOf('00:38:00'))).toBeTruthy();
    await act(async () => jest.advanceTimersByTimeAsync(5000));
    expect(screen.getByText(subtitleOf('00:38:00'))).toBeTruthy();
  });
});

it('APP-FA09 TC3 74 received of 120 declared rolls reads "Rolls scanned 74 / 120" with a 62% bar', async () => {
  serverAnswers({ receipts: [receiptReply(runningUnloading, 74)] });
  await renderReceive();
  expect(
    await screen.findByText(translate('floor.receive.scanned', { type: 'Rolls' })),
  ).toBeTruthy();
  expect(screen.getByText('74 / 120')).toBeTruthy();
  expect(screen.getByTestId('progress-fill').props.style).toMatchObject({ width: '62%' });
});

it('APP-FA09 TC3 units received of a type nobody declared have their own line, "3 / 0"', async () => {
  serverAnswers({ receipts: [receiptReply(runningUnloading, 74, 3)] });
  await renderReceive();
  expect(await screen.findByText('3 / 0')).toBeTruthy();
  expect(screen.getByText(translate('floor.receive.scanned', { type: 'carton' }))).toBeTruthy();
  expect(screen.getByText('74 / 120')).toBeTruthy();
  expect(screen.getByText(translate('floor.receive.moreThanDeclared', { count: 3 }))).toBeTruthy();
});

it('APP-FA09 TC3 a receipt with no declared packages still shows the units received', async () => {
  serverAnswers({
    receipts: [receiptReply(runningUnloading, 74)],
    packages: () => reply(packagesOf(0)),
  });
  await renderReceive();
  expect(await screen.findByText('74 / 0')).toBeTruthy();
  expect(screen.queryByText(translate('floor.receive.noDeclared'))).toBeNull();
});

it('APP-FA09 TC3 more received than declared is written as it is and the bar does not speak another number', async () => {
  serverAnswers({
    receipts: [receiptReply(runningUnloading, 130)],
    packages: () => reply(packagesOf(120)),
  });
  await renderReceive();
  expect(await screen.findByText('130 / 120')).toBeTruthy();
  expect(screen.getByText(translate('floor.receive.moreThanDeclared', { count: 10 }))).toBeTruthy();
  expect(screen.queryByRole('progressbar')).toBeNull();
});

it('APP-FA09 TC4 a scan ignores case and outer spaces', async () => {
  serverAnswers({ receipts: [receiptReply(runningUnloading)] });
  await renderReceive();
  await screen.findByText('74 / 120');
  await scanCode('  r-0005 ');
  expect(await screen.findByText('R-0005')).toBeTruthy();
});

it('APP-FA09 TC4 a scan of a declared package code shows its card with the supplier values', async () => {
  serverAnswers({ receipts: [receiptReply(runningUnloading)] });
  await renderReceive();
  await screen.findByText('74 / 120');
  await scanCode('R-0074');
  expect(await screen.findByText('92.4 M · 31.2 KG · lot L-2292')).toBeTruthy();
  expect(screen.getByText('R-0074')).toBeTruthy();
  expect(scanAccepted).toHaveBeenCalledTimes(1);
  expect(scanRefused).not.toHaveBeenCalled();
});

it("APP-FA09 TC4 a scan of the supplier's package number finds the same package", async () => {
  serverAnswers({ receipts: [receiptReply(runningUnloading)] });
  await renderReceive();
  await screen.findByText('74 / 120');
  await scanCode('SUP-0003');
  expect(await screen.findByText('R-0003')).toBeTruthy();
});

it('APP-FA09 TC4 a scan of a code that is not on the delivery is refused with the code', async () => {
  serverAnswers({ receipts: [receiptReply(runningUnloading)] });
  await renderReceive();
  await screen.findByText('74 / 120');
  await scanCode('X-9999');
  expect(
    await screen.findByText(translate('floor.receive.notOnDelivery', { code: 'X-9999' })),
  ).toBeTruthy();
  expect(scanRefused).toHaveBeenCalledTimes(1);
  expect(scanAccepted).not.toHaveBeenCalled();
});

it('APP-FA09 TC4 a refused scan is replaced by the card of the next scan that finds a package', async () => {
  serverAnswers({ receipts: [receiptReply(runningUnloading)] });
  await renderReceive();
  await screen.findByText('74 / 120');
  await scanCode('X-9999');
  await screen.findByText(translate('floor.receive.notOnDelivery', { code: 'X-9999' }));
  await scanCode('R-0001');
  expect(await screen.findByText('R-0001')).toBeTruthy();
  expect(
    screen.queryByText(translate('floor.receive.notOnDelivery', { code: 'X-9999' })),
  ).toBeNull();
});

it('#988 TC3 the variance card has its own title and a reason, and its review line is not the title', async () => {
  serverAnswers({ receipts: [receiptReply(runningUnloading)] });
  await renderReceive();
  await screen.findByText('74 / 120');
  expect(screen.getByText(translate('floor.receive.varianceTitle'))).toBeTruthy();
  expect(screen.getByText(translate('floor.receive.goesToReview'))).toBeTruthy();
  expect(screen.getByText(translate('floor.receive.off.varianceRule'))).toBeTruthy();
});

it('APP-FA09 TC5 each turned-off element says why and cannot be pressed', async () => {
  serverAnswers({ receipts: [receiptReply(runningUnloading)] });
  await renderReceive();
  await screen.findByText('74 / 120');
  // The pack does not say what its types hold: the pallet row and Close pallet say so; Flag issue has its own reason.
  expect(reasonsOf('floor.receive.off.hostSilent')).toHaveLength(2);
  expect(reasonsOf('floor.receive.off.flag')).toHaveLength(1);
  expect(screen.getByText(translate('floor.receive.off.varianceRule'))).toBeTruthy();
  expect(screen.getByText(translate('floor.receive.off.sampling'))).toBeTruthy();
  for (const key of ['floor.receive.flagIssue', 'floor.receive.closePallet'] as const) {
    expect(stateOf(key)).toMatchObject({ disabled: true });
  }
});

it('APP-FA09 TC5 with recording off a scanned package shows its values and no pallet result', async () => {
  serverAnswers({ receipts: [receiptReply(runningUnloading)] });
  await renderReceive();
  await screen.findByText('74 / 120');
  await scanCode('R-0074');
  await screen.findByText('92.4 M · 31.2 KG · lot L-2292');
  expect(
    screen.queryByText(translate('floor.receive.toPallet', { code: 'R-0074', pallet: 'PAL-1' })),
  ).toBeNull();
  expect(reasonsOf('floor.receive.off.hostSilent')).toHaveLength(2);
});
