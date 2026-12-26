import { uuidv7 } from '@loomtiq/db';
import { openingBalanceCommand, setTrackingDimensionsCommand } from '@loomtiq/inventory';
import { createItemVariant } from '@loomtiq/master-data';
import { addDaysToBusinessDate } from '@loomtiq/periods';
import { executeCommand, type WriteCaller } from '@loomtiq/write';
import type { ModulePorts } from '../modules/ports';
import { masterDeps, type SeedActor } from './seed-context';
import { idOf } from './seed-issue';
import {
  FINISHED_ITEM,
  PIECE,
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

export function paintsQuantityOf(itemCode: string, value: string): { value: string; unit: string } {
  const item = paintsItems.find(({ code }) => code === itemCode);
  if (item === undefined) {
    throw new Error(`Demo item ${itemCode} is missing.`);
  }
  return { value, unit: item.unitCode };
}

async function openStock(input: PaintsSeedInput, lines: readonly object[]): Promise<void> {
  const { caller, branchId, ports, today } = input;
  await executeCommand(caller, openingBalanceCommand({ branchId, ports: ports.inventory }), {
    commandId: uuidv7(),
    businessDate: today,
    lines: [...lines],
  });
}

/** Puts the raw materials and packages in their stores. */
export async function openPaintsMaterials(input: PaintsSeedInput): Promise<void> {
  for (const { locationCode, lines } of [paintsOpeningMaterials, paintsOpeningSolvent]) {
    const toLocationId = idOf(input.locationIds, locationCode, 'location');
    await openStock(
      input,
      lines.map((line) => ({
        itemId: idOf(input.itemIds, line.itemCode, 'item'),
        variantId: null,
        quantity: paintsQuantityOf(line.itemCode, line.value),
        toLocationId,
        status: 'available',
        ...('lotCode' in line ? { lot: { code: line.lotCode } } : {}),
      })),
    );
  }
}

/** Puts cans of older batches in the finished goods store, each lot with the day it was made. */
export async function openPaintsCans(
  input: PaintsSeedInput,
  variantIds: Readonly<Record<string, string>>,
): Promise<void> {
  const { locationCode, variantCode, lots } = paintsOpeningCans;
  await openStock(
    input,
    lots.map(({ lotCode, value, madeDaysAgo }) => ({
      itemId: idOf(input.itemIds, FINISHED_ITEM, 'item'),
      variantId: idOf(variantIds, variantCode, 'variant'),
      quantity: { value, unit: PIECE },
      toLocationId: idOf(input.locationIds, locationCode, 'location'),
      status: 'available',
      lot: {
        code: lotCode,
        manufactureDate: addDaysToBusinessDate(input.today, -madeDaysAgo),
      },
    })),
  );
}
