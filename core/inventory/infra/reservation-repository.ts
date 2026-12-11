import { eq, inArray } from 'drizzle-orm';
import type { AppDatabase } from '@loomtiq/db';
import { stampInsert, type WriteStamp } from '@loomtiq/write';
import { reservation } from './material-request-schema';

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
