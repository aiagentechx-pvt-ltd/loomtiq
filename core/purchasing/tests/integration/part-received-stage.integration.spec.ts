import { inboundStages, type InboundStage } from '@loomtiq/contracts';
import { uuidv7 } from '@loomtiq/db';
import { executeCommand } from '@loomtiq/write';
import { readInboundBoard } from '../../application/read-board';
import { readInboundSummary } from '../../application/read-board-summary';
import { discardGoodsReceiptDraftCommand, recordUnloadingCommand } from '../../index';
import { callerWith, createSeries, database, home, HOST_BUSINESS_DATE } from './command-fixture';
import {
  boardRowOf,
  confirmCount,
  declareDelivery,
  hostOptions,
  readerAtDesk,
  saveCount,
} from './parts-desk';
import { confirmedBeforeParts, partlyReceived } from './rest-fixture';

async function unload(goodsReceiptId: string) {
  const caller = await callerWith(home().user);
  for (const action of ['start', 'complete']) {
    await executeCommand(caller, recordUnloadingCommand(hostOptions()), {
      commandId: uuidv7(),
      goodsReceiptId,
      action,
      reason: null,
    });
  }
}

/** The stage on the row, after checking that only the filter of that stage lists the delivery. */
async function stageListedAlone(expectedReceiptId: string): Promise<InboundStage | undefined> {
  const stage = (await boardRowOf(expectedReceiptId))?.stage;
  for (const filtered of inboundStages) {
    const { rows } = await readInboundBoard(readerAtDesk(), { stages: [filtered] });
    const isListed = rows.some((row) => row.expectedReceiptId === expectedReceiptId);
    expect(isListed, `listed under ${filtered}`).toBe(filtered === stage);
  }
  return stage;
}

/** A second part of the delivery, still a draft. */
function openRest({ expectedReceiptId, orderLineId }: Awaited<ReturnType<typeof partlyReceived>>) {
  return saveCount(expectedReceiptId, [{ orderLineId, counted: '4' }]);
}

beforeEach(async () => {
  await database.reset();
  await createSeries(home());
});

describe('the stage of a delivery received in parts', () => {
  it('#2104 TC1 and TC8 is part received while something is still expected, and not confirmed', async () => {
    const { expectedReceiptId } = await partlyReceived('82', '4');

    expect(await stageListedAlone(expectedReceiptId)).toBe('part_received');
  });

  it('#2104 TC2 follows the open draft of the next part', async () => {
    const delivery = await partlyReceived('82', '4');
    const draftId = await openRest(delivery);

    expect(await stageListedAlone(delivery.expectedReceiptId)).toBe('unloading');

    await unload(draftId);
    expect(await stageListedAlone(delivery.expectedReceiptId)).toBe('in_review');
  });

  it('#2104 TC3 is confirmed once nothing is still expected', async () => {
    const delivery = await partlyReceived('82', '4');
    await confirmCount(await openRest(delivery));

    expect(await stageListedAlone(delivery.expectedReceiptId)).toBe('confirmed');
  });

  it('#2104 TC4 is confirmed for a delivery confirmed before parts were kept', async () => {
    expect(await stageListedAlone(await confirmedBeforeParts())).toBe('confirmed');
  });

  it('#2104 TC5 is expected when its only goods receipt was discarded', async () => {
    const { expectedReceiptId, orderLineIds } = await declareDelivery(['86']);
    const [orderLineId = ''] = orderLineIds;
    const goodsReceiptId = await saveCount(expectedReceiptId, [{ orderLineId, counted: '86' }]);
    await executeCommand(
      await callerWith(home().user),
      discardGoodsReceiptDraftCommand(hostOptions()),
      {
        commandId: uuidv7(),
        businessDate: HOST_BUSINESS_DATE,
        goodsReceiptId,
        expectedVersion: 1,
        reason: 'Counted at the wrong dock.',
      },
    );

    expect(await stageListedAlone(expectedReceiptId)).toBe('expected');
  });

  it('#2104 TC6 names the newest goods receipt on the row', async () => {
    const delivery = await partlyReceived('80', '6');
    const { expectedReceiptId, orderLineId } = delivery;
    const secondId = await saveCount(expectedReceiptId, [
      { orderLineId, counted: '4', shorts: [{ quantity: '2', disposition: 'keep_open' }] },
    ]);
    await confirmCount(secondId);

    expect(await boardRowOf(expectedReceiptId)).toMatchObject({
      stage: 'part_received',
      goodsReceiptId: secondId,
      goodsReceiptNumber: 'GRN-00002',
    });

    const draftId = await saveCount(expectedReceiptId, [{ orderLineId, counted: '2' }]);
    expect(await boardRowOf(expectedReceiptId)).toMatchObject({
      goodsReceiptId: draftId,
      goodsReceiptNumber: null,
    });
  });

  it('#2104 TC7 counts in the tiles like any delivery that is not finished', async () => {
    await partlyReceived('82', '4');
    await openRest(await partlyReceived('82', '4'));
    await unload(await openRest(await partlyReceived('82', '4')));
    await confirmCount(await openRest(await partlyReceived('82', '4')));

    expect(await readInboundSummary({ ...readerAtDesk(), now: () => new Date() })).toMatchObject({
      unloading: 1,
      unloadingAverageMinutes: 0,
      openGoodsReceipts: 2,
      activeTotal: 3,
    });
  });
});
