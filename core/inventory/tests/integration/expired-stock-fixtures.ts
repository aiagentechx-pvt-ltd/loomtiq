import { uuidv7 } from '@loomtiq/db';
import { receiveStockCommand, setTrackingDimensionsCommand } from '../../index';
import { FIXTURE_TODAY, branchId, ports, runCommand, seedItem } from './inventory-fixtures';

/** The branch's date in the tests of expired stock. Stock is received before it, on `FIXTURE_TODAY`. */
export const TODAY = '2026-12-25';
export const YESTERDAY = '2026-12-24';

/** Judges every posting on `TODAY`. */
export const portsToday = { ...ports, branchToday: async () => TODAY };

/** Receives ten kilograms of a new item in lot `L1` and returns the stock key. */
export async function receiveLot(
  toLocationId: string,
  expiryDate: string | null,
): Promise<{ itemId: string; stockKeyId: string }> {
  const itemId = await seedItem({ unit: 'KGM' });
  await runCommand(setTrackingDimensionsCommand, {
    commandId: uuidv7(),
    itemId,
    lotTracked: true,
    expiryRequired: false,
    handlingUnitTracked: false,
  });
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
          lot: { code: 'L1', expiryDate },
        },
      ],
    },
  );
  const stockKeyId = received.lines[0]?.toStockKeyId;
  if (stockKeyId === undefined) {
    throw new Error(`The receipt of item ${itemId} stored no stock key.`);
  }
  return { itemId, stockKeyId };
}
