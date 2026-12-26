import type { GateArrival, NewestGateStop, PurchasingPorts } from '../../index';

/** Stands in for the gate module: visits the test sets, found by any of their expected receipts. */
export class FakeGate {
  private readonly arrivals = new Map<string, GateArrival>();
  private readonly newestStops = new Map<string, NewestGateStop>();

  /** One visit that names these expected receipts; each of them finds it. */
  addVisit(visit: GateArrival): void {
    for (const expectedReceiptId of visit.expectedReceiptIds) {
      this.arrivals.set(expectedReceiptId, visit);
      this.newestStops.delete(expectedReceiptId);
    }
  }

  /** A vehicle stopped with this expected receipt. As in gate, a later visit takes the stop away. */
  addStop(expectedReceiptId: string, stop: NewestGateStop): void {
    this.newestStops.set(expectedReceiptId, stop);
  }

  /** The port a host may leave out: the newest stops of the receipts asked. */
  findNewestGateStops: NonNullable<PurchasingPorts['findNewestGateStops']> = (_tx, ids) =>
    Promise.resolve(new Map([...this.newestStops].filter(([id]) => ids.includes(id))));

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
