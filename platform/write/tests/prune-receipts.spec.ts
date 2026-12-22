import type { AppDatabase } from '@loomtiq/db';
import { COMMAND_RECEIPT_RETENTION_DAYS, pruneReceiptBatch, receiptCutoff } from '../src';

describe('receipt pruning', () => {
  const now = new Date('2026-12-22T10:30:00.000Z');

  it('WRT-R02 TC9 the cut-off is exactly 90 days before now in UTC', () => {
    expect(COMMAND_RECEIPT_RETENTION_DAYS).toBe(90);
    expect(receiptCutoff(now).toISOString()).toBe('2026-09-23T10:30:00.000Z');
  });

  it('WRT-R02 TC9 a configured retention moves the cut-off', () => {
    expect(receiptCutoff(now, 30).toISOString()).toBe('2026-11-22T10:30:00.000Z');
  });

  it('WRT-R02 TC9 a retention or batch size that is not a positive whole number is refused', async () => {
    const tx = {} as AppDatabase;
    await expect(pruneReceiptBatch(tx, now, { retentionDays: 0 })).rejects.toThrow();
    await expect(pruneReceiptBatch(tx, now, { batchSize: 1.5 })).rejects.toThrow();
    await expect(pruneReceiptBatch(tx, now, { batchSize: -1 })).rejects.toThrow();
  });
});
