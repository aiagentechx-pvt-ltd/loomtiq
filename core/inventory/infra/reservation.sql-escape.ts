import { sql } from 'drizzle-orm';
import type { AppDatabase } from '@loomtiq/db';
import type { WriteStamp } from '@loomtiq/write';

/** New issued and released totals of a reservation, and the version they were worked out from. */
export interface ReservationChange {
  readonly id: string;
  readonly version: number;
  /** Decimal strings in the item's base unit. */
  readonly consumedBase: string;
  readonly releasedBase: string;
}

/**
 * Writes the new totals of many reservations and returns the ids written. A row whose version is no
 * longer the one read is left alone and is missing from the answer.
 *
 * It is raw because an update of many rows, each with its own values and its own version check, is
 * not something the query builder has (CTO office review). Every value is a bound parameter. The
 * caller has locked the rows in the module's lock order, so the order here does not matter.
 */
export async function updateReservations(
  tx: AppDatabase,
  input: { readonly stamp: WriteStamp; readonly changes: readonly ReservationChange[] },
): Promise<ReadonlySet<string>> {
  const { stamp, changes } = input;
  const ids = sql.param(changes.map((change) => change.id));
  const result = await tx.execute<{ id: string }>(sql`
    update inventory.reservation as reservation
       set consumed_base = change.consumed_base,
           released_base = change.released_base,
           version       = reservation.version + 1,
           updated_at    = ${stamp.at},
           updated_by    = ${stamp.actorId}
      from unnest(
             ${ids}::uuid[],
             ${sql.param(changes.map((change) => change.version))}::integer[],
             ${sql.param(changes.map((change) => change.consumedBase))}::numeric[],
             ${sql.param(changes.map((change) => change.releasedBase))}::numeric[]
           ) as change (id, version, consumed_base, released_base)
     where reservation.tenant_id = ${stamp.tenantId}
       and reservation.id        = any(${ids}::uuid[])
       and reservation.id        = change.id
       and reservation.version   = change.version
    returning reservation.id
  `);
  return new Set(result.rows.map((row) => row.id));
}
