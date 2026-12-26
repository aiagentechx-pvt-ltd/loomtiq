import { uuidv7 } from '@loomtiq/db';
import { createItem, createParty, type MasterDataWriteDeps } from '@loomtiq/master-data';
import {
  createLocationCommand,
  savePlaceRuleCommand,
  setInspectionRequiredCommand,
  type physicalLocationTypes,
} from '@loomtiq/inventory';
import { listUnits, loadStandardUnits } from '@loomtiq/reference';
import { executeCommand, type WriteCaller } from '@loomtiq/write';
import type { ModulePorts } from '../modules/ports';
import { masterDeps, referenceDeps, type SeedActor } from './seed-context';

export interface SeedLocation {
  readonly code: string;
  readonly name: string;
  readonly locationType: (typeof physicalLocationTypes)[number];
}

export interface SeedItem {
  readonly code: string;
  readonly name: string;
  readonly unitCode: string;
  readonly baseDecimals: number;
  readonly inspectionRequired: boolean;
}

interface SeedSupplier {
  readonly code: string;
  readonly name: string;
  readonly role: 'supplier';
}

export interface SeedPlaceRule {
  readonly locationCode: string;
  readonly zoneKey: string;
  readonly capacityUnits: number;
}

export async function seedUnitsAndItems(input: {
  readonly actor: SeedActor;
  readonly ports: ModulePorts;
  readonly caller: WriteCaller;
  readonly branchId: string;
  readonly locations: readonly SeedLocation[];
  readonly items: readonly SeedItem[];
  readonly suppliers: readonly SeedSupplier[];
}): Promise<{
  itemIds: Record<string, string>;
  locationIds: Record<string, string>;
  supplierIds: Record<string, string>;
}> {
  const reference = referenceDeps(input.actor);
  await loadStandardUnits(reference);
  const unitsPage = await listUnits(
    { db: input.actor.db, auth: input.actor.auth, resolver: input.actor.resolver },
    { status: 'active', page: 1, pageSize: 100 },
  );
  const unitIdByCode = new Map(unitsPage.rows.map((unit) => [unit.code, unit.id]));

  const locationIds: Record<string, string> = {};
  for (const location of input.locations) {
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
  for (const item of input.items) {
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

  return { itemIds, locationIds, supplierIds: await seedSuppliers(master, input.suppliers) };
}

async function seedSuppliers(
  master: MasterDataWriteDeps,
  suppliers: readonly SeedSupplier[],
): Promise<Record<string, string>> {
  const supplierIds: Record<string, string> = {};
  for (const supplier of suppliers) {
    const party = await createParty(master, { ...supplier });
    supplierIds[supplier.code] = party.data.id;
  }
  return supplierIds;
}

/** Gives the demo places their zone and capacity, through the same command the Place rules screen uses. */
export async function seedPlaceRules(input: {
  readonly ports: ModulePorts;
  readonly caller: WriteCaller;
  readonly branchId: string;
  readonly locationIds: Readonly<Record<string, string>>;
  readonly rules: readonly SeedPlaceRule[];
}): Promise<void> {
  for (const rule of input.rules) {
    const locationId = input.locationIds[rule.locationCode];
    if (!locationId) {
      throw new Error(`Demo place ${rule.locationCode} was not created.`);
    }
    await executeCommand(
      input.caller,
      savePlaceRuleCommand({ branchId: input.branchId, ports: input.ports.inventory }),
      {
        commandId: uuidv7(),
        locationId,
        expectedVersion: null,
        zoneKey: rule.zoneKey,
        capacityUnits: rule.capacityUnits,
      },
    );
  }
}
