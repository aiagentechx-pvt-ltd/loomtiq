import { uuidv7 } from '@loomtiq/db';
import {
  openingBalanceCommand,
  setTrackingDimensionsCommand,
  unpackCommand,
} from '@loomtiq/inventory';
import { createItemVariant } from '@loomtiq/master-data';
import { executeCommand, type WriteCaller } from '@loomtiq/write';
import type { ModulePorts } from '../modules/ports';
import { demoFinishedGoods, demoItemsKeptInUnits, demoItemsTrackedByLot } from './seed-data';
import { masterDeps, type SeedActor } from './seed-context';
import { idOf, quantityOf } from './seed-issue';

interface FinishedGoodsSeedInput {
  readonly actor: SeedActor;
  readonly ports: ModulePorts;
  readonly caller: WriteCaller;
  readonly branchId: string;
  readonly itemIds: Readonly<Record<string, string>>;
  readonly locationIds: Readonly<Record<string, string>>;
  readonly today: string;
}

/**
 * Turns tracking on for the items kept in handling units and the items tracked by lot. It must come
 * before any of them has stock: the change is refused once stock would be stranded without a unit or
 * a lot.
 */
export async function trackDemoItems(
  caller: WriteCaller,
  itemIds: Readonly<Record<string, string>>,
): Promise<void> {
  const keptInUnits = new Set<string>(demoItemsKeptInUnits);
  const trackedByLot = new Set<string>(demoItemsTrackedByLot);
  for (const itemCode of new Set([...keptInUnits, ...trackedByLot])) {
    await executeCommand(caller, setTrackingDimensionsCommand, {
      commandId: uuidv7(),
      itemId: idOf(itemIds, itemCode, 'item'),
      lotTracked: trackedByLot.has(itemCode),
      expiryRequired: false,
      handlingUnitTracked: keptInUnits.has(itemCode),
    });
  }
}

/** The sizes of the finished item, made through master data so inventory gets its copies. */
async function createFinishedVariants(
  input: FinishedGoodsSeedInput,
  itemId: string,
): Promise<Record<string, string>> {
  const master = masterDeps(input.actor, input.ports);
  const variantIds: Record<string, string> = {};
  for (const variant of demoFinishedGoods.variants) {
    const created = await createItemVariant(master, { itemId, ...variant });
    variantIds[variant.code] = created.data.id;
  }
  return variantIds;
}

/** Puts the finished cartons in the store, then unpacks part of one as loose pieces. */
export async function seedFinishedGoods(input: FinishedGoodsSeedInput): Promise<void> {
  const { itemCode, cartons, loose } = demoFinishedGoods;
  const itemId = idOf(input.itemIds, itemCode, 'item');
  const variantIds = await createFinishedVariants(input, itemId);
  const toLocationId = idOf(input.locationIds, demoFinishedGoods.locationCode, 'location');
  const inventory = { branchId: input.branchId, ports: input.ports.inventory };
  const opened = await executeCommand(input.caller, openingBalanceCommand(inventory), {
    commandId: uuidv7(),
    businessDate: input.today,
    lines: cartons.map((carton) => ({
      itemId,
      variantId: idOf(variantIds, carton.variantCode, 'variant'),
      quantity: quantityOf(itemCode, carton.value),
      toLocationId,
      status: 'available',
      handlingUnit: { code: carton.code, typeKey: 'carton', parent: null, attributes: [] },
    })),
  });
  const cartonIndex = cartons.findIndex((carton) => carton.code === loose.cartonCode);
  const cartonStockKeyId = opened.data.lines[cartonIndex]?.toStockKeyId;
  if (!cartonStockKeyId) {
    throw new Error(`Demo carton ${loose.cartonCode} was not put in the store.`);
  }
  await executeCommand(input.caller, unpackCommand(inventory), {
    commandId: uuidv7(),
    businessDate: input.today,
    lines: [{ stockKeyId: cartonStockKeyId, quantity: quantityOf(itemCode, loose.value) }],
  });
}
