import type { GateStopStatus } from '@loomtiq/contracts';
import type { AppDatabase } from '@loomtiq/db';
import { findStopLinksOfReceipts } from '../infra/gate-stop-repository';
import { findGateArrivals, type GateArrival } from './arrivals';

/** The newest stop that names an expected receipt. */
export interface NewestGateStop {
  readonly gateStopId: string;
  readonly status: GateStopStatus;
  readonly reasonCode: string;
  readonly stoppedAt: Date;
  /** Null while the vehicle is held. */
  readonly decidedAt: Date | null;
}

/** The id breaks a tie in the same instant: ids are UUIDv7, so the larger one is later. */
function isNewer(stop: NewestGateStop, other: NewestGateStop): boolean {
  const difference = stop.stoppedAt.getTime() - other.stoppedAt.getTime();
  return difference > 0 || (difference === 0 && stop.gateStopId > other.gateStopId);
}

/** A stop has ended when its vehicle was let in, or when a vehicle came in with the receipt since. */
function hasEndedBy(stop: NewestGateStop, visit: GateArrival | undefined): boolean {
  return stop.status === 'let_in' || (visit !== undefined && visit.gateInAt >= stop.stoppedAt);
}

/**
 * The newest stop of each expected receipt id, in the caller's scope, while the vehicle is held
 * or was turned away and no newer visit exists. An expected receipt without one is left out. The host hands this to purchasing.
 */
export async function findNewestGateStops(
  tx: AppDatabase,
  expectedReceiptIds: readonly string[],
): Promise<ReadonlyMap<string, NewestGateStop>> {
  if (expectedReceiptIds.length === 0) {
    return new Map();
  }
  const newestStops = new Map<string, NewestGateStop>();
  for (const { expectedReceiptId, ...stop } of await findStopLinksOfReceipts(
    tx,
    expectedReceiptIds,
  )) {
    const newest = newestStops.get(expectedReceiptId);
    if (!newest || isNewer(stop, newest)) {
      newestStops.set(expectedReceiptId, stop);
    }
  }
  const visits = await findGateArrivals(tx, [...newestStops.keys()]);
  return new Map(
    [...newestStops].filter(([receiptId, stop]) => !hasEndedBy(stop, visits.get(receiptId))),
  );
}
