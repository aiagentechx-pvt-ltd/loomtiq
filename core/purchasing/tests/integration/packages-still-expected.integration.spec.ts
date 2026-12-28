import { eq } from 'drizzle-orm';
import type { AppDatabase } from '@loomtiq/db';
import { asUser } from '@loomtiq/testing';
import { findPackagesStillExpected } from '../../infra/package-scan-queries';
import { insertPallet, insertReceivedUnit } from '../../infra/received-unit-repository';
import { expectedReceipt } from '../../infra/schema';
import { database } from './command-fixture';
import { insertExpectedReceiptWithLines, insertPart } from './parts-fixture';
import {
  insertDeclaredPackage,
  insertLineProgress,
  writerAt,
  type Writer,
} from './purchasing-fixtures';

const SUPPLIER_ID = '01900000-0000-7000-8000-000000000001';

function writerOfTenant(index: number): Writer {
  const tenant = database.fixture.tenants[index];
  if (!tenant) {
    throw new Error(`the fixture has no tenant ${index}`);
  }
  return writerAt(tenant, 0);
}

function asWriter<Result>(writer: Writer, run: (tx: AppDatabase) => Promise<Result>) {
  return asUser(database, writer.tenant.users.corporate, run);
}

type Expected = Awaited<ReturnType<typeof insertExpectedReceiptWithLines>>;

/** A delivery with two packages on each of its two lines, labelled by line and place. */
async function insertDelivery(tx: AppDatabase, writer: Writer) {
  const expected = await insertExpectedReceiptWithLines(tx, writer, {
    supplierId: SUPPLIER_ID,
    declared: ['20', '20'],
  });
  const packageIds = new Map<string, string>();
  for (const [index, line] of expected.lines.entries()) {
    for (const place of ['1', '2']) {
      const label = `L${index + 1}-${place}`;
      const id = await insertDeclaredPackage(tx, writer, {
        expectedReceiptId: expected.id,
        expectedReceiptLineId: line.expectedLineId,
        label,
      });
      packageIds.set(label, id);
    }
  }
  return { expected, packageIds };
}

function insertPartOf(tx: AppDatabase, writer: Writer, expected: Expected): Promise<string> {
  return insertPart(tx, writer, {
    expected,
    lines: expected.lines.map((line) => ({ line, counted: '10', keptOpen: '10' })),
  });
}

async function keepProgress(
  tx: AppDatabase,
  writer: Writer,
  { expected, rests }: { expected: Expected; rests: readonly string[] },
): Promise<void> {
  for (const [index, line] of expected.lines.entries()) {
    const stillExpectedValue = rests[index] ?? '0';
    await insertLineProgress(tx, writer, {
      expectedReceiptId: expected.id,
      expectedReceiptLineId: line.expectedLineId,
      declaredValue: '20',
      receivedValue: '10',
      closedValue: stillExpectedValue === '0' ? '10' : '0',
      stillExpectedValue,
      keptOpenSince: stillExpectedValue === '0' ? null : '2026-12-02',
    });
  }
}

async function receivePackages(
  tx: AppDatabase,
  writer: Writer,
  received: { goodsReceiptId: string; packageIds: readonly (string | undefined)[] },
): Promise<void> {
  const goodsReceipt = { id: received.goodsReceiptId, branchId: writer.branchId };
  const by = { id: writer.tenant.users.corporate.id, name: 'Sample Clerk' };
  const stamp = { tenantId: writer.tenant.id, actorId: by.id, at: new Date(), version: 1 };
  const pallet = { code: 'PAL-1', typeKey: 'pallet' };
  const goodsReceiptPalletId = await insertPallet(tx, { goodsReceipt, ...pallet, by, stamp });
  for (const [index, packageId] of received.packageIds.entries()) {
    await insertReceivedUnit(tx, {
      goodsReceipt,
      expectedReceiptUnitId: packageId ?? '',
      goodsReceiptPalletId,
      code: `UNIT-${index}`,
      typeKey: 'roll',
      quantity: { value: '10', unit: 'MTR' },
      attributes: [],
      by,
      stamp,
    });
  }
}

