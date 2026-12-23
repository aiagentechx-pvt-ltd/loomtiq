import { eq } from 'drizzle-orm';
import type { SavePlaceRuleCommand } from '@loomtiq/contracts';
import { uuidv7 } from '@loomtiq/db';
import { asUser, useTestDatabase } from '@loomtiq/testing';
import { savePlaceRuleCommand } from '../../index';
import { readPlacesWithoutZone } from '../../application/read-places-without-zone';
import { insertLocation } from '../../infra/location-repository';
import { location } from '../../infra/schema';
import { homeTenant, tenantBranchUser } from './branch-fixture';
import {
  branchId,
  clerk,
  ports,
  runCommand,
  seedLocation,
  unitCodeOf,
  useFixtureDatabase,
} from './inventory-fixtures';
import { countingReaderOf, stockReaderOf } from './stock-read-fixture';

const database = useTestDatabase();
useFixtureDatabase(database);

const MANY_PLACES = 30;

const zones = [
  { key: 'general', messageKey: 'pack.sample.zone.general', statuses: ['available' as const] },
];

async function seedPlace(path: string, onBranch: 0 | 1 = 0) {
  const id = uuidv7();
  const user = clerk();
  await asUser(database, user, (tx) =>
    insertLocation(tx, {
      id,
      branchId: branchId(onBranch),
      parentId: null,
      locationType: 'storage',
      code: path.replaceAll('/', '-'),
      name: `Name ${path}`,
      path,
      tenantId: user.tenantId,
      actorId: user.id,
      at: new Date(),
    }),
  );
  return id;
}

async function ruleOn(
  locationId: string,
  rule: Pick<SavePlaceRuleCommand, 'zoneKey' | 'capacityUnits'>,
) {
  await runCommand(
    savePlaceRuleCommand({
      branchId: branchId(),
      ports: { ...ports, placeZones: () => ({ zones }) },
    }),
    { commandId: uuidv7(), locationId, expectedVersion: null, ...rule },
  );
}

function readUnzoned(query: Record<string, unknown> = {}, user = clerk()) {
  return readPlacesWithoutZone(stockReaderOf(database, user), query);
}

async function unzonedPaths() {
  return (await readUnzoned()).rows.map((row) => row.path);
}

describe('places with no zone read', () => {
  beforeEach(async () => {
    await database.reset();
    unitCodeOf.clear();
  });

  it('#933 TC16 lists a place with no rule anywhere, and leaves out one with a zone of its own or from above', async () => {
    const free = await seedPlace('R1');
    const zonedRack = await seedPlace('R2');
    await seedPlace('R2/01');
    await ruleOn(zonedRack, { zoneKey: 'general', capacityUnits: null });

    expect((await readUnzoned()).rows).toEqual([
      {
        locationId: free,
        code: 'R1',
        name: 'Name R1',
        path: 'R1',
        zoneKey: null,
        capacityUnits: null,
        version: null,
      },
    ]);
  });

  it('#933 TC17 lists a place whose own rule has no zone, even under a zoned rack', async () => {
    const zonedRack = await seedPlace('R1');
    const openBin = await seedPlace('R1/01');
    await ruleOn(zonedRack, { zoneKey: 'general', capacityUnits: 9 });
    await ruleOn(openBin, { zoneKey: null, capacityUnits: 4 });

    expect((await readUnzoned()).rows).toMatchObject([
      { path: 'R1/01', capacityUnits: 4, version: 1 },
    ]);
  });

  it('#933 TC17 gives a place with no rule the capacity it takes from above', async () => {
    await ruleOn(await seedPlace('R1'), { zoneKey: null, capacityUnits: 4 });
    await seedPlace('R1/01');

    expect((await readUnzoned()).rows).toMatchObject([
      { path: 'R1', capacityUnits: 4, version: 1 },
      { path: 'R1/01', capacityUnits: 4, version: null },
    ]);
  });

  it('#933 TC18 a zone in one branch does not cover the same path in another', async () => {
    const homeRack = await seedPlace('R1');
    const otherBranchBin = await seedPlace('R1/01', 1);
    await ruleOn(homeRack, { zoneKey: 'general', capacityUnits: null });

    const corporate = await readUnzoned();
    const homeBranchOnly = await readUnzoned({}, tenantBranchUser(homeTenant(database), 0));

    expect(corporate.rows.map((row) => row.locationId)).toEqual([otherBranchBin]);
    expect(homeBranchOnly.rows).toEqual([]);
  });

  it('#933 TC19 leaves out inactive and virtual places', async () => {
    const closed = await seedPlace('R1');
    await seedLocation('scrap');
    await asUser(database, clerk(), (tx) =>
      tx.update(location).set({ active: false }).where(eq(location.id, closed)),
    );

    expect(await unzonedPaths()).toEqual([]);
  });

  it('#933 TC20 pages through every place once, past the places that have a zone', async () => {
    for (const path of ['R1', 'R2', 'R3', 'R4', 'R5']) {
      await seedPlace(path);
    }
    await ruleOn(await seedPlace('R2-zoned'), { zoneKey: 'general', capacityUnits: null });
    // More bins than a page that take the zone of their rack: a page cut in SQL would end here.
    for (const path of ['R2-zoned/01', 'R2-zoned/02', 'R2-zoned/03']) {
      await seedPlace(path);
    }

    const first = await readUnzoned({ pageSize: 2 });
    const second = await readUnzoned({ pageSize: 2, pageToken: first.nextPageToken });
    const third = await readUnzoned({ pageSize: 2, pageToken: second.nextPageToken });

    const pages = [first, second, third].map((page) => page.rows.map((row) => row.path));
    expect(pages).toEqual([['R1', 'R2'], ['R3', 'R4'], ['R5']]);
    expect(third.nextPageToken).toBeNull();
  });

  it('#933 TC20 refuses a page token it did not give', async () => {
    await expect(readUnzoned({ pageToken: 'nonsense' })).rejects.toMatchObject({
      code: 'WRITE-001',
      fields: [{ field: 'pageToken' }],
    });
  });

  it('#933 TC21 sends as many statements for many places as for one', async () => {
    await seedPlace('R0');
    const counting = countingReaderOf(database, clerk());
    const statementsOfRead = async () => {
      const before = counting.statements();
      await readPlacesWithoutZone(counting.reader, {});
      return counting.statements() - before;
    };
    try {
      // The first read opens the connection, which sends statements of its own.
      await statementsOfRead();
      const forOnePlace = await statementsOfRead();
      for (let index = 1; index <= MANY_PLACES; index += 1) {
        await seedPlace(`R${index}`);
      }
      expect(await statementsOfRead()).toBe(forOnePlace);
    } finally {
      await counting.end();
    }
  });
});
