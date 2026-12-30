import type { AppDatabase } from '@loomtiq/db';
import { pageGatePasses, type GatePassPage } from '../infra/gate-pass-queries';
import type { PurchasingPorts } from './ports';
import { named } from './read-support';

/** One inbound gate pass, as the register of all passes lists it. */
export interface InboundGatePassEntry {
  readonly gatePassId: string;
  readonly number: string;
  readonly vehicleRef: string;
  readonly driverName: string;
  readonly sealRef: string | null;
  /** The supplier's name. */
  readonly partyName: string;
  /** The expected receipt the pass was issued for. */
  readonly document: { readonly id: string; readonly number: string | null };
  readonly paperRef: string | null;
  readonly issuedAt: Date;
  /** Its expected receipt was voided, so the pass lets no vehicle in. */
  readonly isCancelled: boolean;
}

/**
 * The inbound passes of one branch, newest first, in the caller's scope: one statement for the
 * passes and one port call for the suppliers' names, however many passes there are.
 */
export async function listGatePasses(
  tx: AppDatabase,
  { lookupSuppliers }: Pick<PurchasingPorts, 'lookupSuppliers'>,
  page: GatePassPage,
): Promise<InboundGatePassEntry[]> {
  const passes = await pageGatePasses(tx, page);
  const suppliers = await lookupSuppliers(tx, [...new Set(passes.map((pass) => pass.supplierId))]);
  return passes.map((pass) => ({
    gatePassId: pass.gatePassId,
    number: pass.number,
    vehicleRef: pass.vehicleRef,
    driverName: pass.driverName,
    sealRef: pass.sealRef,
    partyName: named(suppliers, pass.supplierId).name,
    document: { id: pass.expectedReceiptId, number: pass.expectedReceiptNumber },
    paperRef: pass.supplierDocumentRef,
    issuedAt: pass.issuedAt,
    isCancelled: pass.expectedReceiptStatus === 'voided',
  }));
}
