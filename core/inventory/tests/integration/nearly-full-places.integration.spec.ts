import { eq } from 'drizzle-orm';
import { placeRuleLimits } from '@loomtiq/contracts';
import { uuidv7 } from '@loomtiq/db';
import { asUser, useTestDatabase } from '@loomtiq/testing';
import { readNearlyFullPlaces } from '../../application/read-nearly-full-places';
import { savePlaceRuleCommand } from '../../index';
import { insertLocation } from '../../infra/location-repository';
import { location } from '../../infra/schema';
import { homeTenant, tenantBranchUser } from './branch-fixture';
import { nar, pallet, receiveAt, unitItem, type Parent } from './handling-unit-fixtures';
import {
  branchId,
  clerk,
  ports,
  qty,
  receiveStockAt,
  runCommand,
  seedItem,
  unitCodeOf,
  useFixtureDatabase,
} from './inventory-fixtures';
import { inventoryHttpController, inventoryHttpRequest } from './inventory-http-fixture';
import { insertStockCount } from './stock-count-fixture';
import { countingReaderOf, stockReaderOf, stockReadPorts } from './stock-read-fixture';

const database = useTestDatabase();
useFixtureDatabase(database);

const packWith = (limit: { nearlyFullPercent?: number }) => ({
  placeZones: () => ({ zones: [], ...limit }),
});
const at80Percent = packWith({ nearlyFullPercent: 80 });

async function seedBin(
  path: string,
  { capacityUnits = null, onBranch = 0 }: { capacityUnits?: number | null; onBranch?: 0 | 1 } = {},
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
  if (capacityUnits !== null) {
    await runCommand(savePlaceRuleCommand({ branchId: branchId(onBranch), ports: {} }), {
      commandId: uuidv7(),
      locationId: id,
      expectedVersion: null,
      zoneKey: null,
      capacityUnits,
    });
  }
  return id;
}

/** Receives that many boxes of one item, maybe all on one pallet. */
async function putBoxes(
  placeId: string,
  boxes: { count: number; parent?: Parent; onBranch?: 0 | 1 },
): Promise<void> {
  const itemId = await unitItem();
  await receiveAt(
    boxes.onBranch ?? 0,
    Array.from({ length: boxes.count }, () => ({
      itemId,
      variantId: null,
      quantity: nar('1'),
      toLocationId: placeId,
      handlingUnit: { code: `B-${uuidv7()}`, typeKey: 'type_box', parent: boxes.parent ?? null },
    })),
  );
}

const nearlyFull = (pack = at80Percent, user = clerk()) =>
  readNearlyFullPlaces(stockReaderOf(database, user), pack);

const codesOf = ({ places }: Awaited<ReturnType<typeof nearlyFull>>) =>
  places.map((place) => place.code);

