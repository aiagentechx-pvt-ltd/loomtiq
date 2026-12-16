import {
  supplierPortalErrors,
  supplierPortalHomeSchema,
  supplierPortalLimits,
  type SupplierPortalHome,
} from '@loomtiq/contracts';
import { countDeclaredPackagesByType, findPurchaseOrderNumbers } from '../infra/read-queries';
import {
  findGatePassesOf,
  pageOpenOrdersOf,
  pageShipmentsOf,
} from '../infra/supplier-portal-queries';
import { refuseWith } from './errors';
import { named, readInScope, type PurchasingReadCaller } from './read-support';

/** The supplier's open orders and recent shipments (expected receipts with their gate pass), in a fixed number of statements. */
export async function readSupplierPortalHome(
  caller: PurchasingReadCaller,
): Promise<SupplierPortalHome> {
  const supplierId = caller.partyId;
  if (!supplierId) {
    return refuseWith(
      supplierPortalErrors.notASupplierUser,
      'partyId',
      `user ${caller.auth.userId} has no supplier`,
    );
  }
  return readInScope(caller, async (tx) => {
    const orders = await pageOpenOrdersOf(tx, supplierId, supplierPortalLimits.ordersShownMax);
    const receipts = await pageShipmentsOf(tx, supplierId, supplierPortalLimits.shipmentsShownMax);
    const ids = receipts.map((receipt) => receipt.id);
    const orderNumbers = await findPurchaseOrderNumbers(tx, ids);
    const packageCounts = await countDeclaredPackagesByType(tx, ids);
    const passes = await findGatePassesOf(tx, ids);
    const suppliers = await caller.ports.lookupSuppliers(tx, [supplierId]);
    return supplierPortalHomeSchema.parse({
      supplier: named(suppliers, supplierId),
      orders: orders.map(({ id, number, ...order }) => ({
        // A confirmed order always has a number; the fallback only satisfies the type.
        purchaseOrder: { id, number: number ?? '' },
        ...order,
      })),
      shipments: receipts.map((receipt) => {
        const pass = passes.find((entry) => entry.expectedReceiptId === receipt.id);
        return {
          expectedReceipt: { id: receipt.id, number: receipt.number, status: receipt.status },
          branchId: receipt.branchId,
          supplierDocumentRef: receipt.supplierDocumentRef,
          expectedArrivalDate: receipt.expectedArrivalDate,
          purchaseOrderNumbers: orderNumbers.get(receipt.id) ?? [],
          packageCount: (packageCounts.get(receipt.id) ?? []).reduce(
            (total, entry) => total + entry.count,
            0,
          ),
          vehicleRef: receipt.vehicleRef,
          gatePass: pass
            ? {
                gatePassId: pass.gatePassId,
                number: pass.number,
                issuedAt: pass.issuedAt.toISOString(),
              }
            : null,
        };
      }),
    });
  });
}
