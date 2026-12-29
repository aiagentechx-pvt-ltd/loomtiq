import { or } from 'drizzle-orm';
import { uuidv7 } from '@loomtiq/db';
import { executeCommand } from '@loomtiq/write';
import {
  confirmGoodsReceiptCommand,
  recordUnloadingCommand,
  saveGoodsReceiptDraftCommand,
} from '../../index';
import { readInboundBoard } from '../../application/read-board';
import { readInboundSummary } from '../../application/read-board-summary';
import { stageCondition } from '../../infra/read-stage-queries';
import { expectedReceipt } from '../../infra/schema';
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
import {
  draftBody,
  linkSecondDraft,
  ORDERED_QUANTITIES,
  placeOrder,
  submitExpected,
  type Parties,
} from './receiving-fixture';

const BUSINESS_DATE = '2026-12-10';
const PAUSE_REASON = 'Waiting for a forklift.';
const directory = new Directory();
const parties: Parties = {
  supplierId: directory.add('SUP-1'),
  itemId: directory.add('ITEM-1'),
  locationId: directory.add('RECV-1'),
};

const onBusinessDate = () => Promise.resolve(BUSINESS_DATE);

async function board(query: object, user = home().user) {
  return readInboundBoard(readerFor(user, directory, onBusinessDate), query);
}

async function idsOf(query: object, user = home().user) {
  return (await board(query, user)).rows.map((row) => row.expectedReceiptId);
}

/** Saves a draft goods receipt; `overrides` name the expected receipt. */
async function saveDraft(lineIds: string[], overrides: object) {
  const at = home();
  const saved = await executeCommand(
    await callerWith(at.user),
    saveGoodsReceiptDraftCommand(optionsFor(at, directory)),
    draftBody(parties, lineIds, overrides),
  );
  return saved.data.goodsReceiptId;
}

/** Submits an expected receipt and saves a draft goods receipt over it. */
async function receiving(lineIds: string[], quantities?: typeof ORDERED_QUANTITIES) {
  const expectedReceiptId = await submitExpected(directory, parties, {
    lineIds,
    arrival: BUSINESS_DATE,
    ...(quantities ? { quantities } : {}),
  });
  const goodsReceiptId = await saveDraft(lineIds, { expectedReceiptId });
  return { expectedReceiptId, goodsReceiptId };
}

async function record(goodsReceiptId: string, action: string) {
  const at = home();
  await executeCommand(
    await callerWith(at.user),
    recordUnloadingCommand(optionsFor(at, directory)),
    {
      commandId: uuidv7(),
      goodsReceiptId,
      action,
      reason: action === 'pause' ? PAUSE_REASON : null,
    },
  );
}

async function stageOf(expectedReceiptId: string) {
  const rows = (await board({})).rows;
  return rows.find((row) => row.expectedReceiptId === expectedReceiptId)?.stage;
}

