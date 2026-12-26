import type { AppDatabase } from '@loomtiq/db';
import { findVisitLinks } from '../infra/gate-visit-repository';

/** The newest visit that names an expected receipt. */
export interface GateArrival {
  readonly gateVisitId: string;
  readonly gateInAt: Date;
  /** Null while the vehicle is on site. */
  readonly gateOutAt: Date | null;
  /** Every expected receipt of the visit, the asked one included. */
  readonly expectedReceiptIds: readonly string[];
  /** The stop the vehicle was let in from. Null for a vehicle that was not held. */
  readonly letInFromStop: {
    readonly gateStopId: string;
    readonly reasonCode: string;
    readonly stoppedAt: Date;
  } | null;
}

interface VisitBeingRead extends Omit<GateArrival, 'expectedReceiptIds'> {
  expectedReceiptIds: Set<string>;
}

/** The id breaks a tie in the same instant: ids are UUIDv7, so the larger one is later. */
function isNewer(visit: VisitBeingRead, other: VisitBeingRead): boolean {
  const gateInDifference = visit.gateInAt.getTime() - other.gateInAt.getTime();
  return gateInDifference > 0 || (gateInDifference === 0 && visit.gateVisitId > other.gateVisitId);
}

/**
 * The newest visit for each expected receipt id, in the caller's scope. An expected receipt with no
 * visit is left out. The host hands this to purchasing, which never reads gate tables.
 */
export async function findGateArrivals(
  tx: AppDatabase,
  expectedReceiptIds: readonly string[],
): Promise<ReadonlyMap<string, GateArrival>> {
  if (expectedReceiptIds.length === 0) {
    return new Map();
  }
  const visits = new Map<string, VisitBeingRead>();
  const newestVisit = new Map<string, VisitBeingRead>();
  for (const row of await findVisitLinks(tx, expectedReceiptIds)) {
    const visit = visits.get(row.gateVisitId) ?? {
      gateVisitId: row.gateVisitId,
      gateInAt: row.gateInAt,
      gateOutAt: row.gateOutAt,
      expectedReceiptIds: new Set<string>(),
      letInFromStop: row.letInFromStop,
    };
    visits.set(visit.gateVisitId, visit);
    visit.expectedReceiptIds.add(row.visitReceiptId);
    const newest = newestVisit.get(row.wantedReceiptId);
    if (!newest || isNewer(visit, newest)) {
      newestVisit.set(row.wantedReceiptId, visit);
    }
  }
  return new Map(
    [...newestVisit].map(([receiptId, visit]) => [
      receiptId,
      { ...visit, expectedReceiptIds: [...visit.expectedReceiptIds] },
    ]),
  );
}
