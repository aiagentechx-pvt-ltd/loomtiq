import type { AppDatabase } from '@loomtiq/db';
import { pageGatePasses, type GatePassPage } from '../infra/dispatch-queries';

/** One outbound gate pass, as the register of all passes lists it. */
export interface OutboundGatePassEntry {
  /** The dispatch's id: a dispatch has one pass. */
  readonly gatePassId: string;
  readonly number: string;
  readonly vehicleRef: string;
  readonly driverName: string;
  readonly sealRef: string | null;
  /** The customer's name. */
  readonly partyName: string;
  /** The dispatch the pass belongs to. */
  readonly document: { readonly id: string; readonly number: string };
  readonly paperRef: string | null;
  readonly issuedAt: Date;
  readonly isCancelled: boolean;
  /** Null until the dispatch has gone through the gate. */
  readonly leftAt: Date | null;
}

/** The outbound passes of one branch, newest first, in the caller's scope. One statement. */
export async function listGatePasses(
  tx: AppDatabase,
  page: GatePassPage,
): Promise<OutboundGatePassEntry[]> {
  const dispatches = await pageGatePasses(tx, page);
  return dispatches.map((row) => ({
    gatePassId: row.id,
    number: row.passNumber,
    vehicleRef: row.vehicleRef,
    driverName: row.driverName,
    sealRef: row.sealRef,
    partyName: row.customerName,
    document: { id: row.id, number: row.number },
    paperRef: row.deliveryNoteRef,
    issuedAt: row.createdAt,
    isCancelled: row.status === 'cancelled',
    leftAt: row.shippedAt,
  }));
}
