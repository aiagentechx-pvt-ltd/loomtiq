import { permissionKey } from '@loomtiq/auth';
import { gateStopReasonsPackSchema, type GatePorts, type VehicleArrival } from '@loomtiq/gate';
import {
  goodsReceiptSave,
  listGatePasses as listInboundPasses,
  readExpectedReceiptsByIds,
  type PurchasingPorts,
} from '@loomtiq/purchasing';
import { listGatePasses as listOutboundPasses } from '@loomtiq/shipping';
import type { FloorPushEvent } from '../push/floor-push';
import { readPackTopic, wordsByCode } from './pack-source';

/** The people who receive goods at a branch hear when a vehicle checks in at its gate. */
const VEHICLE_ARRIVED_PERMISSION = permissionKey(goodsReceiptSave);

/** Gate's ports. A pack without stop reasons has none, so no vehicle can be held in that edition. */
export function gatePorts({
  floorPush,
  packRoot,
  lookupSuppliers,
}: {
  readonly floorPush: ((event: FloorPushEvent) => Promise<void>) | undefined;
  readonly packRoot: string;
  readonly lookupSuppliers: PurchasingPorts['lookupSuppliers'];
}): GatePorts & Pick<Required<GatePorts>, 'stopReasons' | 'stopReasonLabels'> {
  const topicFile = { folder: 'gate', fileName: 'stop-reasons.json' };
  const reasons = readPackTopic(packRoot, topicFile, gateStopReasonsPackSchema)?.reasons ?? [];
  return {
    stopReasons: () => reasons,
    stopReasonLabels: wordsByCode(reasons, packRoot, 'gate stop reason'),
    ...(floorPush && {
      vehicleArrived: (arrival: VehicleArrival) =>
        floorPush({
          tenantId: arrival.tenantId,
          branchId: arrival.branchId,
          permissionKey: VEHICLE_ARRIVED_PERMISSION,
          eventKey: 'vehicle_arrived',
          eventId: arrival.gateVisitId,
          variables: { vehicle: arrival.vehicleRef },
          screen: 'gate.arrivals',
        }),
    }),
    inboundGatePasses: (tx, page) => listInboundPasses(tx, { lookupSuppliers }, page),
    outboundGatePasses: listOutboundPasses,
    lookupExpectedReceipts: async (tx, ids) => {
      const rows = await readExpectedReceiptsByIds(tx, ids);
      return new Map(
        rows.map((row) => [
          row.id,
          { id: row.id, number: row.number, status: row.status, branchId: row.branchId },
        ]),
      );
    },
  };
}
