import { executeCommand } from '../../src';
import { uuidv7 } from '@loomtiq/db';
import type { SeededUser } from '@loomtiq/testing';
import { commandReceipt } from '../../infra/schema';
import { pruneReceiptBatch, receiptCutoff, RECEIPT_PRUNE_BATCH_SIZE } from '../../src';
import {
  asTenant,
  body,
  callerOf,
  corporateUser,
  database,
  fixtureCommand,
} from './command-fixture';

const now = new Date('2026-12-22T10:30:00.000Z');
const INSERT_CHUNK = 1_000;
const MILLISECONDS_PER_DAY = 86_400_000;
const DOCUMENT_COMMAND = 'write.document_import';

function daysBefore(days: number): Date {
  return new Date(now.getTime() - days * MILLISECONDS_PER_DAY);
}

async function seedReceipts(
  user: SeededUser,
  ages: readonly number[],
  commandType = 'write.fixture',
): Promise<string[]> {
  const rows = ages.map((age) => ({
    tenantId: user.tenantId,
    commandId: uuidv7(),
    commandType,
    payloadHash: 'a'.repeat(64),
    result: { ok: true },
    createdAt: daysBefore(age),
  }));
  for (let start = 0; start < rows.length; start += INSERT_CHUNK) {
    const chunk = rows.slice(start, start + INSERT_CHUNK);
    await asTenant(user, (tx) => tx.insert(commandReceipt).values(chunk));
  }
  return rows.map((row) => row.commandId);
}

async function remaining(user: SeededUser): Promise<string[]> {
  const rows = await asTenant(user, (tx) =>
    tx.select({ commandId: commandReceipt.commandId }).from(commandReceipt),
  );
  return rows.map((row) => row.commandId);
}

describe('WRT-R02 receipt pruning', () => {
  beforeEach(async () => {
    await database.reset();
  });

  it('WRT-R02 TC1 a batch deletes only receipts older than 90 days', async () => {
    const user = corporateUser(0);
    const [old100, old91, edge90, fresh89] = await seedReceipts(user, [100, 91, 90, 89]);
    const deleted = await asTenant(user, (tx) => pruneReceiptBatch(tx, now));
    expect(deleted).toBe(2);
    expect((await remaining(user)).sort()).toEqual([edge90, fresh89].sort());
    expect(await remaining(user)).not.toContain(old100);
    expect(await remaining(user)).not.toContain(old91);
  });

  it('WRT-R02 TC2 a receipt exactly at the cut-off stays', async () => {
    const user = corporateUser(0);
    const [atCutoff] = await seedReceipts(user, [90]);
    expect(receiptCutoff(now).getTime()).toBe(daysBefore(90).getTime());
    expect(await asTenant(user, (tx) => pruneReceiptBatch(tx, now))).toBe(0);
    expect(await remaining(user)).toEqual([atCutoff]);
  });

  it('WRT-R02 TC3 a batch for tenant A leaves tenant B expired receipts', async () => {
    const a = corporateUser(0);
    const b = corporateUser(1);
    await seedReceipts(a, [100, 120]);
    const bIds = await seedReceipts(b, [100, 120]);
    expect(await asTenant(a, (tx) => pruneReceiptBatch(tx, now))).toBe(2);
    expect((await remaining(b)).sort()).toEqual([...bIds].sort());
  });

  it('WRT-R02 TC4 a session with no tenant deletes nothing and does not fail', async () => {
    const user = corporateUser(0);
    const ids = await seedReceipts(user, [100, 120]);
    expect(await pruneReceiptBatch(database.app, now)).toBe(0);
    expect((await remaining(user)).sort()).toEqual([...ids].sort());
  });

  it('WRT-R02 TC5 2,500 expired receipts go in batches of 1,000, 1,000, 500, 0', async () => {
    const user = corporateUser(0);
    await seedReceipts(
      user,
      Array.from({ length: 2_500 }, () => 100),
    );
    const sizes: number[] = [];
    for (let batch = 0; batch < 4; batch += 1) {
      sizes.push(await asTenant(user, (tx) => pruneReceiptBatch(tx, now)));
    }
    expect(RECEIPT_PRUNE_BATCH_SIZE).toBe(1_000);
    expect(sizes).toEqual([1_000, 1_000, 500, 0]);
  });

  it('WRT-R02 TC5 a configured batch size and retention are honoured', async () => {
    const user = corporateUser(0);
    await seedReceipts(user, [40, 40, 40, 10]);
    const deleted = await asTenant(user, (tx) =>
      pruneReceiptBatch(tx, now, { retentionDays: 30, batchSize: 2 }),
    );
    expect(deleted).toBe(2);
    expect(await remaining(user)).toHaveLength(2);
  });

  it('WRT-R02 TC5 the oldest receipts go first', async () => {
    const user = corporateUser(0);
    const [oldest, , newest] = await seedReceipts(user, [200, 150, 100]);
    expect(await asTenant(user, (tx) => pruneReceiptBatch(tx, now, { batchSize: 1 }))).toBe(1);
    const left = await remaining(user);
    expect(left).not.toContain(oldest);
    expect(left).toContain(newest);
  });

  it('WRT-R02 TC6 a pruned command id runs the handler again', async () => {
    const user = corporateUser(0);
    const commandId = uuidv7();
    const command = fixtureCommand();
    const caller = await callerOf(user);
    await executeCommand(caller, command, body(commandId));
    await asTenant(user, (tx) => pruneReceiptBatch(tx, daysAfterNow(100)));
    await executeCommand(caller, command, body(commandId));
    expect(command.calls()).toBe(2);
  });

  it('WRT-R02 TC7 a receipt inside the window still replays', async () => {
    const user = corporateUser(0);
    const commandId = uuidv7();
    const command = fixtureCommand();
    const caller = await callerOf(user);
    await executeCommand(caller, command, body(commandId));
    await asTenant(user, (tx) => pruneReceiptBatch(tx, daysAfterNow(89)));
    await executeCommand(caller, command, body(commandId));
    expect(command.calls()).toBe(1);
  });

  it('#530 TC1 an expired receipt of a kept command type stays', async () => {
    const user = corporateUser(0);
    const [document] = await seedReceipts(user, [400], DOCUMENT_COMMAND);
    await seedReceipts(user, [100, 91]);
    const deleted = await asTenant(user, (tx) =>
      pruneReceiptBatch(tx, now, { keepCommandTypes: [DOCUMENT_COMMAND] }),
    );
    expect(deleted).toBe(2);
    expect(await remaining(user)).toEqual([document]);
  });

  it('#530 TC2 kept receipts older than the rest do not use up the batch', async () => {
    const user = corporateUser(0);
    const documents = await seedReceipts(user, [400, 400, 400], DOCUMENT_COMMAND);
    await seedReceipts(user, [100, 100]);
    const deleted = await asTenant(user, (tx) =>
      pruneReceiptBatch(tx, now, { batchSize: 2, keepCommandTypes: [DOCUMENT_COMMAND] }),
    );
    expect(deleted).toBe(2);
    expect((await remaining(user)).sort()).toEqual([...documents].sort());
  });
});

function daysAfterNow(days: number): Date {
  return new Date(Date.now() + days * MILLISECONDS_PER_DAY);
}
