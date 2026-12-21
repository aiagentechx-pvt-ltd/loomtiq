import { screen, waitFor } from '@testing-library/react-native';
import { translate } from '@loomtiq/i18n';
import { postsTo, reply, scanCode } from '../testing/field-app-frame';
import {
  RECEIPT_ID,
  pausedUnloading,
  packagesOf,
  palletTypes,
  press,
  receiptReply,
  renderReceive,
  runningUnloading,
  serverAnswers,
  unloadingResult,
} from './receive-test-kit';

jest.mock('@loomtiq/mobile-kit/device', () => jest.requireActual('../testing/device-mock'));

/** `declared` rolls; the first `untracked` of them are of an item that is not kept in handling units. */
const rollsWithUntracked = (declared: number, untracked: number) => {
  const rolls = packagesOf(declared);
  return reply({
    ...rolls,
    rows: rolls.rows.map((row, index) => ({ ...row, keptInUnits: index >= untracked })),
  });
};

const firstRollNotKept = () => rollsWithUntracked(3, 1);

const reasonBeforeScan = (names: string) => translate('floor.receive.notKeptInUnits', { names });

describe('a delivery with a package whose item is not kept in handling units', () => {
  it('#966 TC4 shows the reason before the first scan, and nothing when every item is kept', async () => {
    serverAnswers({
      receipts: [receiptReply(runningUnloading)],
      types: () => reply(palletTypes),
      packages: firstRollNotKept,
    });
    await renderReceive();
    expect(await screen.findByText(reasonBeforeScan('SUP-0001'))).toBeTruthy();
  });

  it('#966 TC4 names three packages by their labels and counts the rest', async () => {
    serverAnswers({
      receipts: [receiptReply(runningUnloading)],
      types: () => reply(palletTypes),
      packages: () => rollsWithUntracked(6, 5),
    });
    await renderReceive();
    const more = translate('floor.receive.notKeptMore', { count: 2 });
    expect(
      await screen.findByText(reasonBeforeScan(`SUP-0001, SUP-0002, SUP-0003 ${more}`)),
    ).toBeTruthy();
  });

  it('#966 TC4 counts only the packages kept in handling units against what was received', async () => {
    serverAnswers({
      receipts: [receiptReply(runningUnloading)],
      types: () => reply(palletTypes),
      packages: () => rollsWithUntracked(3, 1),
    });
    await renderReceive();
    expect(await screen.findByText('74 / 2')).toBeTruthy();
  });

  it('#966 TC4 drops the reason once a supervisor has turned tracking on and the delivery is read again', async () => {
    let reads = 0;
    serverAnswers({
      receipts: [receiptReply(runningUnloading), receiptReply(pausedUnloading)],
      types: () => reply(palletTypes),
      packages: () => {
        reads += 1;
        return reads === 1 ? rollsWithUntracked(3, 1) : reply(packagesOf(3));
      },
      posts: [() => reply(unloadingResult('paused'))],
    });
    await renderReceive();
    await screen.findByText(reasonBeforeScan('SUP-0001'));

    await press('floor.receive.pause');
    await press('floor.receive.pauseReason.break');

    await waitFor(() => expect(screen.queryByText(reasonBeforeScan('SUP-0001'))).toBeNull());
    expect(screen.getByText('74 / 3')).toBeTruthy();
  });

  it('#966 TC4 shows no such reason when every item is kept in handling units', async () => {
    serverAnswers({
      receipts: [receiptReply(runningUnloading)],
      types: () => reply(palletTypes),
      packages: () => reply(packagesOf(3)),
    });
    await renderReceive();
    await screen.findByText('74 / 3');
    expect(screen.queryByText(/Packages not kept in handling units/)).toBeNull();
  });

  it('#966 TC4 refuses its scan before anything is sent, and still records the kept ones of the same delivery', async () => {
    const calls = serverAnswers({
      receipts: [receiptReply(runningUnloading)],
      types: () => reply(palletTypes),
      packages: firstRollNotKept,
      posts: [
        () =>
          reply({
            commandId: '0190a3c4-0000-7000-8000-000000000001',
            goodsReceiptId: RECEIPT_ID,
            packageId: packagesOf(3).rows[1]?.packageId,
            unitId: '0190a3c4-0000-7000-8000-0000000c0001',
            code: 'R-0002',
            pallet: { code: 'PAL-1', typeKey: 'pallet', unitCount: 1 },
          }),
      ],
    });
    await renderReceive();
    await waitFor(() =>
      expect(
        screen.queryAllByText(translate('floor.receive.scanPallet'), {
          includeHiddenElements: true,
        })[0],
      ).toBeTruthy(),
    );
    await scanCode('PAL-1');
    await screen.findByText(translate('floor.receive.takeAnother'));

    await scanCode('R-0001');
    expect(
      await screen.findByText(translate('floor.receive.itemNotKept', { code: 'R-0001' })),
    ).toBeTruthy();
    expect(postsTo(calls)).toHaveLength(0);

    await scanCode('R-0002');
    await waitFor(() => expect(postsTo(calls)).toHaveLength(1));
  });
});