async function labelsStillExpected(writer: Writer, expectedReceiptId: string): Promise<string[]> {
  const packages = await asWriter(writer, (tx) =>
    findPackagesStillExpected(tx, [expectedReceiptId]),
  );
  return packages.map(({ label }) => label).sort();
}

describe('the packages still expected', () => {
  const writer = () => writerOfTenant(0);

  beforeEach(async () => {
    await database.reset();
  });

  it('#2097 TC3 leaves out the packages that were received', async () => {
    const id = await asWriter(writer(), async (tx) => {
      const { expected, packageIds } = await insertDelivery(tx, writer());
      const goodsReceiptId = await insertPartOf(tx, writer(), expected);
      await receivePackages(tx, writer(), {
        goodsReceiptId,
        packageIds: [packageIds.get('L1-1'), packageIds.get('L2-1')],
      });
      await keepProgress(tx, writer(), { expected, rests: ['10', '10'] });
      return expected.id;
    });

    expect(await labelsStillExpected(writer(), id)).toEqual(['L1-2', 'L2-2']);
  });

  it('#2097 TC3 expects a package of a discarded goods receipt again', async () => {
    const id = await asWriter(writer(), async (tx) => {
      const { expected, packageIds } = await insertDelivery(tx, writer());
      const goodsReceiptId = await insertPart(tx, writer(), {
        expected,
        lines: [],
        status: 'discarded',
        confirmedAt: null,
        confirmedOn: null,
      });
      await receivePackages(tx, writer(), { goodsReceiptId, packageIds: [packageIds.get('L1-1')] });
      return expected.id;
    });

    expect(await labelsStillExpected(writer(), id)).toEqual(['L1-1', 'L1-2', 'L2-1', 'L2-2']);
  });

  it('#2097 TC4 leaves out the packages of a line with nothing still expected', async () => {
    const id = await asWriter(writer(), async (tx) => {
      const { expected } = await insertDelivery(tx, writer());
      await insertPartOf(tx, writer(), expected);
      await keepProgress(tx, writer(), { expected, rests: ['10', '0'] });
      return expected.id;
    });

    expect(await labelsStillExpected(writer(), id)).toEqual(['L1-1', 'L1-2']);
  });

  it('#2097 TC4 expects no package of a delivery confirmed before progress was kept', async () => {
    const id = await asWriter(writer(), async (tx) => {
      const { expected } = await insertDelivery(tx, writer());
      await insertPartOf(tx, writer(), expected);
      return expected.id;
    });

    expect(await labelsStillExpected(writer(), id)).toEqual([]);
  });

  it('#2097 TC4 expects no package of a voided delivery', async () => {
    const id = await asWriter(writer(), async (tx) => {
      const { expected } = await insertDelivery(tx, writer());
      await tx
        .update(expectedReceipt)
        .set({ status: 'voided' })
        .where(eq(expectedReceipt.id, expected.id));
      return expected.id;
    });

    expect(await labelsStillExpected(writer(), id)).toEqual([]);
  });

  it('#2097 TC5 keeps every package of a delivery that is received by count alone', async () => {
    const id = await asWriter(writer(), async (tx) => {
      const { expected } = await insertDelivery(tx, writer());
      await insertPartOf(tx, writer(), expected);
      await keepProgress(tx, writer(), { expected, rests: ['10', '10'] });
      return expected.id;
    });

    expect(await labelsStillExpected(writer(), id)).toEqual(['L1-1', 'L1-2', 'L2-1', 'L2-2']);
  });

  it('#2097 TC6 reads no package of another tenant', async () => {
    const other = writerOfTenant(1);
    const { expected } = await asWriter(other, (tx) => insertDelivery(tx, other));

    expect(await labelsStillExpected(writer(), expected.id)).toEqual([]);
    expect(await labelsStillExpected(other, expected.id)).toHaveLength(4);
  });
});
