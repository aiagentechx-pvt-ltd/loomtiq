import { and, eq } from 'drizzle-orm';
import { uuidv7 } from '@loomtiq/db';
import { asUser, auditEntryProbe, useTestDatabase } from '@loomtiq/testing';
import { executeCommand } from '@loomtiq/write';
import { receiveStockCommand, setInspectionRequiredCommand } from '../../index';
import { movement } from '../../infra/schema';
import {
  balanceOf,
  branchId,
  callerOf,
  clerk,
  countRows,
  ports,
  runCommand,
  seedItem,
  seedLocation,
  unitCodeOf,
  useFixtureDatabase,
} from './inventory-fixtures';

const HELD = { status: 'quality_hold', statusReason: 'awaiting_qc' };
const TEN = { value: '10', unit: 'NAR' };

async function setInspectionRequired(itemId: string, inspectionRequired: boolean) {
  await runCommand(setInspectionRequiredCommand, {
    commandId: uuidv7(),
    itemId,
    inspectionRequired,
  });
}

function line(itemId: string, toLocationId: string, holdForInspection?: boolean) {
  return { itemId, variantId: null, quantity: TEN, toLocationId, holdForInspection };
}

function receiptBody(lines: unknown[]) {
  return {
    commandId: uuidv7(),
    businessDate: '2026-12-20',
    sourceDocument: { type: 'goods_receipt', id: null, code: 'GR-HOLD' },
    lines,
  };
}

async function receive(body: unknown) {
  const command = receiveStockCommand({ branchId: branchId(), ports });
  return executeCommand(await callerOf(clerk()), command, body);
}

/** The audited fields of one movement: one audited row is one entity with its fields. */
async function movementAuditFields(movementId: string): Promise<string[]> {
  const rows = await asUser(database, clerk(), (tx) =>
    tx
      .select({ fieldName: auditEntryProbe.fieldName })
      .from(auditEntryProbe)
      .where(and(eq(auditEntryProbe.entity, 'movement'), eq(auditEntryProbe.entityId, movementId))),
  );
  return rows.map((row) => row.fieldName).sort();
}

const database = useTestDatabase();
useFixtureDatabase(database);

describe('receive stock marked for inspection', () => {
  beforeEach(async () => {
    await database.reset();
    unitCodeOf.clear();
  });

  it('#829 TC1 holds a marked line of an item with no hold policy', async () => {
    const itemId = await seedItem({ unit: 'NAR' });
    const bin = await seedLocation('receiving');
    const { data: posted } = await receive(receiptBody([line(itemId, bin, true)]));
    expect(posted.lines[0]).toMatchObject(HELD);
  });

  it('#829 TC2 holds a marked line in a quality location when the policy says no', async () => {
    const itemId = await seedItem({ unit: 'NAR' });
    await setInspectionRequired(itemId, false);
    const bin = await seedLocation('quality');
    const { data: posted } = await receive(receiptBody([line(itemId, bin, true)]));
    expect(posted.lines[0]).toMatchObject(HELD);
  });

  it('#829 TC3 leaves the policy to decide when the line is not marked', async () => {
    const heldItem = await seedItem({ unit: 'NAR' });
    await setInspectionRequired(heldItem, true);
    const freeItem = await seedItem({ unit: 'NAR' });
    const bin = await seedLocation('receiving');
    const { data: posted } = await receive(
      receiptBody([line(heldItem, bin), line(freeItem, bin, false)]),
    );
    expect(posted.lines[0]).toMatchObject(HELD);
    expect(posted.lines[1]).toMatchObject({ status: 'available', statusReason: null });
  });

  it('#829 TC4 gives two lines of one item and place two balance keys when one is marked', async () => {
    const itemId = await seedItem({ unit: 'NAR' });
    const bin = await seedLocation('receiving');
    const { data: posted } = await receive(
      receiptBody([line(itemId, bin, true), line(itemId, bin)]),
    );
    const [held, free] = posted.lines;
    expect(held).toMatchObject(HELD);
    expect(free).toMatchObject({ status: 'available', statusReason: null });
    expect(held?.toStockKeyId).not.toBe(free?.toStockKeyId);
    expect(await balanceOf(held?.toStockKeyId ?? '')).toBe('10.000000');
    expect(await balanceOf(free?.toStockKeyId ?? '')).toBe('10.000000');
  });

  it('#829 TC5 returns the stored result for a replay and refuses the same id with another body', async () => {
    const itemId = await seedItem({ unit: 'NAR' });
    const bin = await seedLocation('receiving');
    const body = receiptBody([line(itemId, bin, true)]);
    const first = await receive(body);
    const replay = await receive(body);
    expect(replay.data).toEqual(first.data);
    expect(await countRows(movement)).toBe(1);
    const changed = { ...receiptBody([line(itemId, bin)]), commandId: body.commandId };
    await expect(receive(changed)).rejects.toMatchObject({ code: 'idempotency_conflict' });
  });

  it('#829 TC6 audits the one movement of a marked receipt with no new field', async () => {
    const itemId = await seedItem({ unit: 'NAR' });
    const bin = await seedLocation('receiving');
    const { data: posted } = await receive(receiptBody([line(itemId, bin, true)]));
    expect(await movementAuditFields(posted.movementId)).toEqual([
      'line_count',
      'movement_type',
      'source_document_code',
      'write_outcome',
    ]);
  });
});
