import { uuidv7 } from '@loomtiq/db';
import { asUser, type TestDatabase } from '@loomtiq/testing';
import { savePlaceRuleCommand } from '../../index';
import { insertLocation } from '../../infra/location-repository';
import { branchId, clerk, runCommand } from './inventory-fixtures';

interface StoragePlaceInput {
  readonly zoneKey?: string | null;
  readonly capacityUnits?: number | null;
  readonly onBranch?: 0 | 1;
  /** The pack's zones, for a place with a zone. */
  readonly ports?: Parameters<typeof savePlaceRuleCommand>[0]['ports'];
}

/** A storage place at the path, with a rule of its own when a zone or a capacity is given. */
export async function seedStoragePlace(
  database: TestDatabase,
  path: string,
  { zoneKey = null, capacityUnits = null, onBranch = 0, ports = {} }: StoragePlaceInput = {},
): Promise<string> {
  const id = uuidv7();
  const user = clerk();
  await asUser(database, user, (tx) =>
    insertLocation(tx, {
      id,
      branchId: branchId(onBranch),
      parentId: null,
      locationType: 'storage',
      code: path.replaceAll('/', '-'),
      name: path,
      path,
      tenantId: user.tenantId,
      actorId: user.id,
      at: new Date(),
    }),
  );
  if (zoneKey !== null || capacityUnits !== null) {
    await runCommand(savePlaceRuleCommand({ branchId: branchId(onBranch), ports }), {
      commandId: uuidv7(),
      locationId: id,
      expectedVersion: null,
      zoneKey,
      capacityUnits,
    });
  }
  return id;
}
