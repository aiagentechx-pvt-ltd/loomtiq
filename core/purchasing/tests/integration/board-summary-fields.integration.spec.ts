import { eq } from 'drizzle-orm';
import { uuidv7 } from '@loomtiq/db';
import { withScopedTransaction } from '@loomtiq/tenancy';
import { countingDatabase, type CountingDatabase } from '@loomtiq/testing';
import { executeCommand } from '@loomtiq/write';
import {
  confirmGoodsReceiptCommand,
  discardGoodsReceiptDraftCommand,
  recordUnloadingCommand,
  saveGoodsReceiptDraftCommand,
} from '../../index';
import { readInboundBoard } from '../../application/read-board';
import { readInboundSummary } from '../../application/read-board-summary';
import type { PurchasingReadCaller } from '../../application/read-support';
import { goodsReceipt } from '../../infra/schema';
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
  countedLines,
  draftBody,
  ORDERED_QUANTITIES,
  placeOrder,
  submitExpected,
  type Parties,
} from './receiving-fixture';

const BUSINESS_DATE = '2026-12-10';
const OVERDUE_DATE = '2026-12-01';
const LATER_DATE = '2026-12-20';
const JUST_OUTSIDE_WINDOW_DATE = '2026-12-17';
const NOW = new Date('2026-12-10T12:00:00Z');
const MILLISECONDS_PER_MINUTE = 60_000;
const POOL_SIZE = 2;
const SMALL_SET = 5;
// The issue's 5 versus 50 receipts; the planner kept these sizes.
const LARGE_SET = 50;
const BOARD_PAGE_SIZE = 2;
const ACTIVE_STAGES = ['expected', 'unloading', 'in_review'];
const directory = new Directory();
const parties: Parties = {
  supplierId: directory.add('SUP-1'),
  itemId: directory.add('ITEM-1'),
  locationId: directory.add('RECV-1'),
};

const onBusinessDate = () => Promise.resolve(BUSINESS_DATE);

function readerAt(now: Date | null, user = home().user): PurchasingReadCaller {
  const base = readerFor(user, directory, onBusinessDate);
  return now ? { ...base, now: () => now } : base;
}

function discrepancy() {
  return {
    kind: 'short',
    quantity: { value: '1', unit: 'EA' },
    reasonCode: 'count',
    disposition: 'accept',
    note: null,
    photoFileIds: [],
  };
}

/** Saves a draft goods receipt; `overrides` name the expected receipt, or the draft to re-save. */
async function saveDraft(lineIds: string[], overrides: object, discrepancies = 0) {
  const at = home();
  const lines = countedLines(parties, lineIds, ORDERED_QUANTITIES).map((line, index) => ({
    ...line,
    discrepancies: index === 0 ? Array.from({ length: discrepancies }, discrepancy) : [],
  }));
  const saved = await executeCommand(
    await callerWith(at.user),
    saveGoodsReceiptDraftCommand(optionsFor(at, directory)),
    draftBody(parties, lineIds, { lines, ...overrides }),
  );
  return saved.data.goodsReceiptId;
}

/** Submits an expected receipt and saves a draft over it, with this many discrepancies. */
async function receiving(lineIds: string[], arrival = BUSINESS_DATE, discrepancies = 0) {
  const expectedReceiptId = await submitExpected(directory, parties, { lineIds, arrival });
  const goodsReceiptId = await saveDraft(lineIds, { expectedReceiptId }, discrepancies);
  return { expectedReceiptId, goodsReceiptId };
}

async function record(goodsReceiptId: string, action: string) {
  const at = home();
  await executeCommand(
    await callerWith(at.user),
    recordUnloadingCommand(optionsFor(at, directory)),
    { commandId: uuidv7(), goodsReceiptId, action, reason: null },
  );
}

async function finishUnloading(goodsReceiptId: string) {
  await record(goodsReceiptId, 'start');
  await record(goodsReceiptId, 'complete');
}

/**
 * A draft that counts exactly what its expected receipt declares, so it can be confirmed with no
 * discrepancy. It uses its own order lines, as the declared quantities fill them.
 */
async function receivingInFull(arrival = BUSINESS_DATE) {
  const ownLineIds = await placeOrder(directory, parties);
  const expectedReceiptId = await submitExpected(directory, parties, {
    lineIds: ownLineIds,
    arrival,
    quantities: ORDERED_QUANTITIES,
  });
  const goodsReceiptId = await saveDraft(ownLineIds, { expectedReceiptId });
  return { expectedReceiptId, goodsReceiptId };
}

async function confirmDraft(goodsReceiptId: string) {
  const at = home();
  await executeCommand(
    await callerWith(at.user),
    confirmGoodsReceiptCommand(optionsFor(at, directory, { inventory: new FakeInventory() })),
    { commandId: uuidv7(), businessDate: BUSINESS_DATE, goodsReceiptId, expectedVersion: 1 },
  );
}

