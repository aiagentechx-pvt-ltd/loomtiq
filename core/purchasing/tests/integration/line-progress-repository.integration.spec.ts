import { uuidv7, type AppDatabase } from '@loomtiq/db';
import { asUser, useTestDatabase, type SeededTenant } from '@loomtiq/testing';
import { findConfirmedPartsOf, findDeclaredLinesOf } from '../../infra/line-progress-facts';
import {
  findProgressOf,
  replaceProgress,
  type LineProgressValues,
} from '../../infra/line-progress-repository';
import {
  insertExpectedReceiptWithLines,
  insertPart,
  type ExpectedReceiptWithLines,
  type NewPart,
} from './parts-fixture';
import { writerAt } from './purchasing-fixtures';

const database = useTestDatabase();

function tenantAt(index: number): SeededTenant {
  const tenant = database.fixture.tenants[index];
  if (!tenant) {
    throw new Error(`the line progress specs need seeded tenant ${index}`);
  }
  return tenant;
}

function inTenant<T>(tenant: SeededTenant, work: (tx: AppDatabase) => Promise<T>): Promise<T> {
  return asUser(database, tenant.users.corporate, work);
}

function receiptWithLines(
  tenant: SeededTenant,
  declared: readonly string[],
): Promise<ExpectedReceiptWithLines> {
  return inTenant(tenant, (tx) =>
    insertExpectedReceiptWithLines(tx, writerAt(tenant, 0), { supplierId: uuidv7(), declared }),
  );
}

function partOf(tenant: SeededTenant, part: NewPart): Promise<string> {
  return inTenant(tenant, (tx) => insertPart(tx, writerAt(tenant, 0), part));
}

/** The first part of 86 counted 82 and keeps 4 open; the second line is untouched. */
function progressOf(expected: ExpectedReceiptWithLines): LineProgressValues[] {
  const [first, second] = expected.lines.map((line) => line.expectedLineId);
  if (!first || !second) {
    throw new Error('The expected receipt needs two lines.');
  }
  return [
    {
      expectedReceiptLineId: first,
      declaredValue: '86',
      receivedValue: '82',
      closedValue: '0',
      stillExpectedValue: '4',
      unit: 'EA',
      keptOpenSince: '2026-12-02',
    },
    {
      expectedReceiptLineId: second,
      declaredValue: '40',
      receivedValue: '0',
      closedValue: '0',
      stillExpectedValue: '40',
      unit: 'EA',
      keptOpenSince: '2026-12-02',
    },
  ];
}

const FIRST_PART_AT = new Date('2026-12-02T10:00:00.000Z');
const SECOND_PART_AT = new Date('2026-12-04T10:00:00.000Z');

function store(
  tenant: SeededTenant,
  progress: { expected: ExpectedReceiptWithLines; lines: readonly LineProgressValues[]; at: Date },
) {
  const { expected, lines, at } = progress;
  const stamp = { tenantId: tenant.id, actorId: tenant.users.corporate.id, at, version: 1 };
  return inTenant(tenant, (tx) => replaceProgress(tx, { expectedReceipt: expected, lines, stamp }));
}

