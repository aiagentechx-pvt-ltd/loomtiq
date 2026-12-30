import { and, count, desc, eq, inArray, isNull, lt, lte, or, sql } from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';
import type { GateVisitDetails } from '@loomtiq/contracts';
import { uuidv7, type AppDatabase } from '@loomtiq/db';
import { stampInsert, stampUpdate, type WriteStamp } from '@loomtiq/write';
import type { OnSiteCursor } from '../domain/page-cursor';
import {
  gateStop,
  gateVisit,
  gateVisitCheck,
  gateVisitExpectedReceipt,
  gateVisitPhoto,
} from './schema';
import { clearDoorOfVisits } from './visit-door-repository';

export interface NewGateVisit {
  branchId: string;
  vehicleRef: string;
  driverName: string;
  /** Written here only: the visit changes once, at gate-out, and never its details. */
  details: GateVisitDetails;
  expectedReceiptIds: readonly string[];
  /** The stop this vehicle was let in from. Null for one that was not held. */
  gateStopId: string | null;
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
  /** The stop the visit was let in from. Null for a vehicle that was not held. */
  letInFromStop: { gateStopId: string; reasonCode: string; stoppedAt: Date } | null;
}

/** Writes the visit, one link per expected receipt (all on site), and each check and photo it came with. Returns the visit id. */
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
    gateStopId: visit.gateStopId,
    recordedById: visit.recordedBy.id,
    recordedByName: visit.recordedBy.name,
    driverPhone: visit.details.driverPhone,
    containerRef: visit.details.containerRef,
    sealRef: visit.details.sealRef,
    invoiceRef: visit.details.invoiceRef,
    deliveryNoteRef: visit.details.deliveryNoteRef,
    grossWeightValue: visit.details.grossWeight?.value ?? null,
    grossWeightUnit: visit.details.grossWeight?.unit ?? null,
    invoiceGrossWeightValue: visit.details.invoiceGrossWeight?.value ?? null,
    invoiceGrossWeightUnit: visit.details.invoiceGrossWeight?.unit ?? null,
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
  if (visit.details.checks.length > 0) {
    await tx.insert(gateVisitCheck).values(
      visit.details.checks.map((answer) => ({
        ...stamp,
        id: uuidv7(),
        branchId: visit.branchId,
        gateVisitId: id,
        checkKey: answer.key,
        passed: answer.passed,
      })),
    );
  }
  if (visit.details.photoFileIds.length > 0) {
    await tx.insert(gateVisitPhoto).values(
      visit.details.photoFileIds.map((attachmentId) => ({
        ...stamp,
        id: uuidv7(),
        branchId: visit.branchId,
        gateVisitId: id,
        attachmentId,
      })),
    );
  }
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
      letInFromStop: {
        gateStopId: gateStop.id,
        reasonCode: gateStop.reasonCode,
        stoppedAt: gateStop.stoppedAt,
      },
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
    .leftJoin(
      gateStop,
      and(eq(gateStop.tenantId, gateVisit.tenantId), eq(gateStop.id, gateVisit.gateStopId)),
    )
    .where(inArray(wanted.expectedReceiptId, [...expectedReceiptIds]));
}

/** A visit as the screen shows it, without its expected receipts. */
export interface VisitRow {
  id: string;
  branchId: string;
  vehicleRef: string;
  driverName: string;
  gateInAt: Date;
  gateOutAt: Date | null;
  recordedById: string;
  recordedByName: string;
  driverPhone: string | null;
  containerRef: string | null;
  sealRef: string | null;
  invoiceRef: string | null;
  deliveryNoteRef: string | null;
  grossWeightValue: string | null;
  grossWeightUnit: string | null;
  invoiceGrossWeightValue: string | null;
  invoiceGrossWeightUnit: string | null;
  gateStopId: string | null;
}

export interface ReceiptLinkRow {
  gateVisitId: string;
  expectedReceiptId: string;
}

export interface VisitCheckRow {
  gateVisitId: string;
  checkKey: string;
  passed: boolean;
}

export interface VisitPhotoRow {
  gateVisitId: string;
  attachmentId: string;
}

