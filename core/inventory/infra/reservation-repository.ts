import { and, asc, eq, inArray } from 'drizzle-orm';
import type { AppDatabase } from '@loomtiq/db';
import { stampInsert, type WriteStamp } from '@loomtiq/write';
import { materialRequestLine, reservation } from './material-request-schema';
import { updateReservations, type ReservationChange } from './reservation.sql-escape';
import { itemCopy, stockKey } from './schema';

export interface ReservationRecord {
  id: string;
  branchId: string;
  materialRequestLineId: string;
  stockKeyId: string;
  reservedBase: string;
  consumedBase: string;
  releasedBase: string;
  policyId: string;
  policyVersion: number;
}

export interface NewReservation {
  id: string;
  branchId: string;
  materialRequestLineId: string;
  stockKeyId: string;
  reservedBase: string;
  /** Set only when the stock is issued in the same command (a whole-unit issue). */
  consumedBase?: string;
  policyId: string;
  policyVersion: number;
  reservedByName: string;
}

const recordColumns = {
  id: reservation.id,
  branchId: reservation.branchId,
  materialRequestLineId: reservation.materialRequestLineId,
  stockKeyId: reservation.stockKeyId,
  reservedBase: reservation.reservedBase,
  consumedBase: reservation.consumedBase,
  releasedBase: reservation.releasedBase,
  policyId: reservation.policyId,
  policyVersion: reservation.policyVersion,
};

export async function insertReservations(
  tx: AppDatabase,
  input: { stamp: WriteStamp; reservations: readonly NewReservation[] },
): Promise<void> {
  if (input.reservations.length === 0) {
    return;
  }
  await tx
    .insert(reservation)
    .values(input.reservations.map((row) => ({ ...stampInsert(input.stamp), ...row })));
}

export function findReservations(
  tx: AppDatabase,
  ids: readonly string[],
): Promise<ReservationRecord[]> {
  return tx
    .select(recordColumns)
    .from(reservation)
    .where(inArray(reservation.id, [...ids]));
}

export function findReservationsOfLine(
  tx: AppDatabase,
  requestLineId: string,
): Promise<ReservationRecord[]> {
  return tx
    .select(recordColumns)
    .from(reservation)
    .where(eq(reservation.materialRequestLineId, requestLineId));
}

/** A reservation as read for release: its version and the base unit of its stock's item. */
export interface ReleasableReservation extends ReservationRecord {
  version: number;
  baseUnitId: string;
}

const releasableColumns = {
  ...recordColumns,
  version: reservation.version,
  baseUnitId: itemCopy.baseUnitId,
};

function releasableWhere(tx: AppDatabase, condition: ReturnType<typeof inArray>) {
  return tx
    .select(releasableColumns)
    .from(reservation)
    .innerJoin(stockKey, eq(stockKey.id, reservation.stockKeyId))
    .innerJoin(
      itemCopy,
      and(eq(itemCopy.tenantId, stockKey.tenantId), eq(itemCopy.id, stockKey.itemId)),
    )
    .where(condition);
}

export function findReleasableReservations(
  tx: AppDatabase,
  ids: readonly string[],
): Promise<ReleasableReservation[]> {
  return releasableWhere(tx, inArray(reservation.id, [...ids]));
}

function ofRequestCondition(tx: AppDatabase, materialRequestId: string) {
  const lineIds = tx
    .select({ id: materialRequestLine.id })
    .from(materialRequestLine)
    .where(eq(materialRequestLine.materialRequestId, materialRequestId));
  return inArray(reservation.materialRequestLineId, lineIds);
}

export function findReleasableReservationsOfRequest(
  tx: AppDatabase,
  materialRequestId: string,
): Promise<ReleasableReservation[]> {
  return releasableWhere(tx, ofRequestCondition(tx, materialRequestId));
}

/** Locks a request's reservations by stock key id, then reservation id, and reads them under the lock. */
export async function lockReservationsOfRequest(
  tx: AppDatabase,
  materialRequestId: string,
): Promise<ReleasableReservation[]> {
  await tx
    .select({ id: reservation.id })
    .from(reservation)
    .where(ofRequestCondition(tx, materialRequestId))
    .orderBy(asc(reservation.stockKeyId), asc(reservation.id))
    .for('no key update');
  return findReleasableReservationsOfRequest(tx, materialRequestId);
}

/**
 * Locks the reservations by stock key id, then reservation id, and writes their new totals. Returns
 * the ids written: a reservation changed since it was read is not among them.
 */
export async function changeReservations(
  tx: AppDatabase,
  input: { readonly stamp: WriteStamp; readonly changes: readonly ReservationChange[] },
): Promise<ReadonlySet<string>> {
  if (input.changes.length === 0) {
    return new Set();
  }
  const ids = input.changes.map((change) => change.id);
  await tx
    .select({ id: reservation.id })
    .from(reservation)
    .where(inArray(reservation.id, ids))
    .orderBy(asc(reservation.stockKeyId), asc(reservation.id))
    .for('no key update');
  return updateReservations(tx, input);
}
