import { eq } from 'drizzle-orm';
import { inboundBoardPageSchema, inboundSummarySchema } from '@loomtiq/contracts';
import { executeCommand } from '@loomtiq/write';
import { saveGoodsReceiptDraftCommand } from '../../index';
import { readInboundBoard } from '../../application/read-board';
import { readInboundSummary } from '../../application/read-board-summary';
import * as readQueries from '../../infra/read-queries';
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
import { draftBody, placeOrder, submitExpected, type Parties } from './receiving-fixture';

vi.mock('../../infra/read-queries', async (importOriginal) => {
  const original = await importOriginal<typeof import('../../infra/read-queries')>();
  return {
    ...original,
    findPurchaseOrderNumbers: vi.fn(original.findPurchaseOrderNumbers),
  };
});

const BUSINESS_DATE = '2026-12-10';
const directory = new Directory();
const parties: Parties = {
  supplierId: directory.add('SUP-1'),
  itemId: directory.add('ITEM-1'),
  locationId: directory.add('RECV-1'),
};

const onBusinessDate = () => Promise.resolve(BUSINESS_DATE);

function boardAs(query: object, businessDateOf?: (branchId: string) => Promise<string>) {
  return readInboundBoard(readerFor(home().user, directory, businessDateOf), query);
}

async function idsOf(query: object) {
  const board = await boardAs(query, onBusinessDate);
  return board.rows.map((row) => row.expectedReceiptId);
}

async function saveDraft(lineIds: string[], expectedReceiptId: string) {
  const at = home();
  const saved = await executeCommand(
    await callerWith(at.user),
    saveGoodsReceiptDraftCommand(optionsFor(at, directory)),
    draftBody(parties, lineIds, { expectedReceiptId }),
  );
  return saved.data.goodsReceiptId;
}

/** A field error that says the host gave no business date. */
const noBusinessDate = {
  code: 'WRITE-001',
  fields: [expect.objectContaining({ message: expect.stringMatching(/business date/i) })],
};

