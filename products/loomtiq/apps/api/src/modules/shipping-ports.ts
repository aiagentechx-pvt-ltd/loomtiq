import {
  dispatchErrors,
  inventoryCommandErrors,
  shelfLifeErrors,
  stockCountErrors,
} from '@loomtiq/contracts';
import {
  describeHandlingUnits,
  describeStockLife,
  describeStockLines,
  InventoryRefusal,
  lockStockToShip,
  shipCommand,
  shipHandlingUnitsCommand,
  type InventoryHttpPorts,
  type InventoryRefusalCode,
  type ReadShelfLifeRules,
} from '@loomtiq/inventory';
import { companyIdOfBranch } from '@loomtiq/org';
import { ShippingRefusal, type ShippingPorts } from '@loomtiq/shipping';

type DispatchRefusal = ConstructorParameters<typeof ShippingRefusal>[0];

/** The nested inventory refusals the guard can act on, in shipping's words. */
const DISPATCH_REFUSAL_OF = new Map<InventoryRefusalCode, DispatchRefusal>([
  [inventoryCommandErrors.insufficientStock.code, dispatchErrors.dispatchStockGone],
  [stockCountErrors.stockFrozen.code, dispatchErrors.dispatchPlaceCounting],
  // Gate-out checks the life first; this is a lot that expired as the day changed meanwhile.
  [shelfLifeErrors.stockExpired.code, shelfLifeErrors.stockExpired],
]);

/**
 * Without this the guard would see a plain `WRITE-001` on a field the gate-out screen does not
 * have. Inventory's own detail (the stock key and what it holds, or the count and the place) is
 * kept. Every other error passes unchanged, and each is rethrown, so the gate-out rolls back (R17).
 */
function rethrowAsDispatchRefusal(error: unknown): never {
  if (!(error instanceof InventoryRefusal)) {
    throw error;
  }
  const refusal = DISPATCH_REFUSAL_OF.get(error.refusalCode);
  if (!refusal) {
    throw error;
  }
  const detail = error.fields?.[0]?.message ?? error.refusalCode;
  throw new ShippingRefusal(refusal, 'dispatchId', detail);
}

/**
 * Shipping's ports over inventory, org and the shelf-life settings. Nested commands run under the
 * caller's own rights.
 */
export function shippingPorts(
  inventory: InventoryHttpPorts,
  readShelfLifeRules: ReadShelfLifeRules,
): ShippingPorts {
  return {
    companyOfBranch: companyIdOfBranch,
    describeStockLines: (tx, stockKeyIds) => describeStockLines(tx, inventory, stockKeyIds),
    describeHandlingUnits,
    describeStockLife,
    dispatchMinimumLife: async (tx, asked) =>
      (await readShelfLifeRules(tx, asked)).dispatchMinimumLife,
    entryDecimals: inventory.entryDecimals,
    lockStockToShip,
    shipStock: (call) =>
      call
        .executeNested(
          shipCommand({
            branchId: call.branchId,
            ports: inventory,
            // Checked when the dispatch was made: a branch connected since then stops no loaded truck.
            quantitiesAlreadyChecked: true,
          }),
          call.command,
        )
        .catch(rethrowAsDispatchRefusal),
    shipUnits: (call) =>
      call
        .executeNested(
          shipHandlingUnitsCommand({ branchId: call.branchId, ports: inventory }),
          call.command,
        )
        .catch(rethrowAsDispatchRefusal),
  };
}
