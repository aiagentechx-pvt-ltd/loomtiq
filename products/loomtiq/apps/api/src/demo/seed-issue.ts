import type { openingBalanceCommandSchema } from '@loomtiq/contracts';
import { uuidv7 } from '@loomtiq/db';
import { openingBalanceCommand, raiseMaterialRequestCommand } from '@loomtiq/inventory';
import { addDaysToBusinessDate } from '@loomtiq/periods';
import { executeCommand, type WriteCaller } from '@loomtiq/write';
import type { ModulePorts } from '../modules/ports';
import { demoItems, demoMaterialRequests } from './seed-data';
import { demoOpeningStock, demoOpeningStockB1 } from './seed-opening-stock';
import type { SeedItem } from './seed-masters';
import type { z } from 'zod';

interface IssueSeedInput {
  readonly ports: ModulePorts;
  readonly caller: WriteCaller;
  readonly branchId: string;
  readonly itemIds: Readonly<Record<string, string>>;
  readonly locationIds: Readonly<Record<string, string>>;
  readonly today: string;
}

export function idOf(ids: Readonly<Record<string, string>>, code: string, what: string): string {
  const id = ids[code];
  if (!id) {
    throw new Error(`Demo ${what} ${code} was not created.`);
  }
  return id;
}

export function quantityOf(
  code: string,
  value: string,
  items: readonly SeedItem[] = demoItems,
): { value: string; unit: string } {
  const sample = items.find((row) => row.code === code);
  if (!sample) {
    throw new Error(`Demo item ${code} is missing.`);
  }
  return { value, unit: sample.unitCode };
}

/** Puts the opening stock in the store, then raises the open material requests for the cutting floor. */
export async function seedOpeningStockAndRequests(
  input: IssueSeedInput,
): Promise<{ materialRequestIds: string[] }> {
  await postDemoOpeningStock(input);
  const materialRequestIds: string[] = [];
  for (const request of demoMaterialRequests) {
    const raised = await executeCommand(
      input.caller,
      raiseMaterialRequestCommand({ branchId: input.branchId, ports: input.ports.inventory }),
      {
        commandId: uuidv7(),
        businessDate: input.today,
        forDocument: { ...request.forDocument, id: null },
        neededBy: addDaysToBusinessDate(input.today, request.neededDaysFromToday),
        toLocationId: idOf(input.locationIds, request.toLocationCode, 'location'),
        lines: request.lines.map((line) => ({
          itemId: idOf(input.itemIds, line.itemCode, 'item'),
          variantId: null,
          quantity: quantityOf(line.itemCode, line.value),
        })),
      },
    );
    materialRequestIds.push(raised.data.materialRequestId);
  }
  return { materialRequestIds };
}

/** As a client sends them, so left-out fields take their defaults. */
export type OpeningLines = z.input<typeof openingBalanceCommandSchema>['lines'];

type SeedIds = Pick<IssueSeedInput, 'itemIds' | 'locationIds'>;

interface OpeningStock {
  readonly locationCode: string;
  readonly lines: readonly {
    readonly itemCode: string;
    readonly value: string;
    readonly lotCode?: string;
  }[];
}

/** The lines of one opening balance, all at one location, for items without variants. */
export function openingLines(
  { itemIds, locationIds }: SeedIds,
  { locationCode, lines }: OpeningStock,
  items: readonly SeedItem[],
): OpeningLines {
  const toLocationId = idOf(locationIds, locationCode, 'location');
  return lines.map(({ itemCode, value, lotCode }) => ({
    itemId: idOf(itemIds, itemCode, 'item'),
    variantId: null,
    quantity: quantityOf(itemCode, value, items),
    toLocationId,
    status: 'available',
    ...(lotCode === undefined ? {} : { lot: { code: lotCode } }),
  }));
}

export async function postOpeningStock(
  { caller, branchId, ports, today }: Omit<IssueSeedInput, keyof SeedIds>,
  lines: OpeningLines,
): Promise<void> {
  await executeCommand(caller, openingBalanceCommand({ branchId, ports: ports.inventory }), {
    commandId: uuidv7(),
    businessDate: today,
    lines,
  });
}

async function postDemoOpeningStock(input: IssueSeedInput): Promise<void> {
  await postOpeningStock(input, openingLines(input, demoOpeningStock, demoItems));
  await postOpeningStock(input, openingLines(input, demoOpeningStockB1, demoItems));
}
