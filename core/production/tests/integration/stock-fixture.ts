import {
  allocateCommand,
  cancelMaterialRequestCommand,
  issueAgainstRequestCommand,
  receiveStockCommand,
  type InventoryPorts,
} from '@loomtiq/inventory';
import { createPlace, inventoryPorts, runInInventory, TODAY } from './inventory-fixture';
import { releaseNewOrder, type Wired } from './order-command-fixture';
import { branchOf } from './order-fixture';
import { items } from './recipe-command-fixture';
import { home } from './recipe-fixture';

const kilograms = (value: string) => ({ value, unit: 'KGM' });

/** Receives kilograms of an item into a new storage place. */
async function receive(itemId: string, value: string): Promise<void> {
  const toLocationId = await createPlace('storage', `STORE-${itemId.slice(-8)}`);
  const command = receiveStockCommand({ branchId: branchOf(home()), ports: inventoryPorts });
  await runInInventory(command, {
    businessDate: TODAY,
    sourceDocument: null,
    lines: [{ itemId, variantId: null, quantity: kilograms(value), toLocationId }],
  });
}

/** Holds stock for the lines of a request and gives the ids of the holds. */
async function allocate(requestLineIds: readonly string[]): Promise<string[]> {
  const policy = {
    id: 'policy_a',
    version: 1,
    messageKey: 'inventory.allocation.policy.policyA',
    consistency: 'none' as const,
    order: ['first_in' as const],
  };
  const allocationPolicy = () => ({ defaultPolicyId: policy.id, policies: [policy] });
  const { unitCodes, branchToday } = inventoryPorts;
  const command = allocateCommand({
    branchId: branchOf(home()),
    ports: { unitCodes, branchToday, allocationPolicy },
  });
  const { lines } = await runInInventory(command, { businessDate: TODAY, requestLineIds });
  return lines.flatMap(({ taken }) => taken.map(({ reservationId }) => reservationId));
}

/** A released order with 100 kilograms of the binder held for it, and an issue of 40 of them. */
export async function releaseWithHeldStock(wired: Wired) {
  await receive(items.binder.id, '100');
  const { body, request } = await releaseNewOrder(wired);
  const [reservationId] = await allocate(request.lines.map(({ lineId }) => lineId));
  if (reservationId === undefined) {
    throw new Error('inventory held no stock');
  }
  const { materialRequestId } = request;
  return { body, request, toIssue: { materialRequestId, reservationId, value: '40' } };
}

/** A store issues kilograms from one hold of a request. */
export const issue = (
  held: { materialRequestId: string; reservationId: string; value: string },
  change: Partial<InventoryPorts> = {},
) =>
  runInInventory(
    issueAgainstRequestCommand({
      branchId: branchOf(home()),
      ports: { ...inventoryPorts, ...change },
    }),
    {
      businessDate: TODAY,
      materialRequestId: held.materialRequestId,
      lines: [{ reservationId: held.reservationId, quantity: kilograms(held.value) }],
    },
  );

/** The store cancels a request in inventory's own screen. */
export const cancelInStore = (request: { materialRequestId: string; expectedVersion: number }) =>
  runInInventory(cancelMaterialRequestCommand({ branchId: branchOf(home()) }), {
    ...request,
    reasonCode: 'not_needed',
  });
