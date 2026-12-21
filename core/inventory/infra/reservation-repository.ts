import { and, eq, inArray } from 'drizzle-orm';
import type { AppDatabase } from '@loomtiq/db';
import { stampInsert, stampUpdate, type WriteStamp } from '@loomtiq/write';
import { materialRequestLine, reservation } from './material-request-schema';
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

export function findReleasableReservationsOfRequest(
  tx: AppDatabase,
  materialRequestId: string,
): Promise<ReleasableReservation[]> {
  const lineIds = tx
    .select({ id: materialRequestLine.id })
    .from(materialRequestLine)
    .where(eq(materialRequestLine.materialRequestId, materialRequestId));
  return releasableWhere(tx, inArray(reservation.materialRequestLineId, lineIds));
}

/** Writes new quantities on a reservation, only if the stored version is still the one read. */
async function updateReservationRow(
  tx: AppDatabase,
  input: {
    current: ReleasableReservation;
    quantities: { releasedBase: string } | { consumedBase: string };
    stamp: WriteStamp;
  },
): Promise<'conflict' | 'ok'> {
  const updated = await tx
    .update(reservation)
    .set({
      ...input.quantities,
      ...stampUpdate({ ...input.stamp, version: input.current.version + 1 }),
    })
    .where(
      and(eq(reservation.id, input.current.id), eq(reservation.version, input.current.version)),
    )
    .returning({ id: reservation.id });
  return updated.length === 0 ? 'conflict' : 'ok';
}

/** Lets the rest of a reservation go, only if the stored version is still the one read. */
export function releaseReservationRow(
  tx: AppDatabase,
  input: { current: ReleasableReservation; releasedBase: string; stamp: WriteStamp },
): Promise<'conflict' | 'ok'> {
  const { current, releasedBase, stamp } = input;
  return updateReservationRow(tx, { current, quantities: { releasedBase }, stamp });
}

/** Records issued quantity on a reservation, only if the stored version is still the one read. */
export function consumeReservationRow(
  tx: AppDatabase,
  input: { current: ReleasableReservation; consumedBase: string; stamp: WriteStamp },
): Promise<'conflict' | 'ok'> {
  const { current, consumedBase, stamp } = input;
  return updateReservationRow(tx, { current, quantities: { consumedBase }, stamp });
}