describe('progress of an expected receipt', () => {
  beforeEach(async () => {
    await database.reset();
  });

  it('#2091 TC1 reads the progress of each line as it was stored', async () => {
    const tenant = tenantAt(0);
    const expected = await receiptWithLines(tenant, ['86', '40']);

    await store(tenant, { expected, lines: progressOf(expected), at: FIRST_PART_AT });

    const stored = await inTenant(tenant, (tx) => findProgressOf(tx, expected.id));
    expect(stored).toEqual([
      expect.objectContaining({
        expectedReceiptLineId: expected.lines[0]?.expectedLineId,
        declaredValue: '86.000000',
        receivedValue: '82.000000',
        closedValue: '0.000000',
        stillExpectedValue: '4.000000',
        unit: 'EA',
        keptOpenSince: '2026-12-02',
        version: 1,
      }),
      expect.objectContaining({
        expectedReceiptLineId: expected.lines[1]?.expectedLineId,
        stillExpectedValue: '40.000000',
        version: 1,
      }),
    ]);
  });

  it('#2091 TC2 updates the row of a line and raises its version', async () => {
    const tenant = tenantAt(0);
    const expected = await receiptWithLines(tenant, ['86', '40']);
    const first = await store(tenant, { expected, lines: progressOf(expected), at: FIRST_PART_AT });
    const complete = progressOf(expected).map((line) => ({
      ...line,
      receivedValue: line.declaredValue,
      stillExpectedValue: '0',
      keptOpenSince: null,
    }));

    await store(tenant, { expected, lines: complete, at: SECOND_PART_AT });

    const stored = await inTenant(tenant, (tx) => findProgressOf(tx, expected.id));
    expect(stored.map((row) => row.id).sort()).toEqual(first.map((row) => row.id).sort());
    expect(stored).toEqual([
      expect.objectContaining({
        receivedValue: '86.000000',
        stillExpectedValue: '0.000000',
        keptOpenSince: null,
        createdAt: FIRST_PART_AT,
        updatedAt: SECOND_PART_AT,
        version: 2,
      }),
      expect.objectContaining({ receivedValue: '40.000000', version: 2 }),
    ]);
  });

  it('#2091 TC3 reads the confirmed parts in the order they were confirmed, with who did what', async () => {
    const tenant = tenantAt(0);
    const [clerk] = tenant.users.branch;
    const expected = await receiptWithLines(tenant, ['86']);
    const [line] = expected.lines;
    const second = await partOf(tenant, {
      expected,
      confirmedAt: new Date('2026-12-04T10:00:00.000Z'),
      confirmedOn: '2026-12-04',
      lines: [{ line, counted: '4' }],
    });
    const first = await partOf(tenant, {
      expected,
      lastSavedBy: clerk?.id,
      lines: [{ line, counted: '82', keptOpen: '4' }],
    });
    await partOf(tenant, {
      expected,
      status: 'discarded',
      confirmedAt: null,
      confirmedOn: null,
      lines: [{ line, counted: '1' }],
    });

    const parts = await inTenant(tenant, (tx) => findConfirmedPartsOf(tx, expected.id));

    const orderLineId = line?.orderLineId;
    expect(parts).toEqual([
      {
        goodsReceiptId: first,
        confirmedAt: new Date('2026-12-02T10:00:00.000Z'),
        confirmedOn: '2026-12-02',
        confirmedBy: tenant.users.corporate.id,
        lastSavedBy: clerk?.id,
        byOrderLine: new Map([
          [orderLineId, { countedValue: '82.000000', keptOpenValue: '4.000000' }],
        ]),
      },
      expect.objectContaining({
        goodsReceiptId: second,
        confirmedOn: '2026-12-04',
        byOrderLine: new Map([[orderLineId, { countedValue: '4.000000', keptOpenValue: '0' }]]),
      }),
    ]);
  });

  it('#2091 TC3 puts parts confirmed at the same moment in the order of their ids', async () => {
    const tenant = tenantAt(0);
    const expected = await receiptWithLines(tenant, ['86']);
    const [line] = expected.lines;
    const [earlierId, laterId] = [uuidv7(), uuidv7()].sort();
    await partOf(tenant, { expected, id: laterId, lines: [{ line, counted: '1' }] });
    await partOf(tenant, { expected, id: earlierId, lines: [{ line, counted: '2' }] });

    const parts = await inTenant(tenant, (tx) => findConfirmedPartsOf(tx, expected.id));

    expect(parts.map((part) => part.goodsReceiptId)).toEqual([earlierId, laterId]);
  });

  it('#2091 TC4 leaves out the goods receipts of another expected receipt', async () => {
    const tenant = tenantAt(0);
    const expected = await receiptWithLines(tenant, ['86']);
    const other = await receiptWithLines(tenant, ['86']);
    await partOf(tenant, { expected: other, lines: [{ line: other.lines[0], counted: '82' }] });

    const parts = await inTenant(tenant, (tx) => findConfirmedPartsOf(tx, expected.id));

    expect(parts).toEqual([]);
  });

  it('#2091 TC5 shows another tenant no progress, part or declared line', async () => {
    const tenant = tenantAt(0);
    const expected = await receiptWithLines(tenant, ['86', '40']);
    await store(tenant, { expected, lines: progressOf(expected), at: FIRST_PART_AT });
    await partOf(tenant, { expected, lines: [{ line: expected.lines[0], counted: '82' }] });

    const seen = await inTenant(tenantAt(1), async (tx) => ({
      progress: await findProgressOf(tx, expected.id),
      parts: await findConfirmedPartsOf(tx, expected.id),
      declared: await findDeclaredLinesOf(tx, expected.id),
    }));

    expect(seen).toEqual({ progress: [], parts: [], declared: [] });
  });

  it('#2091 TC6 reads what each line declared', async () => {
    const tenant = tenantAt(0);
    const expected = await receiptWithLines(tenant, ['86', '40']);

    const declared = await inTenant(tenant, (tx) => findDeclaredLinesOf(tx, expected.id));

    expect(declared).toEqual(
      ['86.000000', '40.000000'].map((quantityValue, index) => ({
        id: expected.lines[index]?.expectedLineId,
        purchaseOrderLineId: expected.lines[index]?.orderLineId,
        quantityValue,
        quantityUnit: 'EA',
      })),
    );
  });

  it('#2091 TC7 adds up the lines of one part that count the same order line', async () => {
    const tenant = tenantAt(0);
    const expected = await receiptWithLines(tenant, ['86']);
    const [line] = expected.lines;
    await partOf(tenant, {
      expected,
      lines: [
        { line, counted: '40', keptOpen: '1', claimed: '1' },
        { line, counted: '42', keptOpen: '2' },
      ],
    });

    const [part] = await inTenant(tenant, (tx) => findConfirmedPartsOf(tx, expected.id));

    expect(part?.byOrderLine).toEqual(
      new Map([[line?.orderLineId, { countedValue: '82.000000', keptOpenValue: '3.000000' }]]),
    );
  });
});
