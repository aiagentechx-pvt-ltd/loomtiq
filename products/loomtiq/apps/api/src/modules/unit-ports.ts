import type { AppDatabase } from '@loomtiq/db';
import { entryDecimalsLimits } from '@loomtiq/integration';
import type { PurchasingPorts } from '@loomtiq/purchasing';
import { readUnitsByCodes } from '@loomtiq/reference';

/** The decimals the tenant's unit table gives each unit code asked; a code it lacks is absent. */
export async function readUnitDecimals(tx: AppDatabase, unitCodes: readonly string[]) {
  const units = await readUnitsByCodes(tx, unitCodes);
  return new Map([...units].map(([code, unit]) => [code, unit.decimals]));
}

/** What the external system a branch is connected to allows for each unit code asked. */
export const readEntryDecimals: PurchasingPorts['entryDecimals'] = (tx, asked) =>
  entryDecimalsLimits({ loomtiqUnits: readUnitsByCodes }, tx, asked);
