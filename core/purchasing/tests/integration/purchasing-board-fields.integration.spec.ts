import { uuidv7 } from '@loomtiq/db';
import { executeCommand } from '@loomtiq/write';
import { eq } from 'drizzle-orm';
import {
  confirmGoodsReceiptCommand,
  discardGoodsReceiptDraftCommand,
  saveGoodsReceiptDraftCommand,
  type PurchasingPorts,
} from '../../index';
import { readInboundBoard } from '../../application/read-board';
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
import { FakeGate } from './fake-gate';
import { FakeInventory } from './fake-inventory';
import {
  countedLines,
  draftBody,
  ORDERED_QUANTITIES,
  placeOrder,
  submitExpected,
  type Parties,
} from './receiving-fixture';
import { selectsRunBy } from './select-count';

const BUSINESS_DATE = '2026-12-10';
const GATE_IN = new Date('2026-12-09T08:30:00Z');
const directory = new Directory();
const parties: Parties = {
  supplierId: directory.add('SUP-1'),
  itemId: directory.add('ITEM-1'),
  locationId: directory.add('RECV-1'),
};

function boardReaderFor(gate: FakeGate, user = home().user): PurchasingReadCaller {
  const base = readerFor(user, directory, () => Promise.resolve(BUSINESS_DATE));
  return { ...base, ports: { ...base.ports, ...gate.ports() } };
}

async function boardRows(gate: FakeGate, query: object = {}) {
  return (await readInboundBoard(boardReaderFor(gate), query)).rows;
}

function discrepancy(kind: string) {
  return {
    kind,
    quantity: { value: '1', unit: 'EA' },
    reasonCode: 'count',
    disposition: 'accept',
    note: null,
    photoFileIds: [],
  };
}

/** Saves a goods receipt draft over the expected receipt, with this many discrepancies on its first line. */
async function saveDraft(lineIds: string[], expectedReceiptId: string, discrepancies = 0) {
  const at = home();
  const lines = countedLines(parties, lineIds, ORDERED_QUANTITIES).map((line, index) => ({
    ...line,
    discrepancies:
      index === 0 ? Array.from({ length: discrepancies }, () => discrepancy('short')) : [],
  }));
  const saved = await executeCommand(
    await callerWith(at.user),
    saveGoodsReceiptDraftCommand(optionsFor(at, directory)),
    draftBody(parties, lineIds, { expectedReceiptId, lines }),
  );
  return saved.data.goodsReceiptId;
}

async function discardDraft(goodsReceiptId: string): Promise<void> {
  const at = home();
  await executeCommand(
    await callerWith(at.user),
    discardGoodsReceiptDraftCommand(optionsFor(at, directory)),
    {
      commandId: uuidv7(),
      businessDate: BUSINESS_DATE,
      goodsReceiptId,
      expectedVersion: 1,
      reason: 'Counted at the wrong dock.',
    },
  );
}

function visitOn(gate: FakeGate, expectedReceiptId: string): void {
  gate.addVisit({
    gateVisitId: uuidv7(),
    gateInAt: GATE_IN,
    gateOutAt: null,
    expectedReceiptIds: [expectedReceiptId],
  });
}

