import { uuidv7, type AppDatabase } from '@loomtiq/db';
import { WriteErrorCode } from '@loomtiq/write';
import { asUser, useTestDatabase, type SeededTenant } from '@loomtiq/testing';
import {
  readStillExpected,
  recomputeExpectedReceiptProgress,
} from '../../application/line-progress';
import { findExpectedReceipt } from '../../infra/expected-receipt-repository';
import { insertClosures } from '../../infra/line-closure-repository';
import { findProgressOf } from '../../infra/line-progress-repository';
import {
  insertExpectedReceiptWithLines,
  insertPart,
  type ExpectedReceiptWithLines,
  type NewPart,
} from './parts-fixture';
import { insertExpectedReceipt, writerAt } from './purchasing-fixtures';

const database = useTestDatabase();

const FIRST_PART_AT = new Date('2026-12-02T10:00:00.000Z');
const SECOND_PART_AT = new Date('2026-12-04T10:00:00.000Z');
const CLOSED_AT = new Date('2026-12-05T09:00:00.000Z');
const RECOMPUTE_AT = new Date('2026-12-06T08:00:00.000Z');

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

function stampOf(tenant: SeededTenant) {
  return {
    tenantId: tenant.id,
    actorId: tenant.users.corporate.id,
    at: RECOMPUTE_AT,
    version: 1,
  };
}

async function receiptVersion(tenant: SeededTenant, expectedReceiptId: string): Promise<number> {
  const receipt = await inTenant(tenant, (tx) => findExpectedReceipt(tx, expectedReceiptId));
  if (!receipt) {
    throw new Error(`Expected receipt ${expectedReceiptId} was not stored.`);
  }
  return receipt.version;
}

function recompute(tenant: SeededTenant, expectedReceiptId: string, version: number) {
  return inTenant(tenant, (tx) =>
    recomputeExpectedReceiptProgress(tx, {
      expectedReceiptId,
      version,
      stamp: stampOf(tenant),
    }),
  );
}

async function firstPartKeepingFour(
  tenant: SeededTenant,
  expected: ExpectedReceiptWithLines,
): Promise<void> {
  await partOf(tenant, {
    expected,
    confirmedAt: FIRST_PART_AT,
    confirmedOn: '2026-12-02',
    lines: [{ line: expected.lines[0], counted: '82', keptOpen: '4' }],
  });
}

