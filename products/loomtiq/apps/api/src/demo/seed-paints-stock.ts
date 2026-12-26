import { uuidv7 } from '@loomtiq/db';
import { setTrackingDimensionsCommand } from '@loomtiq/inventory';
import { createItemVariant } from '@loomtiq/master-data';
import { addDaysToBusinessDate } from '@loomtiq/periods';
import { executeCommand, type WriteCaller } from '@loomtiq/write';
import type { ModulePorts } from '../modules/ports';
import { masterDeps, type SeedActor } from './seed-context';
import { idOf, openingLines, postOpeningStock, quantityOf, type OpeningLines } from './seed-issue';
import {
  FINISHED_ITEM,
  paintsItems,
  paintsLotMaterials,
  paintsOpeningCans,
  paintsOpeningMaterials,
  paintsOpeningSolvent,
  paintsPackSizes,
  paintsShelfLives,
} from './seed-paints-data';

export interface PaintsSeedInput {
  readonly actor: SeedActor;
  readonly ports: ModulePorts;
  readonly caller: WriteCaller;
  readonly branchId: string;
  readonly itemIds: Readonly<Record<string, string>>;
  readonly locationIds: Readonly<Record<string, string>>;
  readonly today: string;
}

/** Before any stock: the change is refused once stock would be stranded without a lot. */
export async function trackPaintsItems({
  caller,
  itemIds,
}: Pick<PaintsSeedInput, 'caller' | 'itemIds'>): Promise<void> {
  const materials = paintsLotMaterials.map((itemCode) => ({
    itemCode,
    shelfLife: null,
    dispatchMinimumLife: null,
  }));
  for (const { itemCode, ...lives } of [...materials, ...paintsShelfLives]) {
    await executeCommand(caller, setTrackingDimensionsCommand, {
      commandId: uuidv7(),
      itemId: idOf(itemIds, itemCode, 'item'),
      lotTracked: true,
      expiryRequired: false,
      handlingUnitTracked: false,
      ...lives,
    });
  }
}

/** The pack sizes of the finished item; returns their ids by code. */
export async function createPackSizes({
  actor,
  ports,
  itemIds,
}: Pick<PaintsSeedInput, 'actor' | 'ports' | 'itemIds'>): Promise<Record<string, string>> {
  const master = masterDeps(actor, ports);
  const itemId = idOf(itemIds, FINISHED_ITEM, 'item');
  const variantIds: Record<string, string> = {};
  for (const { variantCode, label } of paintsPackSizes) {
    const created = await createItemVariant(master, { itemId, code: variantCode, label });
    variantIds[variantCode] = created.data.id;
  }
  return variantIds;
}

/** Puts the raw materials and packages in their stores. */
export async function openPaintsMaterials(input: PaintsSeedInput): Promise<void> {
  for (const opening of [paintsOpeningMaterials, paintsOpeningSolvent]) {
    await postOpeningStock(input, openingLines(input, opening, paintsItems));
  }
}

/** The opening lines of the older cans, each lot with the day it was made. */
export function canLines({
  itemIds,
  locationIds,
  variantIds,
  today,
}: Pick<PaintsSeedInput, 'itemIds' | 'locationIds' | 'today'> & {
  readonly variantIds: Readonly<Record<string, string>>;
}): OpeningLines {
  const { locationCode, variantCode, lots } = paintsOpeningCans;
  return lots.map(({ lotCode, value, madeDaysAgo }) => ({
    itemId: idOf(itemIds, FINISHED_ITEM, 'item'),
    variantId: idOf(variantIds, variantCode, 'variant'),
    quantity: quantityOf(FINISHED_ITEM, value, paintsItems),
    toLocationId: idOf(locationIds, locationCode, 'location'),
    status: 'available',
    lot: { code: lotCode, manufactureDate: addDaysToBusinessDate(today, -madeDaysAgo) },
  }));
}