describe('nearly full places read', () => {
  beforeEach(async () => {
    await database.reset();
    unitCodeOf.clear();
  });

  it('#1771 TC1 uses the limit of the pack: 80 of 100 is listed at 80 percent, 79 is not', async () => {
    const below = await seedBin('A-79', { capacityUnits: 100 });
    const reached = await seedBin('A-80', { capacityUnits: 100 });
    await putBoxes(below, { count: 79 });
    await putBoxes(reached, { count: 80 });

    expect(await nearlyFull()).toEqual({
      nearlyFullPercent: 80,
      placeCount: 1,
      places: [{ id: reached, code: 'A-80', path: 'A-80', used: 80, capacityUnits: 100 }],
    });
  });

  it('#1771 TC2 is off without a limit, or without the topic', async () => {
    await putBoxes(await seedBin('A', { capacityUnits: 1 }), { count: 1 });
    const off = { nearlyFullPercent: null, placeCount: 0, places: [] };

    expect(await nearlyFull(packWith({}))).toEqual(off);
    expect(await readNearlyFullPlaces(stockReaderOf(database, clerk()), {})).toEqual(off);
  });

  it('#1771 TC3 leaves out a place without a capacity', async () => {
    await putBoxes(await seedBin('A'), { count: 5 });

    expect(await nearlyFull()).toMatchObject({ placeCount: 0, places: [] });
  });

  it('#1771 counts a pallet with its boxes once, and each loose line once', async () => {
    const bin = await seedBin('A', { capacityUnits: 2 });
    await putBoxes(bin, { count: 3, parent: pallet('P1') });

    expect(codesOf(await nearlyFull())).toEqual([]);

    await receiveStockAt(await seedItem({ unit: 'NAR' }), bin, qty('1', 'NAR'));

    expect((await nearlyFull()).places).toMatchObject([{ code: 'A', used: 2 }]);
  });

  it('#1771 uses the capacity of the rack for a bin with no rule', async () => {
    await seedBin('R1', { capacityUnits: 1 });
    await putBoxes(await seedBin('R1/01'), { count: 1 });

    expect((await nearlyFull()).places).toMatchObject([{ code: 'R1-01', capacityUnits: 1 }]);
  });

  it('#1771 lists the fullest first, ten at most, and counts them all', async () => {
    for (let index = 0; index < placeRuleLimits.nearlyFullPlacesMax; index += 1) {
      await putBoxes(await seedBin(`A-${index}`, { capacityUnits: 1 }), { count: 1 });
    }
    await putBoxes(await seedBin('A-LESS', { capacityUnits: 5 }), { count: 4 });
    await putBoxes(await seedBin('Z-OVER', { capacityUnits: 1 }), { count: 2 });

    const { placeCount, places } = await nearlyFull();

    expect(placeCount).toBe(placeRuleLimits.nearlyFullPlacesMax + 2);
    expect(places.map((place) => place.code)).toEqual([
      'Z-OVER',
      ...Array.from(
        { length: placeRuleLimits.nearlyFullPlacesMax - 1 },
        (_, index) => `A-${index}`,
      ),
    ]);
  });

  it('#1771 lists a place that a count freezes', async () => {
    const counted = await seedBin('A', { capacityUnits: 1 });
    await putBoxes(counted, { count: 1 });
    await insertStockCount(database, { locationIds: [counted] });

    expect(codesOf(await nearlyFull())).toEqual(['A']);
  });

  it('#1771 leaves out a closed place', async () => {
    const closed = await seedBin('A', { capacityUnits: 1 });
    await putBoxes(closed, { count: 1 });
    await asUser(database, clerk(), (tx) =>
      tx.update(location).set({ active: false }).where(eq(location.id, closed)),
    );

    expect(codesOf(await nearlyFull())).toEqual([]);
  });

  it('#1771 TC1 the route uses the limit the host loaded', async () => {
    await putBoxes(await seedBin('A', { capacityUnits: 1 }), { count: 1 });
    const routes = inventoryHttpController(database, {
      ports: { ...ports, ...stockReadPorts(), ...at80Percent },
    });

    const answer = await routes.nearlyFullPlaces(inventoryHttpRequest(branchId()));

    expect(answer.data).toMatchObject({ nearlyFullPercent: 80, placeCount: 1 });
  });

  it("#1771 lists only the places of the caller's branches", async () => {
    const other = await seedBin('OTHER', { capacityUnits: 1, onBranch: 1 });
    await putBoxes(other, { count: 1, onBranch: 1 });
    const branchUser = (index: 0 | 1) => tenantBranchUser(homeTenant(database), index);

    expect(codesOf(await nearlyFull(at80Percent, branchUser(0)))).toEqual([]);
    expect(codesOf(await nearlyFull(at80Percent, branchUser(1)))).toEqual(['OTHER']);
  });

  it('#1771 sends as many statements for many places as for one', async () => {
    await putBoxes(await seedBin('A-0', { capacityUnits: 1 }), { count: 1 });
    const counting = countingReaderOf(database, clerk());
    const statementsOfRead = async () => {
      const before = counting.statements();
      await readNearlyFullPlaces(counting.reader, at80Percent);
      return counting.statements() - before;
    };
    try {
      // The first read opens the connection, which sends statements of its own.
      await statementsOfRead();
      const forOnePlace = await statementsOfRead();
      for (const code of ['A-1', 'A-2', 'A-3', 'A-4']) {
        await putBoxes(await seedBin(code, { capacityUnits: 1 }), { count: 1 });
      }
      expect(await statementsOfRead()).toBe(forOnePlace);
    } finally {
      await counting.end();
    }
  });
});