describe('purchasing inbound board', () => {
  beforeEach(async () => {
    await database.reset();
    await createSeries(home());
    vi.mocked(readQueries.findPurchaseOrderNumbers).mockClear();
  });

  it('#11 TC1 filters by several stages, still by one stage, and refuses both together', async () => {
    const lineIds = await placeOrder(directory, parties);
    const waiting = await submitExpected(directory, parties, { lineIds, arrival: '2026-12-11' });
    const unloading = await submitExpected(directory, parties, { lineIds, arrival: '2026-12-12' });
    await saveDraft(lineIds, unloading);

    expect(await idsOf({ stages: ['expected', 'unloading'] })).toHaveLength(2);
    expect(await idsOf({ stages: ['unloading'] })).toEqual([unloading]);
    expect(await idsOf({ stages: ['confirmed'] })).toEqual([]);
    expect(await idsOf({ stage: 'expected' })).toEqual([waiting]);
    await expect(boardAs({ stage: 'expected', stages: ['unloading'] })).rejects.toMatchObject({
      code: 'WRITE-001',
      fields: [expect.objectContaining({ field: 'stages' })],
    });
  });

  it('#11 TC2 finds a row by receipt number, purchase order number or supplier document, ignoring case', async () => {
    const lineIds = await placeOrder(directory, parties);
    const withDocument = await submitExpected(directory, parties, {
      lineIds,
      arrival: '2026-12-11',
      supplierDocumentRef: 'INV-778',
    });
    const other = await submitExpected(directory, parties, { lineIds, arrival: '2026-12-12' });

    expect(await idsOf({ search: 'inv-778' })).toEqual([withDocument]);
    expect(await idsOf({ search: 'ER-00002' })).toEqual([other]);
    expect(await idsOf({ search: 'po-00001' })).toHaveLength(2);
    expect(await idsOf({ search: 'no-such-text' })).toEqual([]);
  });

  it('#11 TC3 resolves today, the next seven days and overdue from the business date', async () => {
    const lineIds = await placeOrder(directory, parties);
    const dates = ['2026-12-09', '2026-12-10', '2026-12-16', '2026-12-17'];
    const [yesterday, today, lastDay, afterWindow] = await Promise.all(
      dates.map((arrival) => submitExpected(directory, parties, { lineIds, arrival })),
    );
    const received = await submitExpected(directory, parties, { lineIds, arrival: '2026-12-08' });
    await saveDraft(lineIds, received);

    expect(await idsOf({ arrivalWindow: 'today' })).toEqual([today]);
    const nextSeven = await idsOf({ arrivalWindow: 'next_7_days' });
    expect(nextSeven.sort()).toEqual([today, lastDay].sort());
    expect(nextSeven).not.toContain(afterWindow);
    expect(nextSeven).not.toContain(yesterday);
    expect(await idsOf({ arrivalWindow: 'overdue' })).toEqual([yesterday]);
  });

  it('#11 TC4 refuses a window when the host gives no business date, and works without a window', async () => {
    await expect(boardAs({ arrivalWindow: 'today' })).rejects.toMatchObject(noBusinessDate);
    await expect(boardAs({})).resolves.toMatchObject({ rows: [] });
  });

  it('#11 TC5 lists each purchase order once in line order, and none when there are no lines', async () => {
    const first = await placeOrder(directory, parties);
    const second = await placeOrder(directory, parties);
    const both = await submitExpected(directory, parties, {
      lineIds: [first[0] ?? '', second[1] ?? ''],
      arrival: '2026-12-11',
    });
    const one = await submitExpected(directory, parties, { lineIds: first, arrival: '2026-12-12' });

    const board = await boardAs({}, onBusinessDate);
    const numbers = new Map(board.rows.map((row) => [row.expectedReceiptId, row]));
    expect(numbers.get(both)?.purchaseOrderNumbers).toEqual(['PO-00001', 'PO-00002']);
    expect(numbers.get(one)?.purchaseOrderNumbers).toEqual(['PO-00001']);
  });

  it('#11 TC6 gives no package counts, and the start of the newest receiving as an instant', async () => {
    const lineIds = await placeOrder(directory, parties);
    const waiting = await submitExpected(directory, parties, { lineIds, arrival: '2026-12-11' });
    const unloading = await submitExpected(directory, parties, { lineIds, arrival: '2026-12-12' });
    const goodsReceiptId = await saveDraft(lineIds, unloading);
    const [stored] = await readAs(home().user, (tx) =>
      tx.select().from(goodsReceipt).where(eq(goodsReceipt.id, goodsReceiptId)),
    );

    const board = await boardAs({}, onBusinessDate);
    const rows = new Map(board.rows.map((row) => [row.expectedReceiptId, row]));
    expect(board.rows.every((row) => row.packageCounts.length === 0)).toBe(true);
    expect(rows.get(waiting)?.receivingStartedAt).toBeNull();
    expect(rows.get(unloading)?.receivingStartedAt).toBe(stored?.startedAt.toISOString());
    expect(rows.get(unloading)?.expectedArrivalDate).toBe('2026-12-12');
  });

  it('#11 TC7 marks late only an expected receipt dated before the business date', async () => {
    const lineIds = await placeOrder(directory, parties);
    const late = await submitExpected(directory, parties, { lineIds, arrival: '2026-12-09' });
    const onTime = await submitExpected(directory, parties, { lineIds, arrival: BUSINESS_DATE });
    const started = await submitExpected(directory, parties, { lineIds, arrival: '2026-12-08' });
    await saveDraft(lineIds, started);

    const board = await boardAs({}, onBusinessDate);
    const lateByReceipt = new Map(board.rows.map((row) => [row.expectedReceiptId, row.isLate]));
    expect(lateByReceipt.get(late)).toBe(true);
    expect(lateByReceipt.get(onTime)).toBe(false);
    expect(lateByReceipt.get(started)).toBe(false);
  });

  it('#11 TC8 reads the purchase order numbers of a page in one query, however large the page', async () => {
    const lineIds = await placeOrder(directory, parties);
    for (const arrival of ['2026-12-11', '2026-12-12', '2026-12-13']) {
      await submitExpected(directory, parties, { lineIds, arrival });
    }
    const numbersQuery = vi.mocked(readQueries.findPurchaseOrderNumbers);

    await boardAs({ pageSize: 1 }, onBusinessDate);
    expect(numbersQuery).toHaveBeenCalledTimes(1);
    numbersQuery.mockClear();
    await boardAs({ pageSize: 3 }, onBusinessDate);
    expect(numbersQuery).toHaveBeenCalledTimes(1);
  });

  it('#11 TC9 counts expected today, overdue and unloading for the business date', async () => {
    const lineIds = await placeOrder(directory, parties);
    await submitExpected(directory, parties, { lineIds, arrival: BUSINESS_DATE });
    await submitExpected(directory, parties, { lineIds, arrival: BUSINESS_DATE });
    await submitExpected(directory, parties, { lineIds, arrival: '2026-12-01' });
    await submitExpected(directory, parties, { lineIds, arrival: '2026-12-20' });
    const unloading = await submitExpected(directory, parties, {
      lineIds,
      arrival: '2026-12-01',
    });
    await saveDraft(lineIds, unloading);

    const summary = await readInboundSummary(readerFor(home().user, directory, onBusinessDate));
    expect(summary).toEqual({
      businessDate: BUSINESS_DATE,
      expectedToday: 2,
      overdue: 1,
      unloading: 1,
    });
    expect(inboundSummarySchema.safeParse(summary).success).toBe(true);
  });

  it('#11 TC9 refuses the summary when the host gives no business date', async () => {
    await expect(readInboundSummary(readerFor(home().user, directory))).rejects.toMatchObject(
      noBusinessDate,
    );
  });

  it('#11 TC10 counts only the branches and the tenant of the caller', async () => {
    const lineIds = await placeOrder(directory, parties);
    await submitExpected(directory, parties, { lineIds, arrival: BUSINESS_DATE });
    const empty = { businessDate: BUSINESS_DATE, expectedToday: 0, overdue: 0, unloading: 0 };

    const elsewhere = home().tenant.users.branch[1];
    const otherTenant = database.fixture.tenants[1]?.users.corporate;
    if (!elsewhere || !otherTenant) {
      throw new Error('the fixture needs a second branch user and a second tenant');
    }
    for (const user of [elsewhere, otherTenant]) {
      expect(await readInboundSummary(readerFor(user, directory, onBusinessDate))).toEqual(empty);
    }
  });

  it('#11 TC11 answers with rows that parse, and refuses a bad query with a field error', async () => {
    const lineIds = await placeOrder(directory, parties);
    await submitExpected(directory, parties, { lineIds, arrival: BUSINESS_DATE });

    const board = await boardAs({ stages: ['expected'], search: 'ER' }, onBusinessDate);
    expect(inboundBoardPageSchema.safeParse(board).success).toBe(true);
    await expect(boardAs({ search: '   ' })).rejects.toMatchObject({
      code: 'WRITE-001',
      fields: [expect.objectContaining({ field: 'search' })],
    });
    await expect(boardAs({ stages: [] })).rejects.toMatchObject({ code: 'WRITE-001' });
  });
});
