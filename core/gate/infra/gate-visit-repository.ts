import { and, eq, inArray } from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';
import { uuidv7, type AppDatabase } from '@loomtiq/db';
import { stampInsert, type WriteStamp } from '@loomtiq/write';
import { gateVisit, gateVisitExpectedReceipt } from './schema';

export interface NewGateVisit {
  branchId: string;
  vehicleRef: string;
  driverName: string;
  expectedReceiptIds: readonly string[];
  recordedBy: { id: string; name: string };
  /** Its instant is the gate-in. */
  stamp: WriteStamp;
}

/** One visit that names a wanted expected receipt, with one expected receipt of that same visit. */
export interface VisitLinkRow {
  wantedReceiptId: string;
  gateVisitId: string;
  gateInAt: Date;
  gateOutAt: Date | null;
  visitReceiptId: string;
}

/** Writes the visit and one link per expected receipt, all on site. Returns the visit id. */
export async function insertGateVisit(tx: AppDatabase, visit: NewGateVisit): Promise<string> {
  const id = uuidv7();
  const stamp = stampInsert({ ...visit.stamp, version: 1 });
  await tx.insert(gateVisit).values({
    ...stamp,
    id,
    branchId: visit.branchId,
    vehicleRef: visit.vehicleRef,
    driverName: visit.driverName,
    gateInAt: visit.stamp.at,
    recordedById: visit.recordedBy.id,
    recordedByName: visit.recordedBy.name,
  });
  await tx.insert(gateVisitExpectedReceipt).values(
    visit.expectedReceiptIds.map((expectedReceiptId) => ({
      ...stamp,
      id: uuidv7(),
      branchId: visit.branchId,
      gateVisitId: id,
      expectedReceiptId,
      onSite: true,
    })),
  );
  return id;
}

/** Every visit that names one of these expected receipts, with all the expected receipts of each visit. One query. */
export function findVisitLinks(
  tx: AppDatabase,
  expectedReceiptIds: readonly string[],
): Promise<VisitLinkRow[]> {
  const wanted = gateVisitExpectedReceipt;
  const sibling = alias(gateVisitExpectedReceipt, 'sibling');
  return tx
    .select({
      wantedReceiptId: wanted.expectedReceiptId,
      gateVisitId: gateVisit.id,
      gateInAt: gateVisit.gateInAt,
      gateOutAt: gateVisit.gateOutAt,
      visitReceiptId: sibling.expectedReceiptId,
    })
    .from(wanted)
    .innerJoin(
      gateVisit,
      and(eq(gateVisit.tenantId, wanted.tenantId), eq(gateVisit.id, wanted.gateVisitId)),
    )
    .innerJoin(
      sibling,
      and(eq(sibling.tenantId, gateVisit.tenantId), eq(sibling.gateVisitId, gateVisit.id)),
    )
    .where(inArray(wanted.expectedReceiptId, [...expectedReceiptIds]));
}
