import type { AppDatabase } from '@loomtiq/db';
import { asUser, useTestDatabase, type SeededTenant } from '@loomtiq/testing';
import {
  findClosuresOf,
  insertClosures,
  sumClosedByLine,
  type NewClosures,
} from '../../infra/line-closure-repository';
import {
  insertExpectedLine,
  insertExpectedReceipt,
  insertOrder,
  insertOrderLine,
  writerAt,
} from './purchasing-fixtures';

const database = useTestDatabase();

const CLOSED_AT = new Date('2026-12-03T09:30:00.000Z');

function tenantAt(index: number): SeededTenant {
  const tenant = database.fixture.tenants[index];
  if (!tenant) {
    throw new Error(`the closing rows specs need seeded tenant ${index}`);
  }
  return tenant;
}

function inTenant<T>(tenant: SeededTenant, work: (tx: AppDatabase) => Promise<T>): Promise<T> {
  return asUser(database, tenant.users.corporate, work);
}

interface TwoLineReceipt {
  id: string;
  branchId: string;
  firstLineId: string;
  secondLineId: string;
}

async function expectedReceiptWithTwoLines(tenant: SeededTenant): Promise<TwoLineReceipt> {
  const writer = writerAt(tenant, 0);
  return inTenant(tenant, async (tx) => {
    const id = await insertExpectedReceipt(tx, writer);
    const purchaseOrderId = await insertOrder(tx, writer);
    const addLine = async (lineNumber: number) =>
      insertExpectedLine(tx, writer, {
        expectedReceiptId: id,
        purchaseOrderLineId: await insertOrderLine(tx, writer, { purchaseOrderId, lineNumber }),
      });
    return {
      id,
      branchId: writer.branchId,
      firstLineId: await addLine(1),
      secondLineId: await addLine(2),
    };
  });
}

function closingOf(
  tenant: SeededTenant,
  receipt: TwoLineReceipt,
  quantities: { first: string; second: string },
): NewClosures {
  const claimed = { unit: 'EA', decision: 'claim', reasonCode: 'reason_a', note: null } as const;
  return {
    expectedReceipt: receipt,
    lines: [
      { ...claimed, expectedReceiptLineId: receipt.firstLineId, quantityValue: quantities.first },
      { ...claimed, expectedReceiptLineId: receipt.secondLineId, quantityValue: quantities.second },
    ],
    neededApproval: false,
    closedOn: '2026-12-03',
    stamp: {
      tenantId: tenant.id,
      actorId: tenant.users.corporate.id,
      at: CLOSED_AT,
      version: 1,
    },
  };
}

describe('closing rows of an expected receipt', () => {
  beforeEach(async () => {
    await database.reset();
  });

  it('#2090 TC1 stores each closed line with who closed it, when and why', async () => {
    const tenant = tenantAt(0);
    const receipt = await expectedReceiptWithTwoLines(tenant);
    const closing = closingOf(tenant, receipt, { first: '4', second: '2.5' });

    const stored = await inTenant(tenant, async (tx) => {
      await insertClosures(tx, closing);
      return findClosuresOf(tx, receipt.id);
    });

    const sameOnEveryRow = {
      createdBy: tenant.users.corporate.id,
      createdAt: CLOSED_AT,
      decision: 'claim',
      reasonCode: 'reason_a',
      unit: 'EA',
      closedOn: '2026-12-03',
      neededApproval: false,
    };
    expect(stored).toHaveLength(2);
    expect(stored).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          ...sameOnEveryRow,
          expectedReceiptLineId: receipt.firstLineId,
          quantityValue: '4.000000',
        }),
        expect.objectContaining({
          ...sameOnEveryRow,
          expectedReceiptLineId: receipt.secondLineId,
          quantityValue: '2.500000',
        }),
      ]),
    );
  });

  it('#2090 TC2 marks every row of a closing that needed a second person', async () => {
    const tenant = tenantAt(0);
    const receipt = await expectedReceiptWithTwoLines(tenant);
    const closing = closingOf(tenant, receipt, { first: '40', second: '20' });

    const stored = await inTenant(tenant, async (tx) => {
      await insertClosures(tx, { ...closing, neededApproval: true });
      return findClosuresOf(tx, receipt.id);
    });

    expect(stored.map((row) => row.neededApproval)).toEqual([true, true]);
  });

  it('#2090 TC3 adds up what was closed on each line exactly', async () => {
    const tenant = tenantAt(0);
    const receipt = await expectedReceiptWithTwoLines(tenant);

    const closed = await inTenant(tenant, async (tx) => {
      await insertClosures(tx, closingOf(tenant, receipt, { first: '0.1', second: '1' }));
      await insertClosures(tx, closingOf(tenant, receipt, { first: '0.2', second: '2' }));
      return sumClosedByLine(tx, receipt.id);
    });

    expect(closed).toEqual(
      new Map([
        [receipt.firstLineId, '0.300000'],
        [receipt.secondLineId, '3.000000'],
      ]),
    );
  });

  it('#2090 TC4 shows another tenant nothing', async () => {
    const tenant = tenantAt(0);
    const receipt = await expectedReceiptWithTwoLines(tenant);
    await inTenant(tenant, (tx) =>
      insertClosures(tx, closingOf(tenant, receipt, { first: '4', second: '2' })),
    );

    const seen = await inTenant(tenantAt(1), async (tx) => ({
      rows: await findClosuresOf(tx, receipt.id),
      sums: await sumClosedByLine(tx, receipt.id),
    }));

    expect(seen).toEqual({ rows: [], sums: new Map() });
  });
});
