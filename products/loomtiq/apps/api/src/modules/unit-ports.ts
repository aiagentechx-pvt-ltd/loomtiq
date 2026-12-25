import { entryDecimalsLimits, type EntryDecimalsLimit } from '@loomtiq/integration';
import type { EntryDecimals, InventoryHttpPorts } from '@loomtiq/inventory';
import type { ItemAdminDeps } from '@loomtiq/master-data';
import type { PurchasingPorts } from '@loomtiq/purchasing';
import { readUnitsByCodes } from '@loomtiq/reference';

/** The active units of the codes asked, for an item file. A retired unit is left out, as an unknown one is. */
export const readActiveUnitsByCodes: ItemAdminDeps['unitsByCodes'] = async (tx, codes) => {
  const units = await readUnitsByCodes(tx, codes);
  return new Map([...units].filter(([, unit]) => unit.active));
};

/** What the external system a branch is connected to allows for each unit code asked. */
export const readEntryDecimals: PurchasingPorts['entryDecimals'] = (tx, asked) =>
  entryDecimalsLimits({ loomtiqUnits: readUnitsByCodes }, tx, asked);

/** The same limits with the unit list's own decimals where the branch is not connected. */
export const readEntryDecimalsOrUnitList: InventoryHttpPorts['entryDecimals'] = async (
  tx,
  asked,
) => {
  const units = await readUnitsByCodes(tx, asked.unitCodes);
  const limits = await entryDecimalsLimits(
    { loomtiqUnits: () => Promise.resolve(units) },
    tx,
    asked,
  );
  return new Map([...limits].map(([code, limit]) => [code, answerOf(limit, units.get(code))]));
};

function answerOf(
  limit: EntryDecimalsLimit,
  unit: { readonly decimals: number } | undefined,
): EntryDecimals {
  switch (limit.kind) {
    case 'limit':
      return { kind: 'external_system', decimals: limit.decimals };
    case 'unit_not_mapped':
      return { kind: 'unit_not_mapped' };
    case 'not_connected':
      return unit ? { kind: 'unit_list', decimals: unit.decimals } : { kind: 'not_listed' };
  }
}
