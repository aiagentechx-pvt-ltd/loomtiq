import type { GateArrival, PurchasingPorts } from '../../index';

/** Stands in for the gate module: visits the test sets, found by any of their expected receipts. */
export class FakeGate {
  private readonly arrivals = new Map<string, GateArrival>();

  /** One visit that names these expected receipts; each of them finds it. */
  addVisit(visit: GateArrival): void {
    for (const expectedReceiptId of visit.expectedReceiptIds) {
      this.arrivals.set(expectedReceiptId, visit);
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
}
