import { eq } from 'drizzle-orm';
import type { AppDatabase } from '@loomtiq/db';
import { gatePass } from './gate-pass-schema';

/** The pass issued for an expected receipt, or null before issue. */
export async function findGatePassByExpectedReceipt(tx: AppDatabase, expectedReceiptId: string) {
  const rows = await tx
    .select()
    .from(gatePass)
    .where(eq(gatePass.expectedReceiptId, expectedReceiptId))
    .limit(1);
  return rows[0] ?? null;
}

/** The pass a scanned code names, or null when no pass in scope has it. The code is already lower case. */
export async function findGatePassByCode(tx: AppDatabase, passCode: string) {
  const rows = await tx.select().from(gatePass).where(eq(gatePass.passCode, passCode)).limit(1);
  return rows[0] ?? null;
}
