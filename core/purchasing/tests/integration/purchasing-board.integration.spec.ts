import { eq } from 'drizzle-orm';
import type { MockInstance } from 'vitest';
import { inboundBoardPageSchema, inboundSummarySchema } from '@loomtiq/contracts';
import { AuthErrorCode } from '@loomtiq/auth';
import type { AppDatabase } from '@loomtiq/db';
import { uuidv7 } from '@loomtiq/db';
import { executeCommand } from '@loomtiq/write';
import {
  saveExpectedReceiptCommand,
  saveGoodsReceiptDraftCommand,
  submitExpectedReceiptCommand,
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
import {
  draftBody,
  placeOrder,
  SMALL_DECLARATION,
  submitExpected,
  type Parties,
} from './receiving-fixture';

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

const boxPackage = (label: string, value: string) => ({
  label,
  typeKey: 'box',
  quantity: { value, unit: 'EA' },
  lotCode: null,
  netWeight: null,
  grossWeight: null,
  attributes: [],
});

/** Saves and submits an expected receipt whose first line carries the given packages (small declaration). */
async function submitWithPackages(
  lineIds: string[],
  arrival: string,
  packages: ReturnType<typeof boxPackage>[],
): Promise<string> {
  const at = home();
  const caller = await callerWith(at.user);
  const options = optionsFor(at, directory);
  const [firstLine, secondLine] = lineIds;
  if (!firstLine || !secondLine) {
    throw new Error('the order needs both lines');
  }
  const saved = await executeCommand(caller, saveExpectedReceiptCommand(options), {
    commandId: uuidv7(),
    expectedReceiptId: null,
    expectedVersion: null,
    supplierId: parties.supplierId,
    expectedArrivalDate: arrival,
    supplierDocumentRef: null,
    vehicleRef: null,
    replaces: null,
    source: null,
    lines: [
      {
        purchaseOrderLineId: firstLine,
        quantity: SMALL_DECLARATION[0],
        supplierLotCode: null,
        units: packages,
      },
      {
        purchaseOrderLineId: secondLine,
        quantity: SMALL_DECLARATION[1],
        supplierLotCode: null,
        units: [],
      },
    ],
  });
  const id = saved.data.expectedReceiptId;
  await executeCommand(caller, submitExpectedReceiptCommand(options), {
    commandId: uuidv7(),
    expectedReceiptId: id,
    expectedVersion: 1,
  });
  return id;
}

/** A field error that says the host gave no business date. */
const noBusinessDate = {
  code: 'WRITE-001',
  fields: [expect.objectContaining({ message: expect.stringMatching(/business date/i) })],
};

/** AUTH-006: the read needs an active branch for the business date. */
const outsideScope = { code: AuthErrorCode.outsideScope };

function withoutBranch(caller: PurchasingReadCaller): PurchasingReadCaller {
  return { ...caller, activeBranchId: null };
}

/** How many selects the board read runs in its transaction. */
async function selectsOfBoardRead(query: object): Promise<number> {
  const selects: MockInstance[] = [];
  const counting = new Proxy(database.app, {
    get(target, property) {
      if (property !== 'transaction') {
        return Reflect.get(target, property);
      }
      return (...[run, config]: Parameters<AppDatabase['transaction']>) =>
        target.transaction((tx) => {
          selects.push(vi.spyOn(tx, 'select'));
          return run(tx);
        }, config);
    },
  });
  const caller = { ...readerFor(home().user, directory, onBusinessDate), db: counting };
  await readInboundBoard(caller, query);
  return selects.reduce((total, spy) => total + spy.mock.calls.length, 0);
}

describe('purchasing inbound board', () => {
  beforeEach(async () => {
    await database.reset();
    await createSeries(home());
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

  it('#11 TC4 refuses a board read when the host gives no business date, with or without a window', async () => {
    await expect(boardAs({ arrivalWindow: 'today' })).rejects.toMatchObject(noBusinessDate);
    await expect(boardAs({})).rejects.toMatchObject(noBusinessDate);
  });

  it('#11 TC4 refuses the board and the summary as outside scope when no branch is active', async () => {
    const caller = withoutBranch(readerFor(home().user, directory, onBusinessDate));

    await expect(readInboundBoard(caller, {})).rejects.toMatchObject(outsideScope);
    await expect(readInboundBoard(caller, { arrivalWindow: 'today' })).rejects.toMatchObject(
      outsideScope,
    );
    await expect(readInboundSummary(caller)).rejects.toMatchObject(outsideScope);
  });

  it('#11 TC5 lists each purchase order once in line order', async () => {
    const first = await placeOrder(directory, parties);
    const second = await placeOrder(directory, parties);
    const [firstOrderLine] = first;
    const [, secondOrderLine] = second;
    if (!firstOrderLine || !secondOrderLine) {
      throw new Error('each order needs the lines the test reads');
    }
    const both = await submitExpected(directory, parties, {
      lineIds: [firstOrderLine, secondOrderLine],
      arrival: '2026-12-11',
    });
    const one = await submitExpected(directory, parties, { lineIds: first, arrival: '2026-12-12' });

    const board = await boardAs({}, onBusinessDate);
    const numbers = new Map(board.rows.map((row) => [row.expectedReceiptId, row]));
    expect(numbers.get(both)?.purchaseOrderNumbers).toEqual(['PO-00001', 'PO-00002']);
    expect(numbers.get(one)?.purchaseOrderNumbers).toEqual(['PO-00001']);
  });

  it('#11 TC6 and #37 TC4 count packages by type, and the start of the newest receiving as an instant', async () => {
    const lineIds = await placeOrder(directory, parties);
    const waiting = await submitWithPackages(lineIds, '2026-12-11', [
      boxPackage('W-1', '0.04'),
      boxPackage('W-2', '0.06'),
    ]);
    const unloading = await submitWithPackages(lineIds, '2026-12-12', [boxPackage('U-1', '0.1')]);
    const goodsReceiptId = await saveDraft(lineIds, unloading);
    const [stored] = await readAs(home().user, (tx) =>
      tx.select().from(goodsReceipt).where(eq(goodsReceipt.id, goodsReceiptId)),
    );

    const board = await boardAs({}, onBusinessDate);
    const rows = new Map(board.rows.map((row) => [row.expectedReceiptId, row]));
    expect(rows.get(waiting)).toMatchObject({
      packageCounts: [{ typeKey: 'box', count: 2 }],
      declaredUnitCount: 2,
    });
    expect(rows.get(unloading)).toMatchObject({
      packageCounts: [{ typeKey: 'box', count: 1 }],
      declaredUnitCount: 1,
    });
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

  it('#11 TC8 and #37 TC4 read a page with as many selects for three rows as for one', async () => {
    const lineIds = await placeOrder(directory, parties);
    for (const arrival of ['2026-12-11', '2026-12-12', '2026-12-13']) {
      await submitExpected(directory, parties, { lineIds, arrival });
    }

    const onePageOfOne = await selectsOfBoardRead({ pageSize: 1 });
    const onePageOfThree = await selectsOfBoardRead({ pageSize: 3 });

    expect(onePageOfOne).toBeGreaterThan(0);
    expect(onePageOfThree).toBe(onePageOfOne);
    expect((await boardAs({ pageSize: 3 }, onBusinessDate)).rows).toHaveLength(3);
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
      openGoodsReceipts: 1,
      openWithDiscrepancies: 0,
      unloadingAverageMinutes: null,
      activeTotal: 5,
      nextSevenDaysTotal: 2,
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
