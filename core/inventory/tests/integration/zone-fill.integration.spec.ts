import { uuidv7 } from '@loomtiq/db';
import { asUser, useTestDatabase } from '@loomtiq/testing';
import { readZoneFill } from '../../application/read-zone-fill';
import { savePlaceRuleCommand } from '../../index';
import { insertLocation } from '../../infra/location-repository';
import { nar, receiveAt, unitItem } from './handling-unit-fixtures';
import {
  branchId,
  clerk,
  ports,
  runCommand,
  unitCodeOf,
  useFixtureDatabase,
} from './inventory-fixtures';
import { inventoryHttpRequest, measuresController } from './inventory-http-fixture';
import { countingReaderOf, stockReaderOf, stockReadPorts } from './stock-read-fixture';

const database = useTestDatabase();
useFixtureDatabase(database);

const zone = (key: string) => ({ key, messageKey: `sample.zone.${key}`, statuses: [] });

const zonePorts = {
  placeZones: () => ({ zones: [zone('bulk'), zone('pick')] }),
  placeZoneLabels: () => ({ bulk: 'Bulk store', pick: 'Pick face' }),
};

interface PlaceInput {
  readonly zoneKey: string | null;
  readonly capacityUnits: number | null;
  readonly boxes: number;
  readonly onBranch?: 0 | 1;
}

/** A storage place at the path with its rule, and that many boxes of one item in it. */
async function seedPlace(
  path: string,
  { zoneKey, capacityUnits, boxes, onBranch = 0 }: PlaceInput,
): Promise<void> {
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
    await runCommand(savePlaceRuleCommand({ branchId: branchId(onBranch), ports: zonePorts }), {
      commandId: uuidv7(),
      locationId: id,
      expectedVersion: null,
      zoneKey,
      capacityUnits,
    });
  }
  const itemId = await unitItem();
  await receiveAt(
    onBranch,
    Array.from({ length: boxes }, () => ({
      itemId,
      variantId: null,
      quantity: nar('1'),
      toLocationId: id,
      handlingUnit: { code: `B-${uuidv7()}`, typeKey: 'type_box', parent: null },
    })),
  );
}

const zoneFill = () => readZoneFill(stockReaderOf(database, clerk()), zonePorts, branchId());

describe('zone fill read', () => {
  beforeEach(async () => {
    await database.reset();
    unitCodeOf.clear();
  });

  it('#1783 TC1 counts only places with a capacity, in the order and words of the pack', async () => {
    await seedPlace('N-1', { zoneKey: null, capacityUnits: null, boxes: 1 });
    await seedPlace('P-1', { zoneKey: 'pick', capacityUnits: 2, boxes: 1 });
    await seedPlace('B-1', { zoneKey: 'bulk', capacityUnits: 4, boxes: 3 });
    await seedPlace('B-2', { zoneKey: 'bulk', capacityUnits: null, boxes: 5 });

    expect(await zoneFill()).toEqual({
      zones: [
        {
          zone: { key: 'bulk', label: 'Bulk store' },
          units: 3,
          capacityUnits: 4,
          sharePercent: '75.0',
          placesWithoutCapacity: 1,
        },
        {
          zone: { key: 'pick', label: 'Pick face' },
          units: 1,
          capacityUnits: 2,
          sharePercent: '50.0',
          placesWithoutCapacity: 0,
        },
        {
          zone: null,
          units: 0,
          capacityUnits: null,
          sharePercent: null,
          placesWithoutCapacity: 1,
        },
      ],
    });
  });

  it('#1783 TC1 a place without a rule takes the one above it, a rule of its own replaces that whole', async () => {
    await seedPlace('R-1', { zoneKey: 'bulk', capacityUnits: 10, boxes: 1 });
    await seedPlace('R-1/01', { zoneKey: null, capacityUnits: null, boxes: 2 });
    await seedPlace('R-1/02', { zoneKey: null, capacityUnits: 4, boxes: 1 });

    expect((await zoneFill()).zones).toMatchObject([
      { zone: { key: 'bulk' }, units: 3, capacityUnits: 20 },
      { zone: null, units: 1, capacityUnits: 4 },
    ]);
  });

  it('#1783 TC1 names a zone by its key when the pack no longer lists it', async () => {
    await seedPlace('B-1', { zoneKey: 'bulk', capacityUnits: 4, boxes: 1 });

    const { zones } = await readZoneFill(stockReaderOf(database, clerk()), {}, branchId());

    expect(zones.map((row) => row.zone)).toEqual([{ key: 'bulk', label: 'bulk' }]);
  });

  it('#1783 TC1 the route gives the active branch only', async () => {
    await seedPlace('B-1', { zoneKey: 'bulk', capacityUnits: 4, boxes: 1 });
    await seedPlace('OTHER', { zoneKey: 'pick', capacityUnits: 4, boxes: 1, onBranch: 1 });
    const routes = measuresController(database, {
      ports: { ...ports, ...stockReadPorts(), ...zonePorts },
    });

    const answer = await routes.zoneFill(inventoryHttpRequest(branchId()));

    expect(answer.data.zones.map((row) => row.zone)).toEqual([
      { key: 'bulk', label: 'Bulk store' },
    ]);
  });

  it('#1783 TC3 sends as many statements for many places as for one', async () => {
    await seedPlace('B-0', { zoneKey: 'bulk', capacityUnits: 1, boxes: 1 });
    const counting = countingReaderOf(database, clerk());
    const statementsOfRead = async () => {
      const before = counting.statements();
      await readZoneFill(counting.reader, zonePorts, branchId());
      return counting.statements() - before;
    };
    try {
      // The first read opens the connection, which sends statements of its own.
      await statementsOfRead();
      const forOnePlace = await statementsOfRead();
      for (const code of ['B-1', 'B-2', 'B-3', 'B-4']) {
        await seedPlace(code, { zoneKey: 'bulk', capacityUnits: 1, boxes: 1 });
      }
      expect(await statementsOfRead()).toBe(forOnePlace);
    } finally {
      await counting.end();
    }
  });
});
