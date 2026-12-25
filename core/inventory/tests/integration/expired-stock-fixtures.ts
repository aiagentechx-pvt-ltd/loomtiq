import { uuidv7 } from '@loomtiq/db';
import { receiveStockCommand, setTrackingDimensionsCommand } from '../../index';
import {
  FIXTURE_TODAY,
  branchId,
  ports,
  runCommand,
  seedItem,
  seedLocation,
} from './inventory-fixtures';

/** The branch's date in the tests of expired stock. Stock is received before it, on `FIXTURE_TODAY`. */
export const TODAY = '2026-12-25';
export const YESTERDAY = '2026-12-24';

/** Judges every posting on `TODAY`. */
export const portsToday = { ...ports, branchToday: async () => TODAY };

export async function seedLotTrackedItem(): Promise<string> {
  const itemId = await seedItem({ unit: 'KGM' });
  await runCommand(setTrackingDimensionsCommand, {
    commandId: uuidv7(),
    itemId,
    lotTracked: true,
    expiryRequired: false,
    handlingUnitTracked: false,
  });
  return itemId;
}

interface LotReceipt {
  readonly itemId: string;
  readonly toLocationId?: string;
  readonly code: string;
  readonly expiryDate: string | null;
}

/** Receives ten kilograms in the lot, in a new storage place unless one is named. Returns the stock key. */
export async function receiveInLot(receipt: LotReceipt): Promise<string> {
  const { itemId, code, expiryDate } = receipt;
  const toLocationId = receipt.toLocationId ?? (await seedLocation('storage'));
  const { data: received } = await runCommand(
    receiveStockCommand({ branchId: branchId(), ports }),
    {
      commandId: uuidv7(),
      businessDate: FIXTURE_TODAY,
      sourceDocument: null,
      lines: [
        {
          itemId,
          variantId: null,
          quantity: { value: '10', unit: 'KGM' },
          toLocationId,
          lot: { code, expiryDate },
        },
      ],
    },
  );
  const stockKeyId = received.lines[0]?.toStockKeyId;
  if (stockKeyId === undefined) {
    throw new Error(`The receipt of item ${itemId} stored no stock key.`);
  }
  return stockKeyId;
}

/** Receives ten kilograms of a new item in lot `L1` and returns the stock key. */
export async function receiveLot(
  toLocationId: string,
  expiryDate: string | null,
): Promise<{ itemId: string; stockKeyId: string }> {
  const itemId = await seedLotTrackedItem();
  const stockKeyId = await receiveInLot({ itemId, toLocationId, code: 'L1', expiryDate });
  return { itemId, stockKeyId };
}
