import { receivedUnitErrors } from '@loomtiq/contracts';
import type { AppDatabase } from '@loomtiq/db';
import { findItemIdOfDeclaredPackage } from '../infra/package-scan-queries';
import { refuseWith } from './errors';
import type { PurchasingPorts } from './ports';

type TrackingPorts = Pick<PurchasingPorts, 'itemsKeptInUnits' | 'lookupItems'>;

/**
 * An item that is not kept in handling units has no unit to scan onto a pallet, and confirm would
 * refuse it. The host's policy read says so at the first scan instead. A host that gives no such
 * port is not checked, and the check at confirm stays because the policy can change after a scan.
 */
export async function assertItemKeptInUnits(
  tx: AppDatabase,
  ports: TrackingPorts,
  declaredPackage: { id: string; label: string },
): Promise<void> {
  if (ports.itemsKeptInUnits === undefined) {
    return;
  }
  const itemId = await findItemIdOfDeclaredPackage(tx, declaredPackage.id);
  if (itemId === null) {
    throw new Error(`Package ${declaredPackage.id} has no order line item to check.`);
  }
  const kept = await ports.itemsKeptInUnits(tx, [itemId]);
  if (kept.get(itemId) !== false) {
    return;
  }
  const item = (await ports.lookupItems(tx, [itemId])).get(itemId);
  refuseWith(
    receivedUnitErrors.itemNotKeptInUnits,
    'packageId',
    `${item?.code ?? itemId}, package ${declaredPackage.label}`,
  );
}