/** Moves the start of a draft to a known instant. */
async function startedMinutesBefore(goodsReceiptId: string, minutes: number, now = NOW) {
  await readAs(home().user, (tx) =>
    tx
      .update(goodsReceipt)
      .set({ startedAt: new Date(now.getTime() - minutes * MILLISECONDS_PER_MINUTE) })
      .where(eq(goodsReceipt.id, goodsReceiptId)),
  );
}

async function tabRowCount(query: object): Promise<number> {
  let count = 0;
  let pageToken: string | undefined;
  do {
    const page = await readInboundBoard(readerAt(null), {
      stages: ACTIVE_STAGES,
      pageSize: BOARD_PAGE_SIZE,
      ...query,
      ...(pageToken ? { pageToken } : {}),
    });
    count += page.rows.length;
    pageToken = page.nextPageToken ?? undefined;
  } while (pageToken);
  return count;
}

describe('inbound summary fields', () => {
  beforeEach(async () => {
    await database.reset();
    await createSeries(home());
  });

  it('#744 TC1 leaves the existing tiles unchanged', async () => {
    const lineIds = await placeOrder(directory, parties);
    await submitExpected(directory, parties, { lineIds, arrival: BUSINESS_DATE });
    await submitExpected(directory, parties, { lineIds, arrival: OVERDUE_DATE });
    await submitExpected(directory, parties, { lineIds, arrival: OVERDUE_DATE });
    await receiving(lineIds, OVERDUE_DATE);
    const inReview = await receiving(lineIds, OVERDUE_DATE);
    await finishUnloading(inReview.goodsReceiptId);

    const summary = await readInboundSummary(readerAt(null));

    expect(summary).toMatchObject({
      businessDate: BUSINESS_DATE,
      expectedToday: 1,
      overdue: 2,
      unloading: 1,
    });
  });

  it('#744 TC2 counts live drafts, unloading and in review, and never expected, confirmed or discarded ones', async () => {
    const lineIds = await placeOrder(directory, parties);
    await submitExpected(directory, parties, { lineIds, arrival: BUSINESS_DATE });
    await receiving(lineIds);
    const inReview = await receiving(lineIds);
    await finishUnloading(inReview.goodsReceiptId);
    const discarded = await receiving(lineIds);
    const at = home();
    await executeCommand(
      await callerWith(at.user),
      discardGoodsReceiptDraftCommand(optionsFor(at, directory)),
      {
        commandId: uuidv7(),
        businessDate: BUSINESS_DATE,
        goodsReceiptId: discarded.goodsReceiptId,
        expectedVersion: 1,
        reason: 'Counted at the wrong dock.',
      },
    );
    const confirmed = await receivingInFull();
    await confirmDraft(confirmed.goodsReceiptId);

    const summary = await readInboundSummary(readerAt(null));

    expect(summary.openGoodsReceipts).toBe(2);
  });

  it('#744 TC3 counts drafts with a discrepancy once each, by their newest draft', async () => {
    const lineIds = await placeOrder(directory, parties);
    await receiving(lineIds, BUSINESS_DATE, 3);
    const inReview = await receiving(lineIds, BUSINESS_DATE, 1);
    await finishUnloading(inReview.goodsReceiptId);
    await receiving(lineIds);
    const superseded = await receiving(lineIds, BUSINESS_DATE, 2);
    const newerId = await saveDraft(lineIds, {});
    await saveDraft(
      lineIds,
      {
        goodsReceiptId: newerId,
        expectedVersion: 1,
        expectedReceiptId: superseded.expectedReceiptId,
      },
      0,
    );

    const summary = await readInboundSummary(readerAt(null));

    expect(summary).toMatchObject({ openGoodsReceipts: 4, openWithDiscrepancies: 2 });
  });

  it('#744 TC4 averages the minutes of the drafts still unloading, and is null with none or with no clock', async () => {
    const lineIds = await placeOrder(directory, parties);
    expect((await readInboundSummary(readerAt(NOW))).unloadingAverageMinutes).toBeNull();

    const first = await receiving(lineIds);
    const second = await receiving(lineIds);
    const inReview = await receiving(lineIds);
    await finishUnloading(inReview.goodsReceiptId);
    await startedMinutesBefore(first.goodsReceiptId, 10);
    await startedMinutesBefore(second.goodsReceiptId, 31);
    await startedMinutesBefore(inReview.goodsReceiptId, 500);
    const newestId = await saveDraft(lineIds, {});
    await saveDraft(lineIds, {
      goodsReceiptId: newestId,
      expectedVersion: 1,
      expectedReceiptId: first.expectedReceiptId,
    });
    await startedMinutesBefore(newestId, 10);
    await startedMinutesBefore(first.goodsReceiptId, 100);

    expect((await readInboundSummary(readerAt(NOW))).unloadingAverageMinutes).toBe(20);
    expect((await readInboundSummary(readerAt(null))).unloadingAverageMinutes).toBeNull();
  });

  it('#744 TC4 counts a start after the clock as zero minutes without pulling the others down', async () => {
    const lineIds = await placeOrder(directory, parties);
    const ahead = await receiving(lineIds);
    const behind = await receiving(lineIds);
    await startedMinutesBefore(ahead.goodsReceiptId, -5);
    await startedMinutesBefore(behind.goodsReceiptId, 40);

    const summary = await readInboundSummary(readerAt(NOW));

    expect(summary.unloadingAverageMinutes).toBe(20);
  });

  it('#744 TC5 gives tab totals equal to the unfiltered row counts of the board', async () => {
    const lineIds = await placeOrder(directory, parties);
    await submitExpected(directory, parties, { lineIds, arrival: BUSINESS_DATE });
    await submitExpected(directory, parties, { lineIds, arrival: OVERDUE_DATE });
    await submitExpected(directory, parties, { lineIds, arrival: LATER_DATE });
    await submitExpected(directory, parties, { lineIds, arrival: '2026-12-16' });
    await receiving(lineIds, BUSINESS_DATE);
    await receiving(lineIds, OVERDUE_DATE);
    const inReview = await receiving(lineIds, '2026-12-12');
    await finishUnloading(inReview.goodsReceiptId);
    await submitExpected(directory, parties, { lineIds, arrival: JUST_OUTSIDE_WINDOW_DATE });
    const confirmed = await receivingInFull();
    await confirmDraft(confirmed.goodsReceiptId);

    const summary = await readInboundSummary(readerAt(null));

    expect(summary.activeTotal).toBe(await tabRowCount({}));
    expect(summary.nextSevenDaysTotal).toBe(await tabRowCount({ arrivalWindow: 'next_7_days' }));
    expect(summary).toMatchObject({ activeTotal: 8, nextSevenDaysTotal: 4 });
  });

  it('#744 TC6 counts only the branches and the tenant of the caller', async () => {
    const lineIds = await placeOrder(directory, parties);
    const drafted = await receiving(lineIds, BUSINESS_DATE, 1);
    await startedMinutesBefore(drafted.goodsReceiptId, 10);
    const empty = {
      businessDate: BUSINESS_DATE,
      expectedToday: 0,
      overdue: 0,
      unloading: 0,
      openGoodsReceipts: 0,
      openWithDiscrepancies: 0,
      unloadingAverageMinutes: null,
      activeTotal: 0,
      nextSevenDaysTotal: 0,
    };

    expect(await readInboundSummary(readerAt(NOW))).toMatchObject({
      openGoodsReceipts: 1,
      openWithDiscrepancies: 1,
      unloadingAverageMinutes: 10,
    });
    const elsewhere = home().tenant.users.branch[1];
    const otherTenant = database.fixture.tenants[1]?.users.corporate;
    if (!elsewhere || !otherTenant) {
      throw new Error('the fixture needs a second branch user and a second tenant');
    }
    for (const user of [elsewhere, otherTenant]) {
      expect(await readInboundSummary(readerAt(NOW, user))).toEqual(empty);
    }
  });

  describe('statements', () => {
    let counting: CountingDatabase;

    beforeEach(() => {
      counting = countingDatabase(database.appUrl, POOL_SIZE);
    });

    afterEach(async () => {
      await counting.end();
    });

    async function statementsToRead(): Promise<number> {
      const caller = { ...readerAt(NOW), db: counting.db };
      counting.reset();
      await readInboundSummary(caller);
      return counting.statements();
    }

    it('#744 TC7 reads the summary in the same number of statements for 5 and for 50 receipts', async () => {
      const lineIds = await placeOrder(directory, parties);
      const addReceipts = async (howMany: number) => {
        for (let index = 0; index < howMany; index += 1) {
          const drafted = await receiving(lineIds, BUSINESS_DATE, index % 2);
          if (index % 3 === 0) {
            await finishUnloading(drafted.goodsReceiptId);
          }
        }
      };
      const caller = { ...readerAt(NOW), db: counting.db };
      counting.reset();
      await withScopedTransaction(counting.db, caller.auth, caller.resolver, () =>
        Promise.resolve(),
      );
      const scopeStatements = counting.statements();

      await addReceipts(SMALL_SET);
      const small = await statementsToRead();
      await addReceipts(LARGE_SET - SMALL_SET);
      const large = await statementsToRead();

      expect(small).toBe(scopeStatements + 2);
      expect(large).toBe(small);
    });
  });
});