describe('inbound board in-review stage', () => {
  beforeEach(async () => {
    await database.reset();
    await createSeries(home());
  });

  it('#743 TC1 shows a draft whose unloading is complete as in_review', async () => {
    const lineIds = await placeOrder(directory, parties);
    const done = await receiving(lineIds);
    await record(done.goodsReceiptId, 'start');
    await record(done.goodsReceiptId, 'pause');
    await record(done.goodsReceiptId, 'resume');
    await record(done.goodsReceiptId, 'complete');

    expect(await stageOf(done.expectedReceiptId)).toBe('in_review');
  });

  it('#743 TC2 shows a draft with no events, a running timer or a paused timer as unloading', async () => {
    const lineIds = await placeOrder(directory, parties);
    const untouched = await receiving(lineIds);
    const running = await receiving(lineIds);
    const paused = await receiving(lineIds);
    await record(running.goodsReceiptId, 'start');
    await record(paused.goodsReceiptId, 'start');
    await record(paused.goodsReceiptId, 'pause');

    for (const { expectedReceiptId } of [untouched, running, paused]) {
      expect(await stageOf(expectedReceiptId)).toBe('unloading');
    }
  });

  it('#2083 TC3 answers no rows for a stage it does not know', async () => {
    await receiving(await placeOrder(directory, parties));

    // `or` drops an undefined condition, as the board's stage filter does.
    const rows = await readAs(home().user, (tx) =>
      tx
        .select({ id: expectedReceipt.id })
        .from(expectedReceipt)
        .where(or(stageCondition(tx, 'later_stage'))),
    );
    expect(rows).toEqual([]);
  });

  it('#743 TC3 filters by stage both ways and shows another tenant nothing', async () => {
    const lineIds = await placeOrder(directory, parties);
    const unloading = await receiving(lineIds);
    const inReview = await receiving(lineIds);
    await record(unloading.goodsReceiptId, 'start');
    await record(inReview.goodsReceiptId, 'start');
    await record(inReview.goodsReceiptId, 'complete');
    const otherTenant = database.fixture.tenants[1]?.users.corporate;
    if (!otherTenant) {
      throw new Error('the fixture needs a second tenant');
    }

    expect(await idsOf({ stages: ['in_review'] })).toEqual([inReview.expectedReceiptId]);
    expect(await idsOf({ stage: 'unloading' })).toEqual([unloading.expectedReceiptId]);
    expect(await idsOf({ stages: ['unloading', 'in_review'] })).toHaveLength(2);
    expect(await idsOf({ stages: ['in_review'] }, otherTenant)).toEqual([]);
    expect(await idsOf({ stages: ['unloading'] }, otherTenant)).toEqual([]);
  });

  it('#743 TC4 leaves in-review drafts out of the unloading tile', async () => {
    const lineIds = await placeOrder(directory, parties);
    const unloading = await receiving(lineIds);
    const inReview = await receiving(lineIds);
    await record(unloading.goodsReceiptId, 'start');
    await record(inReview.goodsReceiptId, 'start');
    await record(inReview.goodsReceiptId, 'complete');

    const summary = await readInboundSummary(readerFor(home().user, directory, onBusinessDate));

    expect(summary.unloading).toBe(1);
  });

  it('#743 TC5 keeps a confirmed receipt confirmed after its unloading was completed', async () => {
    const lineIds = await placeOrder(directory, parties);
    const done = await receiving(lineIds, ORDERED_QUANTITIES);
    await record(done.goodsReceiptId, 'start');
    await record(done.goodsReceiptId, 'complete');
    const at = home();
    await executeCommand(
      await callerWith(at.user),
      confirmGoodsReceiptCommand(optionsFor(at, directory, { inventory: new FakeInventory() })),
      {
        commandId: uuidv7(),
        businessDate: BUSINESS_DATE,
        goodsReceiptId: done.goodsReceiptId,
        expectedVersion: 1,
      },
    );

    const newer = await saveDraft(lineIds, {});
    await linkSecondDraft(newer, done.expectedReceiptId);
    expect(await stageOf(done.expectedReceiptId)).toBe('confirmed');
    expect(await idsOf({ stages: ['unloading'] })).toEqual([]);
    await record(newer, 'start');
    await record(newer, 'complete');

    expect(await stageOf(done.expectedReceiptId)).toBe('confirmed');
    expect(await idsOf({ stages: ['in_review'] })).toEqual([]);
    expect(await idsOf({ stages: ['confirmed'] })).toEqual([done.expectedReceiptId]);
  });

  it('#743 TC6 lets the newest of two live drafts decide the stage, in the column, the filters and the tile', async () => {
    const lineIds = await placeOrder(directory, parties);
    const older = await receiving(lineIds);
    await record(older.goodsReceiptId, 'start');
    await record(older.goodsReceiptId, 'complete');
    const newerId = await saveDraft(lineIds, {});
    await linkSecondDraft(newerId, older.expectedReceiptId);

    expect(await stageOf(older.expectedReceiptId)).toBe('unloading');
    expect(await idsOf({ stages: ['in_review'] })).toEqual([]);
    expect(await idsOf({ stages: ['unloading'] })).toEqual([older.expectedReceiptId]);
    const summary = await readInboundSummary(readerFor(home().user, directory, onBusinessDate));
    expect(summary.unloading).toBe(1);
  });
});
