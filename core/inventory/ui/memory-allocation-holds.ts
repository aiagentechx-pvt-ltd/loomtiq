import type {
  AllocationHold,
  AllocationHoldPage,
  AllocationHoldQuery,
  MaterialRequest,
  ReservationRow,
} from '@loomtiq/contracts';
import { memoryPage } from '@loomtiq/ui/form';

/** Open reservations as the board's holds, oldest first. */
export function memoryHolds(
  reservations: readonly ReservationRow[],
  requestOf: (requestLineId: string) => MaterialRequest,
  query: AllocationHoldQuery,
): AllocationHoldPage {
  const rows = reservations
    .filter((row) => row.state === 'open')
    .map((row) => holdOf(row, requestOf(row.requestLineId)))
    .sort((left, right) => left.reservedAt.localeCompare(right.reservedAt));
  return memoryPage(rows, query.pageToken, query.pageSize);
}

function holdOf(row: ReservationRow, request: MaterialRequest): AllocationHold {
  return {
    reservationId: row.reservationId,
    materialRequestId: request.materialRequestId,
    number: request.number,
    item: row.item,
    lot: null,
    quantity: row.reserved,
    reservedAt: row.reservedAt,
    reservedBy: row.reservedBy,
  };
}
