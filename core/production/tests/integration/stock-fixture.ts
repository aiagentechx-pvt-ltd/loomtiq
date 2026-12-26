import {
  allocateCommand,
  closeMaterialRequestCommand,
  issueAgainstRequestCommand,
  issueHandlingUnitsToProductionCommand,
  issueToProductionCommand,
  openingBalanceCommand,
  readStock,
  receiveStockCommand,
  setTrackingDimensionsCommand,
  transferCommand,
  type InventoryPorts,
} from '@loomtiq/inventory';
import {
  createPlace,
  inventoryPorts,
  inventoryReader,
  readPorts,
  runInInventory,
  TODAY,
} from './inventory-fixture';
import { releaseNewOrder, type Wired } from './order-command-fixture';
import { branchOf } from './order-fixture';
import { items, refusalOf } from './recipe-command-fixture';
import { home } from './recipe-fixture';

const kilograms = (value: string) => ({ value, unit: 'KGM' });

/** Receives kilograms of an item into a new storage place, into a lot and for a document when they are given. */
export async function receive(
  itemId: string,
  value: string,
  {
    lot,
    sourceDocument = null,
  }: { lot?: object; sourceDocument?: { type: string; id: string; code: string } | null } = {},
): Promise<void> {
  const toLocationId = await createPlace('storage', `STORE-${itemId.slice(-8)}`);
  const command = receiveStockCommand({ branchId: branchOf(home()), ports: inventoryPorts });
  await runInInventory(command, {
    businessDate: TODAY,
    sourceDocument,
    lines: [{ itemId, variantId: null, quantity: kilograms(value), toLocationId, lot }],
  });
}

/** Holds stock for the lines of a request and gives the ids of the holds. */
export async function allocate(requestLineIds: readonly string[]): Promise<string[]> {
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

/** Closes a request as done, whatever is still open on it. */
export const closeRequest = (request: { materialRequestId: string; version: number }) =>
  runInInventory(closeMaterialRequestCommand({ branchId: branchOf(home()) }), request);

/** Keeps an item by lot, and in drums when it is said. Do this before the item has stock. */
export async function trackByLot(itemId: string, { inDrums = false } = {}): Promise<void> {
  const policy = { itemId, lotTracked: true, expiryRequired: false, handlingUnitTracked: inDrums };
  await runInInventory(setTrackingDimensionsCommand, policy);
}

/** Puts kilograms of an item down at a place, as its opening balance, and gives the stock key. */
export async function putDown(
  itemId: string,
  toLocationId: string,
  line: { value: string; unit?: string; status?: string; lot?: object; handlingUnit?: object },
): Promise<string> {
  const { value, unit = 'KGM', ...rest } = line;
  const command = openingBalanceCommand({ branchId: branchOf(home()), ports: inventoryPorts });
  const before = await stockAt(toLocationId);
  await runInInventory(command, {
    businessDate: TODAY,
    lines: [{ itemId, variantId: null, quantity: { value, unit }, toLocationId, ...rest }],
  });
  const known = new Set(before.map(({ stockKeyId }) => stockKeyId));
  const added = (await stockAt(toLocationId)).find(({ stockKeyId }) => !known.has(stockKeyId));
  if (added === undefined) {
    throw new Error('the opening balance made no new stock key');
  }
  return added.stockKeyId;
}

/** The store brings stock to a production place, for an order or for nothing it names: loose kilograms, or a whole handling unit. */
export async function bring(
  order: { readonly id: string; readonly number: string | null } | null,
  moved: { stockKeyId: string; value: string } | { handlingUnitId: string },
  toLocationId: string,
) {
  const factory = { branchId: branchOf(home()), ports: inventoryPorts };
  const sourceDocument = order && {
    type: 'production_order',
    id: order.id,
    code: order.number,
  };
  const envelope = { businessDate: TODAY, sourceDocument };
  if ('handlingUnitId' in moved) {
    const { handlingUnitId } = moved;
    const lines = [{ handlingUnitId, toLocationId }];
    return runInInventory(issueHandlingUnitsToProductionCommand(factory), { ...envelope, lines });
  }
  const { stockKeyId, value } = moved;
  const lines = [{ stockKeyId, quantity: kilograms(value), toLocationId }];
  return runInInventory(issueToProductionCommand(factory), { ...envelope, lines });
}

/** What lies at a place now. */
export async function stockAt(locationId: string) {
  const { rows } = await readStock(inventoryReader(), readPorts, { locationId });
  return rows;
}

/** Inventory refuses to add to a lot when the manufacture date that is stated is not the one it has. */
export async function expectLotDate(
  { itemId, code, unit }: { itemId: string; code: string; unit?: string },
  manufactureDate: string,
): Promise<void> {
  const placeId = await createPlace('storage', 'OPENING-1');
  const addTo = (date: string) =>
    putDown(itemId, placeId, { value: '1', unit, lot: { code, manufactureDate: date } });
  expect(await refusalOf(addTo('2026-12-31'))).toMatchObject({
    fields: [{ field: 'lines.0.lot.manufactureDate' }],
  });
  await addTo(manufactureDate);
}

/** Moves the first stock at a place to another place, as a person does it in inventory. */
export async function moveStock(fromPlaceId: string, toLocationId: string): Promise<void> {
  const [stock] = await stockAt(fromPlaceId);
  if (stock === undefined) {
    throw new Error(`No stock at ${fromPlaceId} to move.`);
  }
  const { stockKeyId, onHand: quantity } = stock;
  await runInInventory(transferCommand({ branchId: branchOf(home()), ports: inventoryPorts }), {
    businessDate: TODAY,
    lines: [{ stockKeyId, quantity, toLocationId }],
  });
}
