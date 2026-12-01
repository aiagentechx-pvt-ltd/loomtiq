import { uuidv7 } from '@loomtiq/db';
import { createItem, createParty } from '@loomtiq/master-data';
import { createLocationCommand, setInspectionRequiredCommand } from '@loomtiq/inventory';
import { listUnits, loadStandardUnits } from '@loomtiq/reference';
import { executeCommand, type WriteCaller } from '@loomtiq/write';
import type { ModulePorts } from '../modules/ports';
import { demoItems, demoLocations, demoSupplier } from './seed-data';
import { masterDeps, referenceDeps, type SeedActor } from './seed-context';

export async function seedUnitsAndItems(input: {
  readonly actor: SeedActor;
  readonly ports: ModulePorts;
  readonly caller: WriteCaller;
  readonly branchId: string;
}): Promise<{ itemIds: Record<string, string>; locationIds: Record<string, string>; supplierId: string }> {
  const reference = referenceDeps(input.actor);
  await loadStandardUnits(reference);
  const unitsPage = await listUnits(
    { db: input.actor.db, auth: input.actor.auth, resolver: input.actor.resolver },
    { status: 'active', page: 1, pageSize: 100 },
  );
  const unitIdByCode = new Map(unitsPage.rows.map((unit) => [unit.code, unit.id]));

  const locationIds: Record<string, string> = {};
  for (const location of demoLocations) {
    const saved = await executeCommand(
      input.caller,
      createLocationCommand({ branchId: input.branchId }),
      {
        commandId: uuidv7(),
        parentId: null,
        locationType: location.locationType,
        code: location.code,
        name: location.name,
      },
    );
    locationIds[location.code] = saved.data.locationId;
  }

  const master = masterDeps(input.actor, input.ports);
  const itemIds: Record<string, string> = {};
  for (const item of demoItems) {
    const unitId = unitIdByCode.get(item.unitCode);
    if (!unitId) {
      throw new Error(`Standard unit ${item.unitCode} was not loaded.`);
    }
    const created = await createItem(master, {
      code: item.code,
      name: item.name,
      baseUnitId: unitId,
      baseDecimals: item.baseDecimals,
    });
    itemIds[item.code] = created.data.id;
    if (item.inspectionRequired) {
      await executeCommand(input.caller, setInspectionRequiredCommand, {
        commandId: uuidv7(),
        itemId: created.data.id,
        inspectionRequired: true,
      });
    }
  }

  const party = await createParty(master, { ...demoSupplier });
  return { itemIds, locationIds, supplierId: party.data.id };
}