const visitColumns = {
  id: gateVisit.id,
  branchId: gateVisit.branchId,
  vehicleRef: gateVisit.vehicleRef,
  driverName: gateVisit.driverName,
  gateInAt: gateVisit.gateInAt,
  gateOutAt: gateVisit.gateOutAt,
  recordedById: gateVisit.recordedById,
  recordedByName: gateVisit.recordedByName,
  driverPhone: gateVisit.driverPhone,
  containerRef: gateVisit.containerRef,
  sealRef: gateVisit.sealRef,
  invoiceRef: gateVisit.invoiceRef,
  deliveryNoteRef: gateVisit.deliveryNoteRef,
  grossWeightValue: gateVisit.grossWeightValue,
  grossWeightUnit: gateVisit.grossWeightUnit,
  invoiceGrossWeightValue: gateVisit.invoiceGrossWeightValue,
  invoiceGrossWeightUnit: gateVisit.invoiceGrossWeightUnit,
  gateStopId: gateVisit.gateStopId,
};

/** The rows that come after the cursor in newest-first order; every row when there is no cursor. */
function startsAfter(cursor: OnSiteCursor | undefined) {
  if (cursor === undefined) {
    return undefined;
  }
  const gateInAt = new Date(cursor.gateInAt);
  // The bound repeats the first term of the row comparison so gate_in_at is an index condition.
  return and(
    lte(gateVisit.gateInAt, gateInAt),
    or(
      lt(gateVisit.gateInAt, gateInAt),
      and(eq(gateVisit.gateInAt, gateInAt), lt(gateVisit.id, cursor.gateVisitId)),
    ),
  );
}

const isOnSiteAt = (branchId: string) =>
  and(eq(gateVisit.branchId, branchId), isNull(gateVisit.gateOutAt));

/** The visits of a branch that have not left, newest gate-in first; the id breaks a tie (UUIDv7 grows with time). */
export function findOnSiteVisits(
  tx: AppDatabase,
  page: { branchId: string; after: OnSiteCursor | undefined; limit: number },
): Promise<VisitRow[]> {
  return tx
    .select(visitColumns)
    .from(gateVisit)
    .where(and(isOnSiteAt(page.branchId), startsAfter(page.after)))
    .orderBy(desc(gateVisit.gateInAt), desc(gateVisit.id))
    .limit(page.limit);
}

/** How many visits are on site at a branch, whatever page is being read. One query. */
export async function countOnSiteVisits(tx: AppDatabase, branchId: string): Promise<number> {
  const [row] = await tx.select({ onSite: count() }).from(gateVisit).where(isOnSiteAt(branchId));
  if (!row) {
    throw new Error(`The count of visits on site at branch ${branchId} was not read.`);
  }
  return row.onSite;
}

export async function findVisitById(tx: AppDatabase, id: string): Promise<VisitRow | undefined> {
  const [row] = await tx.select(visitColumns).from(gateVisit).where(eq(gateVisit.id, id));
  return row;
}

/**
 * The visit of this branch, held until the transaction ends; undefined when the id is unknown or of
 * another branch. The caller holds the lock of the door already, if it takes one.
 */
export async function lockVisit(
  tx: AppDatabase,
  target: { branchId: string; gateVisitId: string },
): Promise<Pick<VisitRow, 'gateOutAt'> | undefined> {
  const [visit] = await tx
    .select({ gateOutAt: gateVisit.gateOutAt })
    .from(gateVisit)
    .where(and(eq(gateVisit.branchId, target.branchId), eq(gateVisit.id, target.gateVisitId)))
    .for('update');
  return visit;
}

/** The expected receipts of these visits, in the order they were linked. One query. */
export function findReceiptLinks(
  tx: AppDatabase,
  gateVisitIds: readonly string[],
): Promise<ReceiptLinkRow[]> {
  return tx
    .select({
      gateVisitId: gateVisitExpectedReceipt.gateVisitId,
      expectedReceiptId: gateVisitExpectedReceipt.expectedReceiptId,
    })
    .from(gateVisitExpectedReceipt)
    .where(inArray(gateVisitExpectedReceipt.gateVisitId, [...gateVisitIds]))
    .orderBy(gateVisitExpectedReceipt.id);
}

