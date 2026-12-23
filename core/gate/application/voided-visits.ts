import type { expectedReceiptStatuses } from '@loomtiq/contracts';
import type { AppDatabase } from '@loomtiq/db';
import type { AuditedRow, WriteStamp } from '@loomtiq/write';
import {
  findOnSiteReceiptLinksOfVehicle,
  recordVisitsGateOut,
} from '../infra/gate-visit-repository';
import type { GatePorts } from './ports';

const VOIDED = 'voided' satisfies (typeof expectedReceiptStatuses)[number];

/** What a visit's audit says when the vehicle leaves, whoever recorded it. */
export function gateOutAuditRow(visit: {
  gateVisitId: string;
  branchId: string;
  at: Date;
}): AuditedRow {
  return {
    entity: 'gate_visit',
    entityId: visit.gateVisitId,
    action: 'update',
    branchId: visit.branchId,
    fields: [{ field: 'gate_out_at', before: null, after: visit.at.toISOString() }],
  };
}

/**
 * Gates out the vehicle's visits whose expected receipts are all voided. A voided receipt cannot
 * move its visit to the one that replaced it, so the vehicle is recorded in again and would count
 * twice. A visit with a receipt that is live, or not visible here, stays on site.
 */
export async function gateOutVoidedVisits(
  tx: AppDatabase,
  vehicle: {
    branchId: string;
    vehicleRef: string;
    stamp: WriteStamp;
    lookupExpectedReceipts: GatePorts['lookupExpectedReceipts'];
  },
): Promise<AuditedRow[]> {
  const { branchId, stamp } = vehicle;
  const links = await findOnSiteReceiptLinksOfVehicle(tx, vehicle);
  if (links.length === 0) {
    return [];
  }
  const receipts = await vehicle.lookupExpectedReceipts(tx, [
    ...new Set(links.map((link) => link.expectedReceiptId)),
  ]);
  const keptVisitIds = new Set(
    links
      .filter((link) => receipts.get(link.expectedReceiptId)?.status !== VOIDED)
      .map((link) => link.gateVisitId),
  );
  const voidedVisitIds = [...new Set(links.map((link) => link.gateVisitId))].filter(
    (id) => !keptVisitIds.has(id),
  );
  if (voidedVisitIds.length === 0) {
    return [];
  }
  const left = await recordVisitsGateOut(tx, { gateVisitIds: voidedVisitIds, branchId, stamp });
  return left.map(({ gateVisitId }) => gateOutAuditRow({ gateVisitId, branchId, at: stamp.at }));
}
