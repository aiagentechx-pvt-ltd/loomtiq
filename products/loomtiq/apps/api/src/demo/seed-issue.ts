import { uuidv7 } from '@loomtiq/db';
import { openingBalanceCommand, raiseMaterialRequestCommand } from '@loomtiq/inventory';
import { addDaysToBusinessDate } from '@loomtiq/periods';
import { executeCommand, type WriteCaller } from '@loomtiq/write';
import type { ModulePorts } from '../modules/ports';
import { demoItems, demoMaterialRequests, demoOpeningStock } from './seed-data';

interface IssueSeedInput {
  readonly ports: ModulePorts;
  readonly caller: WriteCaller;
  readonly branchId: string;
  readonly itemIds: Readonly<Record<string, string>>;
  readonly locationIds: Readonly<Record<string, string>>;
  readonly today: string;
}

function idOf(ids: Readonly<Record<string, string>>, code: string, what: string): string {
  const id = ids[code];
  if (!id) {
    throw new Error(`Demo ${what} ${code} was not created.`);
  }
  return id;
}

function quantityOf(code: string, value: string): { value: string; unit: string } {
  const sample = demoItems.find((row) => row.code === code);
  if (!sample) {
    throw new Error(`Demo item ${code} is missing.`);
  }
  return { value, unit: sample.unitCode };
}

/** Puts the opening stock in the store, then raises the open material requests for the cutting floor. */
export async function seedOpeningStockAndRequests(
  input: IssueSeedInput,
): Promise<{ materialRequestIds: string[] }> {
  await postOpeningStock(input);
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

async function postOpeningStock(input: IssueSeedInput): Promise<void> {
  const toLocationId = idOf(input.locationIds, demoOpeningStock.locationCode, 'location');
  await executeCommand(
    input.caller,
    openingBalanceCommand({ branchId: input.branchId, ports: input.ports.inventory }),
    {
      commandId: uuidv7(),
      businessDate: input.today,
      lines: demoOpeningStock.lines.map((line) => ({
        itemId: idOf(input.itemIds, line.itemCode, 'item'),
        variantId: null,
        quantity: quantityOf(line.itemCode, line.value),
        toLocationId,
        status: 'available',
      })),
    },
  );
}