describe('purchasing inbound board row fields', () => {
  beforeEach(async () => {
    await database.reset();
    await createSeries(home());
  });

  it('#742 TC1 shows arrivedAt as the gate-in time of the visit, or null without a visit', async () => {
    const lineIds = await placeOrder(directory, parties);
    const gate = new FakeGate();
    const arrived = await submitExpected(directory, parties, { lineIds, arrival: BUSINESS_DATE });
    const waiting = await submitExpected(directory, parties, { lineIds, arrival: BUSINESS_DATE });
    visitOn(gate, arrived);

    const rows = new Map((await boardRows(gate)).map((row) => [row.expectedReceiptId, row]));

    expect(rows.get(arrived)?.arrivedAt).toBe(GATE_IN.toISOString());
    expect(rows.get(waiting)?.arrivedAt).toBeNull();
  });

  it('#742 TC2 shows confirmedAt for a confirmed goods receipt and null before', async () => {
    const lineIds = await placeOrder(directory, parties);
    const confirmedFor = await submitExpected(directory, parties, {
      lineIds,
      arrival: BUSINESS_DATE,
      quantities: ORDERED_QUANTITIES,
    });
    const draftFor = await submitExpected(directory, parties, {
      lineIds,
      arrival: BUSINESS_DATE,
    });
    const goodsReceiptId = await saveDraft(lineIds, confirmedFor);
    await saveDraft(lineIds, draftFor);
    const at = home();
    await executeCommand(
      await callerWith(at.user),
      confirmGoodsReceiptCommand(optionsFor(at, directory, { inventory: new FakeInventory() })),
      { commandId: uuidv7(), businessDate: BUSINESS_DATE, goodsReceiptId, expectedVersion: 1 },
    );

    const [stored] = await readAs(at.user, (tx) =>
      tx.select().from(goodsReceipt).where(eq(goodsReceipt.id, goodsReceiptId)),
    );

    const rows = new Map(
      (await boardRows(new FakeGate())).map((row) => [row.expectedReceiptId, row]),
    );

    expect(rows.get(confirmedFor)?.stage).toBe('confirmed');
    expect(rows.get(confirmedFor)?.confirmedAt).toBe(stored?.confirmedAt?.toISOString());
    expect(stored?.confirmedAt).toBeInstanceOf(Date);
    expect(rows.get(draftFor)?.confirmedAt).toBeNull();
  });

  it('#742 TC3 counts the discrepancies of the newest goods receipt, and zero without one', async () => {
    const lineIds = await placeOrder(directory, parties);
    const withTwo = await submitExpected(directory, parties, { lineIds, arrival: BUSINESS_DATE });
    const withNone = await submitExpected(directory, parties, { lineIds, arrival: BUSINESS_DATE });
    const notStarted = await submitExpected(directory, parties, {
      lineIds,
      arrival: BUSINESS_DATE,
    });
    const afterDiscard = await submitExpected(directory, parties, {
      lineIds,
      arrival: BUSINESS_DATE,
    });
    await saveDraft(lineIds, withTwo, 2);
    await saveDraft(lineIds, withNone);
    await discardDraft(await saveDraft(lineIds, afterDiscard, 3));
    await saveDraft(lineIds, afterDiscard, 1);

    const rows = new Map(
      (await boardRows(new FakeGate())).map((row) => [row.expectedReceiptId, row]),
    );

    expect(rows.get(withTwo)?.discrepancyCount).toBe(2);
    expect(rows.get(withNone)?.discrepancyCount).toBe(0);
    expect(rows.get(notStarted)?.discrepancyCount).toBe(0);
    expect(rows.get(afterDiscard)?.discrepancyCount).toBe(1);
  });

  it('#742 TC4 reads 5 rows and 50 rows with the same number of statements', async () => {
    const lineIds = await placeOrder(directory, parties);
    const gate = new FakeGate();
    const base = boardReaderFor(gate);
    let gateCalls = 0;
    const reader: PurchasingReadCaller = {
      ...base,
      ports: {
        ...base.ports,
        findGateArrivals: (...args: Parameters<PurchasingPorts['findGateArrivals']>) => {
          gateCalls += 1;
          return gate.ports().findGateArrivals(...args);
        },
      },
    };
    const readPage = async () => {
      gateCalls = 0;
      const selects = await selectsRunBy((db) =>
        readInboundBoard({ ...reader, db }, { pageSize: 50 }),
      );
      return { selects, gateCalls };
    };
    const addReceipts = async (count: number) => {
      for (let row = 0; row < count; row += 1) {
        const id = await submitExpected(directory, parties, { lineIds, arrival: BUSINESS_DATE });
        visitOn(gate, id);
        await saveDraft(lineIds, id, 1);
      }
    };
    await addReceipts(5);
    const withFive = await readPage();
    await addReceipts(45);

    const withFifty = await readPage();

    expect(withFive.selects).toBeGreaterThan(0);
    expect(withFifty.selects).toBe(withFive.selects);
    expect(withFive.gateCalls).toBe(1);
    expect(withFifty.gateCalls).toBe(1);
    expect(await boardRows(gate, { pageSize: 50 })).toHaveLength(50);
  });

  it('#742 TC5 shows nothing to another branch or another tenant', async () => {
    const lineIds = await placeOrder(directory, parties);
    const gate = new FakeGate();
    const id = await submitExpected(directory, parties, { lineIds, arrival: BUSINESS_DATE });
    visitOn(gate, id);
    await saveDraft(lineIds, id, 1);
    const elsewhere = home().tenant.users.branch[1];
    const otherTenant = database.fixture.tenants[1]?.users.corporate;
    if (!elsewhere || !otherTenant) {
      throw new Error('the fixture needs a second branch user and a second tenant');
    }

    for (const user of [elsewhere, otherTenant]) {
      const page = await readInboundBoard(boardReaderFor(gate, user), {});
      expect(page.rows).toEqual([]);
    }
  });
});