/** Those of these expected receipts that are on a vehicle that has not left. One query. */
export async function findOnSiteReceiptIds(
  tx: AppDatabase,
  expectedReceiptIds: readonly string[],
): Promise<string[]> {
  const links = await tx
    .select({ expectedReceiptId: gateVisitExpectedReceipt.expectedReceiptId })
    .from(gateVisitExpectedReceipt)
    .where(
      and(
        inArray(gateVisitExpectedReceipt.expectedReceiptId, [...expectedReceiptIds]),
        eq(gateVisitExpectedReceipt.onSite, true),
      ),
    );
  return links.map((link) => link.expectedReceiptId);
}

/** The expected receipts of every visit this vehicle has on site at the branch. One query. */
export function findOnSiteReceiptLinksOfVehicle(
  tx: AppDatabase,
  vehicle: { branchId: string; vehicleRef: string },
): Promise<ReceiptLinkRow[]> {
  return tx
    .select({
      gateVisitId: gateVisitExpectedReceipt.gateVisitId,
      expectedReceiptId: gateVisitExpectedReceipt.expectedReceiptId,
    })
    .from(gateVisit)
    .innerJoin(
      gateVisitExpectedReceipt,
      and(
        eq(gateVisitExpectedReceipt.tenantId, gateVisit.tenantId),
        eq(gateVisitExpectedReceipt.gateVisitId, gateVisit.id),
      ),
    )
    .where(
      and(
        eq(gateVisit.branchId, vehicle.branchId),
        eq(gateVisit.vehicleRef, vehicle.vehicleRef),
        isNull(gateVisit.gateOutAt),
      ),
    );
}

/** The checks of these visits, in the order they were sent. One query. */
export function findVisitChecks(
  tx: AppDatabase,
  gateVisitIds: readonly string[],
): Promise<VisitCheckRow[]> {
  return tx
    .select({
      gateVisitId: gateVisitCheck.gateVisitId,
      checkKey: gateVisitCheck.checkKey,
      passed: gateVisitCheck.passed,
    })
    .from(gateVisitCheck)
    .where(inArray(gateVisitCheck.gateVisitId, [...gateVisitIds]))
    .orderBy(gateVisitCheck.id);
}

/** The photo ids of these visits, in the order they were sent. One query. */
export function findVisitPhotos(
  tx: AppDatabase,
  gateVisitIds: readonly string[],
): Promise<VisitPhotoRow[]> {
  return tx
    .select({ gateVisitId: gateVisitPhoto.gateVisitId, attachmentId: gateVisitPhoto.attachmentId })
    .from(gateVisitPhoto)
    .where(inArray(gateVisitPhoto.gateVisitId, [...gateVisitIds]))
    .orderBy(gateVisitPhoto.id);
}

/**
 * Sets the gate-out of the visits of this branch that are still on site, and frees their doors, and
 * their expected receipts for a new visit. The state is the guard: returns only the visits that left
 * now, each with its gate-in.
 */
export async function recordVisitsGateOut(
  tx: AppDatabase,
  target: { gateVisitIds: readonly string[]; branchId: string; stamp: WriteStamp },
): Promise<{ gateVisitId: string; gateInAt: Date }[]> {
  const stamp = stampUpdate(target.stamp);
  const left = await tx
    .update(gateVisit)
    .set({ ...stamp, gateOutAt: target.stamp.at, version: sql`${gateVisit.version} + 1` })
    .where(
      and(
        inArray(gateVisit.id, [...target.gateVisitIds]),
        eq(gateVisit.branchId, target.branchId),
        isNull(gateVisit.gateOutAt),
      ),
    )
    .returning({ gateVisitId: gateVisit.id, gateInAt: gateVisit.gateInAt });
  if (left.length === 0) {
    return [];
  }
  await tx
    .update(gateVisitExpectedReceipt)
    .set({ ...stamp, onSite: false, version: sql`${gateVisitExpectedReceipt.version} + 1` })
    .where(
      inArray(
        gateVisitExpectedReceipt.gateVisitId,
        left.map((visit) => visit.gateVisitId),
      ),
    );
  await clearDoorOfVisits(tx, {
    gateVisitIds: left.map((visit) => visit.gateVisitId),
    stamp: target.stamp,
  });
  return left;
}
