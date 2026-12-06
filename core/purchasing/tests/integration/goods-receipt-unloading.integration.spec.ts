import { eq } from 'drizzle-orm';
import { purchasingCommandErrors } from '@loomtiq/contracts';
import { uuidv7 } from '@loomtiq/db';
import { executeCommand, WriteErrorCode } from '@loomtiq/write';
import {
  confirmGoodsReceiptCommand,
  discardGoodsReceiptDraftCommand,
  recordUnloadingCommand,
  saveGoodsReceiptDraftCommand,
} from '../../index';
import { readGoodsReceipt } from '../../application/read-goods-receipt';
import { goodsReceiptUnloadingEvent } from '../../infra/schema';
import {
  callerWith,
  createSeries,
  database,
  Directory,
  home,
  optionsFor,
  readAs,
  readerFor,
} from './command-fixture';
import { FakeInventory } from './fake-inventory';
import { insertUnloadingEvent, writerAt } from './purchasing-fixtures';
import { draftBody, placeOrder, type Parties } from './receiving-fixture';

const directory = new Directory();
const parties: Parties = {
  supplierId: directory.add('SUP-1'),
  itemId: directory.add('ITEM-1'),
  locationId: directory.add('RECV-1'),
};

async function saveDraft(): Promise<string> {
  const at = home();
  const saved = await executeCommand(
    await callerWith(at.user),
    saveGoodsReceiptDraftCommand(optionsFor(at, directory)),
    draftBody(parties, await placeOrder(directory, parties)),
  );
  return saved.data.goodsReceiptId;
}

async function record(
  goodsReceiptId: string,
  action: string,
  extras: { reason?: string; commandId?: string } = {},
) {
  const at = home();
  return executeCommand(
    await callerWith(at.user),
    recordUnloadingCommand(optionsFor(at, directory)),
    {
      commandId: extras.commandId ?? uuidv7(),
      businessDate: '2026-12-02',
      goodsReceiptId,
      action,
      reason: extras.reason ?? null,
    },
  );
}

async function confirm(goodsReceiptId: string) {
  const at = home();
  return executeCommand(
    await callerWith(at.user),
    confirmGoodsReceiptCommand(optionsFor(at, directory, { inventory: new FakeInventory() })),
    { commandId: uuidv7(), businessDate: '2026-12-02', goodsReceiptId, expectedVersion: 1 },
  );
}

function storedEvents(goodsReceiptId: string) {
  return readAs(home().user, (tx) =>
    tx
      .select()
      .from(goodsReceiptUnloadingEvent)
      .where(eq(goodsReceiptUnloadingEvent.goodsReceiptId, goodsReceiptId)),
  );
}

describe('purchasing unloading timer', () => {
  beforeEach(async () => {
    await database.reset();
    await createSeries(home());
  });

  it('#65 TC2 stores start, pause with a reason, resume and complete, and reads them back in order', async () => {
    const id = await saveDraft();
    await record(id, 'start');
    await record(id, 'pause', { reason: 'Forklift broke down' });
    await record(id, 'resume');
    const completed = await record(id, 'complete');
    expect(completed.data).toMatchObject({ goodsReceiptId: id, state: 'completed' });

    const detail = await readGoodsReceipt(readerFor(home().user, directory), id);
    expect(detail.unloading.events.map((event) => [event.action, event.reason])).toEqual([
      ['start', null],
      ['pause', 'Forklift broke down'],
      ['resume', null],
      ['complete', null],
    ]);
    expect(detail.unloading).toMatchObject({ state: 'completed', runningSince: null });
    expect(detail.unloading.events[0]?.by).toEqual({ id: home().user.id, name: home().user.email });
  });

  it('#65 TC2 reports worked seconds without the paused time', async () => {
    const id = await saveDraft();
    const writer = writerAt(home().tenant, 0);
    const at = (minutes: number) => new Date(Date.UTC(2026, 11, 1, 8, minutes));
    await readAs(home().user, async (tx) => {
      for (const [action, minutes, reason] of [
        ['start', 0, null],
        ['pause', 10, 'Tea'],
        ['resume', 30, null],
        ['complete', 40, null],
      ] as const) {
        await insertUnloadingEvent(tx, writer, {
          goodsReceiptId: id,
          action,
          at: at(minutes),
          reason,
        });
      }
    });
    const detail = await readGoodsReceipt(readerFor(home().user, directory), id);
    expect(detail.unloading.workedSeconds).toBe(1200);
  });

  it('#65 TC2 refuses an action that does not fit the state, and a pause without a reason', async () => {
    const id = await saveDraft();
    await expect(record(id, 'pause', { reason: 'Tea' })).rejects.toMatchObject({
      fields: [{ field: 'action', message: purchasingCommandErrors.unloadingNotAllowed.message }],
    });
    await record(id, 'start');
    await expect(record(id, 'start')).rejects.toMatchObject({ code: WriteErrorCode.invalid });
    await expect(record(id, 'pause')).rejects.toMatchObject({ code: WriteErrorCode.invalid });
    expect(await storedEvents(id)).toHaveLength(1);
  });

  it('#65 TC3 refuses every action on a confirmed receipt', async () => {
    const id = await saveDraft();
    await confirm(id);
    for (const action of ['start', 'pause', 'resume', 'complete']) {
      await expect(
        record(id, action, action === 'pause' ? { reason: 'Tea' } : {}),
      ).rejects.toMatchObject({ code: WriteErrorCode.invalid });
    }
    expect(await storedEvents(id)).toHaveLength(0);
  });

  it('#65 TC3 refuses every action on a discarded receipt', async () => {
    const id = await saveDraft();
    const at = home();
    await executeCommand(
      await callerWith(at.user),
      discardGoodsReceiptDraftCommand(optionsFor(at, directory)),
      {
        commandId: uuidv7(),
        businessDate: '2026-12-02',
        goodsReceiptId: id,
        expectedVersion: 1,
        reason: 'Wrong supplier',
      },
    );
    for (const action of ['start', 'pause', 'resume', 'complete']) {
      await expect(
        record(id, action, action === 'pause' ? { reason: 'Tea' } : {}),
      ).rejects.toMatchObject({ code: WriteErrorCode.invalid });
    }
    expect(await storedEvents(id)).toHaveLength(0);
  });

  it('#65 TC4 stores one event when the same command id arrives twice', async () => {
    const id = await saveDraft();
    const commandId = uuidv7();
    const first = await record(id, 'start', { commandId });
    const again = await record(id, 'start', { commandId });
    expect(again.data).toEqual(first.data);
    expect(await storedEvents(id)).toHaveLength(1);
  });

  it('#65 TC5 refuses to confirm while the timer is running or paused', async () => {
    const id = await saveDraft();
    await record(id, 'start');
    await expect(confirm(id)).rejects.toMatchObject({
      fields: [{ field: 'unloading', message: purchasingCommandErrors.unloadingStillOpen.message }],
    });
    await record(id, 'pause', { reason: 'Tea' });
    await expect(confirm(id)).rejects.toMatchObject({ code: WriteErrorCode.invalid });
  });

  it('#65 TC5 confirms after the timer is completed and when it never started', async () => {
    const timed = await saveDraft();
    await record(timed, 'start');
    await record(timed, 'complete');
    await expect(confirm(timed)).resolves.toMatchObject({ ['data']: { status: 'confirmed' } });
    const untimed = await saveDraft();
    await expect(confirm(untimed)).resolves.toMatchObject({ ['data']: { status: 'confirmed' } });
  });
});
