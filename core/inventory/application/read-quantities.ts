import type { AppDatabase } from '@loomtiq/db';
import { parseDecimal, plainString } from '@loomtiq/decimal';
import type { InventoryReadPorts } from './read-deps';

export async function unitCodesOf(
  tx: AppDatabase,
  ports: Pick<InventoryReadPorts, 'unitCodes'>,
  rows: readonly { baseUnitId: string }[],
) {
  return ports.unitCodes(tx, [...new Set(rows.map((row) => row.baseUnitId))]);
}

export function quantityIn(codes: ReadonlyMap<string, string>, baseUnitId: string, value: string) {
  const unit = codes.get(baseUnitId);
  if (unit === undefined) {
    throw new Error(`Base unit ${baseUnitId} has no unit code.`);
  }
  return { value: plainString(parseDecimal(value)), unit };
}
