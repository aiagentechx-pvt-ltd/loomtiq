import { and, desc, eq, ilike, lt, lte, or } from 'drizzle-orm';
import type { AppDatabase } from '@loomtiq/db';
import { gatePass } from './gate-pass-schema';
import { containsPattern } from './read-queries';
import { expectedReceipt } from './schema';

/** Which passes of a branch to list, newest first. */
export interface GatePassPage {
  readonly branchId: string;
  /** Only passes that come after this one in newest-first order. The id breaks a tie in one instant. */
  readonly after?: { readonly issuedAt: Date; readonly gatePassId: string } | undefined;
  readonly search?: string | undefined;
  readonly limit: number;
}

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

function comesAfter(after: GatePassPage['after']) {
  return after === undefined
    ? undefined
    : // The bound repeats the first term so that issued_at can be an index condition.
      and(
        lte(gatePass.issuedAt, after.issuedAt),
        or(
          lt(gatePass.issuedAt, after.issuedAt),
          and(eq(gatePass.issuedAt, after.issuedAt), lt(gatePass.id, after.gatePassId)),
        ),
      );
}

function matches(search: string | undefined) {
  if (search === undefined) {
    return undefined;
  }
  const pattern = containsPattern(search);
  return or(
    ilike(gatePass.number, pattern),
    ilike(gatePass.vehicleRef, pattern),
    ilike(expectedReceipt.number, pattern),
    ilike(expectedReceipt.supplierDocumentRef, pattern),
  );
}

/** One page of a branch's passes with their expected receipts, newest first. One statement. */
export function pageGatePasses(tx: AppDatabase, page: GatePassPage) {
  return tx
    .select({
      gatePassId: gatePass.id,
      number: gatePass.number,
      vehicleRef: gatePass.vehicleRef,
      driverName: gatePass.driverName,
      sealRef: gatePass.sealRef,
      issuedAt: gatePass.issuedAt,
      expectedReceiptId: expectedReceipt.id,
      expectedReceiptNumber: expectedReceipt.number,
      expectedReceiptStatus: expectedReceipt.status,
      supplierId: expectedReceipt.supplierId,
      supplierDocumentRef: expectedReceipt.supplierDocumentRef,
    })
    .from(gatePass)
    .innerJoin(expectedReceipt, eq(expectedReceipt.id, gatePass.expectedReceiptId))
    .where(and(eq(gatePass.branchId, page.branchId), comesAfter(page.after), matches(page.search)))
    .orderBy(desc(gatePass.issuedAt), desc(gatePass.id))
    .limit(page.limit);
}
