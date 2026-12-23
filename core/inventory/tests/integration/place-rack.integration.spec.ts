import { placeRackSchema } from '@loomtiq/contracts';
import { uuidv7 } from '@loomtiq/db';
import { eq } from 'drizzle-orm';
import { asUser, useTestDatabase } from '@loomtiq/testing';
import { generalIssueCommand, savePlaceRuleCommand } from '../../index';
import { readPlaceRack } from '../../application/read-place-rack';
import { insertLocation } from '../../infra/location-repository';
import { location } from '../../infra/schema';
import { homeTenant, tenantBranchId, tenantBranchUser } from './branch-fixture';
import {
  branchId,
  clerk,
  ports,
  qty,
  runCommand,
  seedItem,
  unitCodeOf,
  useFixtureDatabase,
} from './inventory-fixtures';
import { inventoryHttpController, inventoryHttpRequest } from './inventory-http-fixture';
import { countingReaderOf, stockReaderOf } from './stock-read-fixture';
import { insertStockCount, receiveAt } from './stock-count-fixture';

const database = useTestDatabase();
useFixtureDatabase(database);

const FEW_PLACES = 5;
const MANY_PLACES = 50;

function readerOf(user = clerk()) {
  return stockReaderOf(database, user);
}

async function seedPlace(input: {
  code: string;
  parentId: string | null;
  branchIndex?: 0 | 1;
  path?: string;
}) {
  const id = uuidv7();
  const user = clerk();
  await asUser(database, user, (tx) =>
    insertLocation(tx, {
      id,
      branchId: tenantBranchId(homeTenant(database), input.branchIndex ?? 0),
      parentId: input.parentId,
      locationType: 'storage',
      code: input.code,
      name: `Name ${input.code}`,
      path: input.path ?? input.code,
      tenantId: user.tenantId,
      actorId: user.id,
      at: new Date(),
    }),
  );
  return id;
}

/** A rack with `count` places, the places in code order. */
async function seedRack(count: number) {
  const rackId = await seedPlace({ code: 'RACK-A', parentId: null });
  const placeIds: string[] = [];
  for (let index = 0; index < count; index += 1) {
    placeIds.push(
      await seedPlace({ code: `RACK-A-${String(index).padStart(3, '0')}`, parentId: rackId }),
    );
  }
  return { rackId, placeIds };
}

async function readRack(locationId: string, user = clerk()) {
  const rack = await readPlaceRack(readerOf(user), locationId);
  if (rack === null) {
    throw new Error(`no rack read for ${locationId}`);
  }
  return placeRackSchema.parse(rack);
}

function placeOf(rack: Awaited<ReturnType<typeof readRack>>, placeId: string) {
  const place = rack.places.find((candidate) => candidate.id === placeId);
  if (place === undefined) {
    throw new Error(`place ${placeId} is not on the rack`);
  }
  return place;
}

async function deactivate(locationId: string) {
  await asUser(database, clerk(), (tx) =>
    tx.update(location).set({ active: false }).where(eq(location.id, locationId)),
  );
}

const rulePorts = {
  ...ports,
  placeZones: () => ({
    zones: [
      { key: 'general', messageKey: 'pack.sample.zone.general', statuses: ['available' as const] },
    ],
  }),
};

async function ruleOn(
  locationId: string,
  rule: { zoneKey: string | null; capacityUnits: number | null },
  ruledBranchId = branchId(),
) {
  await runCommand(savePlaceRuleCommand({ branchId: ruledBranchId, ports: rulePorts }), {
    commandId: uuidv7(),
    locationId,
    expectedVersion: null,
    ...rule,
  });
}

async function stockAt(locationId: string) {
  const itemId = await seedItem({ unit: 'NAR' });
  return receiveAt({ itemId, locationId, value: '4', unit: 'NAR' });
}

/** The statements one rack read sends with few places, then after the rack grew to many. */
async function statementsBeforeAndAfterGrowth(rackId: string, readFrom: string) {
  const counting = countingReaderOf(database, clerk());
  try {
    const statementsOf = async () => {
      const before = counting.statements();
      await readPlaceRack(counting.reader, readFrom);
      return counting.statements() - before;
    };
    await statementsOf();
    const few = await statementsOf();
    for (let index = FEW_PLACES; index < MANY_PLACES; index += 1) {
      await seedPlace({ code: `RACK-A-${String(index).padStart(3, '0')}`, parentId: rackId });
    }
    return { few, many: await statementsOf() };
  } finally {
    await counting.end();
  }
}

