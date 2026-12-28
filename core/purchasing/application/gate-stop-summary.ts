import type { GateStopSummary, HeldStop } from '@loomtiq/contracts';
import type { AppDatabase } from '@loomtiq/db';
import { heldSeconds } from '../domain/waiting-charge';
import type { GateArrival, PurchasingPorts } from './ports';

type StopPorts = Pick<PurchasingPorts, 'findNewestGateStops' | 'gateStopReasonLabels'>;

/** The newest stop at the gate of each expected receipt, with its reason in words, in one call. */
export async function gateStopsOf(
  ports: StopPorts,
  tx: AppDatabase,
  expectedReceiptIds: readonly string[],
): Promise<ReadonlyMap<string, GateStopSummary>> {
  if (!ports.findNewestGateStops) {
    return new Map();
  }
  const stops = await ports.findNewestGateStops(tx, expectedReceiptIds);
  return new Map(
    [...stops].map(([expectedReceiptId, stop]) => [
      expectedReceiptId,
      {
        gateStopId: stop.gateStopId,
        status: stop.status,
        reasonCode: stop.reasonCode,
        reasonLabel: ports.gateStopReasonLabels?.get(stop.reasonCode) ?? null,
        stoppedAt: stop.stoppedAt.toISOString(),
        decidedAt: stop.decidedAt?.toISOString() ?? null,
      },
    ]),
  );
}

/** The stop a visit was let in from, with the time held until its gate-in. Null when let in at once. */
export function heldStopOf(
  visit: GateArrival,
  reasonLabels: PurchasingPorts['gateStopReasonLabels'],
): HeldStop | null {
  const stop = visit.letInFromStop;
  if (!stop) {
    return null;
  }
  return {
    gateStopId: stop.gateStopId,
    reasonCode: stop.reasonCode,
    reasonLabel: reasonLabels?.get(stop.reasonCode) ?? null,
    stoppedAt: stop.stoppedAt.toISOString(),
    heldSeconds: heldSeconds(stop.stoppedAt, visit.gateInAt),
  };
}