describe('recompute of what is still expected', () => {
  beforeEach(async () => {
    await database.reset();
  });

  it('#2092 TC1 stores the rest the first part kept open and leaves the receipt submitted', async () => {
    const tenant = tenantAt(0);
    const expected = await receiptWithLines(tenant, ['86']);
    await firstPartKeepingFour(tenant, expected);

    await recompute(tenant, expected.id, await receiptVersion(tenant, expected.id));

    const stored = await inTenant(tenant, (tx) => findProgressOf(tx, expected.id));
    const receipt = await inTenant(tenant, (tx) => findExpectedReceipt(tx, expected.id));
    expect(stored).toEqual([
      expect.objectContaining({
        expectedReceiptLineId: expected.lines[0]?.expectedLineId,
        declaredValue: '86.000000',
        receivedValue: '82.000000',
        closedValue: '0.000000',
        stillExpectedValue: '4.000000',
        keptOpenSince: '2026-12-02',
      }),
    ]);
    expect(receipt?.status).toBe('submitted');
  });

  it('#2092 TC2 marks the receipt received when the second part brings the rest', async () => {
    const tenant = tenantAt(0);
    const expected = await receiptWithLines(tenant, ['86']);
    await firstPartKeepingFour(tenant, expected);
    await recompute(tenant, expected.id, await receiptVersion(tenant, expected.id));
    await partOf(tenant, {
      expected,
      confirmedAt: SECOND_PART_AT,
      confirmedOn: '2026-12-04',
      lines: [{ line: expected.lines[0], counted: '4' }],
    });

    await recompute(tenant, expected.id, await receiptVersion(tenant, expected.id));

    const stored = await inTenant(tenant, (tx) => findProgressOf(tx, expected.id));
    const receipt = await inTenant(tenant, (tx) => findExpectedReceipt(tx, expected.id));
    expect(stored[0]).toEqual(
      expect.objectContaining({
        stillExpectedValue: '0.000000',
        keptOpenSince: null,
      }),
    );
    expect(receipt?.status).toBe('received');
  });

  it('#2092 TC3 keeps the date of the first part that left a rest', async () => {
    const tenant = tenantAt(0);
    const expected = await receiptWithLines(tenant, ['86']);
    await firstPartKeepingFour(tenant, expected);
    await partOf(tenant, {
      expected,
      confirmedAt: SECOND_PART_AT,
      confirmedOn: '2026-12-04',
      lines: [{ line: expected.lines[0], counted: '3', keptOpen: '1' }],
    });

    await recompute(tenant, expected.id, await receiptVersion(tenant, expected.id));

    const stored = await inTenant(tenant, (tx) => findProgressOf(tx, expected.id));
    const receipt = await inTenant(tenant, (tx) => findExpectedReceipt(tx, expected.id));
    expect(stored[0]).toEqual(
      expect.objectContaining({
        receivedValue: '85.000000',
        stillExpectedValue: '1.000000',
        keptOpenSince: '2026-12-02',
      }),
    );
    expect(receipt?.status).toBe('submitted');
  });

  it('#2092 TC4 writes a row for a line the part did not name', async () => {
    const tenant = tenantAt(0);
    const expected = await receiptWithLines(tenant, ['86', '40']);
    await firstPartKeepingFour(tenant, expected);

    await recompute(tenant, expected.id, await receiptVersion(tenant, expected.id));

    const stored = await inTenant(tenant, (tx) => findProgressOf(tx, expected.id));
    const receipt = await inTenant(tenant, (tx) => findExpectedReceipt(tx, expected.id));
    const second = stored.find(
      (row) => row.expectedReceiptLineId === expected.lines[1]?.expectedLineId,
    );
    expect(second).toEqual(
      expect.objectContaining({
        declaredValue: '40.000000',
        receivedValue: '0.000000',
        closedValue: '0.000000',
        stillExpectedValue: '40.000000',
        keptOpenSince: '2026-12-02',
      }),
    );
    expect(receipt?.status).toBe('submitted');
  });

  it('#2092 TC5 marks the receipt received when the rest is closed', async () => {
    const tenant = tenantAt(0);
    const expected = await receiptWithLines(tenant, ['86']);
    await firstPartKeepingFour(tenant, expected);
    await recompute(tenant, expected.id, await receiptVersion(tenant, expected.id));
    const lineId = expected.lines[0]?.expectedLineId;
    if (!lineId) {
      throw new Error('The expected receipt needs a line.');
    }
    await inTenant(tenant, (tx) =>
      insertClosures(tx, {
        expectedReceipt: expected,
        lines: [
          {
            expectedReceiptLineId: lineId,
            quantityValue: '4',
            unit: 'EA',
            decision: 'claim',
            reasonCode: 'reason_a',
            note: null,
          },
        ],
        neededApproval: false,
        closedOn: '2026-12-05',
        stamp: { ...stampOf(tenant), at: CLOSED_AT },
      }),
    );

    await recompute(tenant, expected.id, await receiptVersion(tenant, expected.id));

    const stored = await inTenant(tenant, (tx) => findProgressOf(tx, expected.id));
    const receipt = await inTenant(tenant, (tx) => findExpectedReceipt(tx, expected.id));
    expect(stored[0]).toEqual(
      expect.objectContaining({
        closedValue: '4.000000',
        stillExpectedValue: '0.000000',
        keptOpenSince: null,
      }),
    );
    expect(receipt?.status).toBe('received');
  });

  it('#2092 TC6 adds the counts of two goods receipt lines of the same order line', async () => {
    const tenant = tenantAt(0);
    const expected = await receiptWithLines(tenant, ['86']);
    await partOf(tenant, {
      expected,
      lines: [
        { line: expected.lines[0], counted: '40', keptOpen: '1' },
        { line: expected.lines[0], counted: '42', keptOpen: '3' },
      ],
    });

    await recompute(tenant, expected.id, await receiptVersion(tenant, expected.id));

    const stored = await inTenant(tenant, (tx) => findProgressOf(tx, expected.id));
    expect(stored[0]).toEqual(
      expect.objectContaining({
        receivedValue: '82.000000',
        stillExpectedValue: '4.000000',
      }),
    );
  });

  it('#2092 TC7 reads a delivery confirmed before this change as nothing still expected', async () => {
    const tenant = tenantAt(0);
    const confirmedBefore = await receiptWithLines(tenant, ['86']);
    await firstPartKeepingFour(tenant, confirmedBefore);
    const untouched = await receiptWithLines(tenant, ['86', '40']);

    const before = await inTenant(tenant, (tx) => readStillExpected(tx, confirmedBefore.id));
    const declared = await inTenant(tenant, (tx) => readStillExpected(tx, untouched.id));

    expect(before).toEqual({
      beforeThisChange: true,
      lines: [
        expect.objectContaining({
          expectedReceiptLineId: confirmedBefore.lines[0]?.expectedLineId,
          stillExpected: '0',
        }),
      ],
    });
    expect(declared.beforeThisChange).toBe(false);
    expect(declared.lines.map((line) => line.stillExpected)).toEqual(['86', '40']);
  });

  it('#2092 TC8 writes no row and no audit row when nothing changed', async () => {
    const tenant = tenantAt(0);
    const expected = await receiptWithLines(tenant, ['86']);
    await firstPartKeepingFour(tenant, expected);
    const version = await receiptVersion(tenant, expected.id);
    await recompute(tenant, expected.id, version);
    const before = await inTenant(tenant, (tx) => findProgressOf(tx, expected.id));

    const again = await recompute(tenant, expected.id, version);

    const after = await inTenant(tenant, (tx) => findProgressOf(tx, expected.id));
    expect(again.auditedRows).toEqual([]);
    expect(after).toEqual(before);
    expect(await receiptVersion(tenant, expected.id)).toBe(version);
  });

  it('#2092 TC9 refuses a draft or voided expected receipt', async () => {
    const tenant = tenantAt(0);
    const writer = writerAt(tenant, 0);
    const draftId = await inTenant(tenant, (tx) =>
      insertExpectedReceipt(tx, writer, { status: 'draft' }),
    );
    const voidedId = await inTenant(tenant, (tx) =>
      insertExpectedReceipt(tx, writer, { status: 'voided' }),
    );

    await expect(recompute(tenant, draftId, 1)).rejects.toMatchObject({
      code: WriteErrorCode.invalid,
    });
    await expect(recompute(tenant, voidedId, 1)).rejects.toMatchObject({
      code: WriteErrorCode.invalid,
    });
  });

  it('#2092 TC10 refuses a stale version and writes nothing', async () => {
    const tenant = tenantAt(0);
    const expected = await receiptWithLines(tenant, ['86']);
    await firstPartKeepingFour(tenant, expected);
    const version = await receiptVersion(tenant, expected.id);

    await expect(recompute(tenant, expected.id, version + 1)).rejects.toMatchObject({
      code: WriteErrorCode.conflict,
    });

    const stored = await inTenant(tenant, (tx) => findProgressOf(tx, expected.id));
    const receipt = await inTenant(tenant, (tx) => findExpectedReceipt(tx, expected.id));
    expect(stored).toEqual([]);
    expect(receipt?.status).toBe('submitted');
    expect(receipt?.version).toBe(version);
  });
});