describe('place rack read', () => {
  beforeEach(async () => {
    await database.reset();
    unitCodeOf.clear();
  });

  it('#774 TC1 the sibling places are listed, the requested one included', async () => {
    const { rackId, placeIds } = await seedRack(3);
    const [first, second, third] = placeIds;
    const rack = await readRack(second ?? '');
    expect(rack.rack).toEqual({
      id: rackId,
      code: 'RACK-A',
      name: 'Name RACK-A',
      path: 'RACK-A',
      parentName: null,
    });
    expect(rack.places.map((place) => place.id)).toEqual([first, second, third]);
    expect(rack.places.map((place) => place.code)).toEqual([
      'RACK-A-000',
      'RACK-A-001',
      'RACK-A-002',
    ]);
  });

  it('#774 TC1 an inactive sibling is left out and an inactive requested place stays in', async () => {
    const { placeIds } = await seedRack(3);
    const [first, second, third] = placeIds;
    await deactivate(first ?? '');
    const fromThird = await readRack(third ?? '');
    expect(fromThird.places.map((place) => place.id)).toEqual([second, third]);
    await deactivate(third ?? '');
    const fromInactive = await readRack(third ?? '');
    expect(fromInactive.places.map((place) => place.id)).toEqual([second, third]);
  });

  it('#774 TC2 a place is in use when stock sits on it and empty otherwise', async () => {
    const { placeIds } = await seedRack(2);
    const [stocked, bare] = placeIds;
    await stockAt(stocked ?? '');
    const rack = await readRack(bare ?? '');
    expect(placeOf(rack, stocked ?? '').occupancy).toBe('in_use');
    expect(placeOf(rack, bare ?? '').occupancy).toBe('empty');
  });

  it('#774 TC2 a place whose stock was all issued is empty again', async () => {
    const { placeIds } = await seedRack(2);
    const [emptied, other] = placeIds;
    const stockKeyId = await stockAt(emptied ?? '');
    await runCommand(generalIssueCommand({ branchId: branchId(), ports }), {
      commandId: uuidv7(),
      businessDate: '2026-12-14',
      reasonCode: 'sample',
      lines: [{ stockKeyId, quantity: qty('4', 'NAR') }],
    });
    const rack = await readRack(other ?? '');
    expect(placeOf(rack, emptied ?? '').occupancy).toBe('empty');
  });

  it('#774 TC3 a place is locked while an open count freezes it, empty or not', async () => {
    const { placeIds } = await seedRack(6);
    const [emptyFrozen, stockedFrozen, posted, cancelled, inReview, untouched] = placeIds;
    await stockAt(stockedFrozen ?? '');
    await insertStockCount(database, { locationIds: [emptyFrozen ?? '', stockedFrozen ?? ''] });
    await insertStockCount(database, { locationIds: [posted ?? ''], state: 'posted' });
    await insertStockCount(database, { locationIds: [cancelled ?? ''], state: 'cancelled' });
    await insertStockCount(database, { locationIds: [inReview ?? ''], state: 'review' });
    const rack = await readRack(untouched ?? '');
    expect(rack.places.map((place) => place.lockedForCount)).toEqual([
      true,
      true,
      false,
      false,
      true,
      false,
    ]);
  });

  it('#774 TC3 a count that lists only some items still locks the place', async () => {
    const { placeIds } = await seedRack(1);
    const [place] = placeIds;
    const listedItem = await seedItem({ unit: 'NAR' });
    await stockAt(place ?? '');
    await insertStockCount(database, { locationIds: [place ?? ''], itemIds: [listedItem] });
    const rack = await readRack(place ?? '');
    expect(placeOf(rack, place ?? '').lockedForCount).toBe(true);
  });

  it('#774 TC4 a place with no parent gives a null rack and no places', async () => {
    const topLevel = await seedPlace({ code: 'TOP-1', parentId: null });
    const rack = await readRack(topLevel);
    expect(rack).toEqual({ rack: null, places: [] });
  });

  it('#774 TC4 a rack inside another location names that location', async () => {
    const zoneId = await seedPlace({ code: 'ZONE-1', parentId: null });
    const rackId = await seedPlace({ code: 'ZONE-1-RACK', parentId: zoneId });
    const placeId = await seedPlace({ code: 'ZONE-1-RACK-1', parentId: rackId });
    const rack = await readRack(placeId);
    expect(rack.rack).toMatchObject({ id: rackId, parentName: 'Name ZONE-1' });
  });

  it('#774 TC5 a place of another branch or tenant is 404', async () => {
    const otherBranch = await seedPlace({ code: 'OTHER-1', parentId: null, branchIndex: 1 });
    const branchUser = tenantBranchUser(homeTenant(database), 0);
    const otherTenant = database.fixture.tenants[1];
    if (otherTenant === undefined) {
      throw new Error('the fixture needs a second tenant');
    }
    const { placeIds } = await seedRack(1);
    expect(await readPlaceRack(readerOf(branchUser), otherBranch)).toBeNull();
    expect(
      await readPlaceRack(readerOf(otherTenant.users.corporate), placeIds[0] ?? ''),
    ).toBeNull();
    expect(await readPlaceRack(readerOf(), 'not-an-id')).toBeNull();
    const route = inventoryHttpController(database);
    await expect(
      route.placeRack(inventoryHttpRequest(tenantBranchId(homeTenant(database), 0)), uuidv7()),
    ).rejects.toMatchObject({ status: 404 });
  });

  it('#774 TC6 the statement count stays flat for 5 and 50 places', async () => {
    const { rackId, placeIds } = await seedRack(FEW_PLACES);
    const [first] = placeIds;
    await stockAt(first ?? '');
    await insertStockCount(database, { locationIds: [first ?? ''] });
    const { few, many } = await statementsBeforeAndAfterGrowth(rackId, first ?? '');
    expect(many).toBe(few);
  });

  it('#931 TC4 a bin with a rule shows its zone, capacity and use, and a bin with none shows nulls', async () => {
    const { placeIds } = await seedRack(2);
    const [ruled, bare] = placeIds;
    await ruleOn(ruled ?? '', { zoneKey: 'general', capacityUnits: 4 });
    await stockAt(ruled ?? '');
    const rack = await readRack(bare ?? '');
    expect(placeOf(rack, ruled ?? '')).toMatchObject({
      zoneKey: 'general',
      capacityUnits: 4,
      used: 1,
      occupancy: 'in_use',
    });
    expect(placeOf(rack, bare ?? '')).toMatchObject({
      zoneKey: null,
      capacityUnits: null,
      used: 0,
      occupancy: 'empty',
    });
  });

  it('#931 TC4 a place with no rule of its own takes the rule of its rack, found by path', async () => {
    const rackId = await seedPlace({ code: 'RACK-R', parentId: null });
    const placeId = await seedPlace({
      code: 'RACK-R-1',
      parentId: rackId,
      path: 'RACK-R/RACK-R-1',
    });
    await ruleOn(rackId, { zoneKey: 'general', capacityUnits: 3 });
    const rack = await readRack(placeId);
    expect(placeOf(rack, placeId)).toMatchObject({ zoneKey: 'general', capacityUnits: 3, used: 0 });
  });

  it('#933 TC12 a place never takes the rule of the same path in another branch', async () => {
    const seedRackIn = async (branchIndex: 0 | 1) => {
      const rackId = await seedPlace({ code: 'RACK-S', parentId: null, branchIndex });
      const placeId = await seedPlace({
        code: 'RACK-S-1',
        parentId: rackId,
        path: 'RACK-S/RACK-S-1',
        branchIndex,
      });
      return { rackId, placeId };
    };
    const here = await seedRackIn(0);
    const elsewhere = await seedRackIn(1);
    await ruleOn(
      elsewhere.rackId,
      { zoneKey: 'general', capacityUnits: 3 },
      tenantBranchId(homeTenant(database), 1),
    );

    const rackHere = await readRack(here.placeId);
    const rackElsewhere = await readRack(elsewhere.placeId);

    expect(placeOf(rackHere, here.placeId)).toMatchObject({ zoneKey: null, capacityUnits: null });
    expect(placeOf(rackElsewhere, elsewhere.placeId)).toMatchObject({ zoneKey: 'general' });
  });

  it('#931 TC4 the statement count stays flat for 5 and 50 places when rules and stock are read', async () => {
    const { rackId, placeIds } = await seedRack(FEW_PLACES);
    const [first] = placeIds;
    await ruleOn(first ?? '', { zoneKey: 'general', capacityUnits: 2 });
    await stockAt(first ?? '');
    const { few, many } = await statementsBeforeAndAfterGrowth(rackId, first ?? '');
    expect(many).toBe(few);
  });
});
