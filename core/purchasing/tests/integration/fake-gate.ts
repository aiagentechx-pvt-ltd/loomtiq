import type { GateArrival, GateVisit, PurchasingPorts } from '../../index';

function byGateIn(visit: GateVisit, other: GateVisit): number {
  const gateInDifference = visit.gateInAt.getTime() - other.gateInAt.getTime();
  if (gateInDifference !== 0) {
    return gateInDifference;
  }
  return visit.gateVisitId < other.gateVisitId ? -1 : 1;
}

/** Stands in for the gate module: visits the test sets, found by any of their expected receipts. */
export class FakeGate {
  private readonly arrivals = new Map<string, GateArrival>();
  private readonly visitsByReceipt = new Map<string, GateVisit[]>();

  /** One visit that names these expected receipts; each of them finds it. */
  addVisit(visit: GateArrival): void {
    for (const expectedReceiptId of visit.expectedReceiptIds) {
      this.arrivals.set(expectedReceiptId, visit);
      const visits = this.visitsByReceipt.get(expectedReceiptId) ?? [];
      visits.push(visit);
      visits.sort(byGateIn);
      this.visitsByReceipt.set(expectedReceiptId, visits);
    }
  }

  ports(): Pick<PurchasingPorts, 'findGateArrivals'> {
    return {
      findGateArrivals: (_tx, expectedReceiptIds) =>
        Promise.resolve(
          new Map(
            expectedReceiptIds.flatMap((id) => {
              const arrival = this.arrivals.get(id);
              return arrival ? [[id, arrival] as const] : [];
            }),
          ),
        ),
    };
  }

  /** Every visit of each expected receipt, oldest gate-in first. */
  visitsPorts(): Pick<PurchasingPorts, 'findGateVisitsOfReceipts'> {
    return {
      findGateVisitsOfReceipts: (_tx, expectedReceiptIds) =>
        Promise.resolve(
          new Map(
            expectedReceiptIds.flatMap((id) => {
              const visits = this.visitsByReceipt.get(id);
              return visits && visits.length > 0 ? [[id, visits] as const] : [];
            }),
          ),
        ),
    };
  }
}
