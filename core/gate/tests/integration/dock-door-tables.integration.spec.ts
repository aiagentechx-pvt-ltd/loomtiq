import { eq } from 'drizzle-orm';
import { uuidv7, type AppDatabase } from '@loomtiq/db';
import {
  asUser,
  defineTenantIsolation,
  expectPostgres,
  type SeededTenant,
  type SeededUser,
} from '@loomtiq/testing';
import { isUniqueViolationOn, type WriteStamp } from '@loomtiq/write';
import { findDockDoors, lockDockDoor } from '../../infra/dock-door-repository';
import {
  DOCK_DOOR_CODE_INDEX,
  DOOR_ONE_VEHICLE_INDEX,
  gateDockDoor,
  gateVisitDoor,
} from '../../infra/schema';
import {
  clearDoorOfVisits,
  findDoorsOfVisits,
  findVehiclesOnDoors,
  insertVisitDoor,
} from '../../infra/visit-door-repository';
import {
  database,
  home,
  insertDoorIn,
  insertVisitIn,
  readAs,
  storeDoor,
  storeVisit,
  VEHICLE_REF,
} from './gate-fixture';
import { isolationSubject } from './gate-isolation';

const CHECK_VIOLATION = '23514';
const FOREIGN_KEY_VIOLATION = '23503';
/** Long enough for the second transaction to reach the lock. */
const TIME_TO_ASK_FOR_THE_LOCK_MS = 300;
const CURRENT_DOOR_INDEX = 'gate_visit_door_current_uidx';

const stampOf = (user: SeededUser): WriteStamp => ({
  tenantId: user.tenantId,
  actorId: user.id,
  at: new Date(),
  version: 1,
});

async function giveDoorIn(
  tx: AppDatabase,
  user: SeededUser,
  given: { branchId: string; gateVisitId: string; dockDoorId: string },
): Promise<void> {
  await insertVisitDoor(tx, {
    ...given,
    assignedBy: { id: user.id, name: user.email },
    stamp: stampOf(user),
  });
}

function insertDoorFor(tx: AppDatabase, tenant: SeededTenant): Promise<string> {
  const branchId = tenant.branches[0]?.id ?? '';
  return insertDoorIn(tx, tenant.users.corporate, { branchId, code: uuidv7().slice(-20) });
}

async function insertVisitDoorFor(tx: AppDatabase, tenant: SeededTenant): Promise<string> {
  const user = tenant.users.corporate;
  const branchId = tenant.branches[0]?.id ?? '';
  const gateVisitId = await insertVisitIn(tx, user, {
    branchId,
    gateInAt: new Date(),
    expectedReceiptIds: [uuidv7()],
  });
  await giveDoorIn(tx, user, {
    branchId,
    gateVisitId,
    dockDoorId: await insertDoorFor(tx, tenant),
  });
  const [row] = await tx
    .select({ id: gateVisitDoor.id })
    .from(gateVisitDoor)
    .where(eq(gateVisitDoor.gateVisitId, gateVisitId));
  if (!row) {
    throw new Error(`visit ${gateVisitId} has no door`);
  }
  return row.id;
}

// #2017 TC7: two-tenant isolation
defineTenantIsolation(isolationSubject(gateDockDoor, 'gate_dock_door', insertDoorFor));
defineTenantIsolation(isolationSubject(gateVisitDoor, 'gate_visit_door', insertVisitDoorFor));

describe('dock door tables', () => {
  beforeEach(async () => {
    await database.reset();
  });

  const vehicleOnSite = () =>
    storeVisit(home().user, {
      branchId: home().branch.id,
      gateInAt: new Date(),
      expectedReceiptIds: [uuidv7()],
    });
  const giveDoor = (gateVisitId: string, dockDoorId: string) =>
    asUser(database, home().user, (tx) =>
      giveDoorIn(tx, home().user, { branchId: home().branch.id, gateVisitId, dockDoorId }),
    );
  const leaveDoor = (gateVisitId: string) =>
    asUser(database, home().user, (tx) =>
      clearDoorOfVisits(tx, { gateVisitIds: [gateVisitId], stamp: stampOf(home().user) }),
    );
  const refusedOn = (index: string) => (error: unknown) => isUniqueViolationOn(error, index);

  it('#2017 TC1 keeps a door code once in a branch, whatever its letter case', async () => {
    await storeDoor('DOCK-1');

    await expect(storeDoor('dock-1')).rejects.toSatisfy(refusedOn(DOCK_DOOR_CODE_INDEX));
    await storeDoor('DOCK-1', home().otherBranch.id);

    const doors = await readAs(home().user, (tx) =>
      findDockDoors(tx, { branchId: home().branch.id }),
    );
    expect(doors.map((door) => door.code)).toEqual(['DOCK-1']);
  });

  it('#2017 TC2 refuses a door status that is not in the list', async () => {
    const door = await storeDoor('DOCK-1');

    await expectPostgres(CHECK_VIOLATION, () =>
      asUser(database, home().user, (tx) =>
        tx
          .update(gateDockDoor)
          .set({ status: 'closed' as never })
          .where(eq(gateDockDoor.id, door)),
      ),
    );
  });

  it('#2017 TC3 TC4 takes one vehicle on a door, and another once the first moved off it', async () => {
    const door = await storeDoor('DOCK-1');
    const [first, second] = [await vehicleOnSite(), await vehicleOnSite()];
    await giveDoor(first, door);

    await expect(giveDoor(second, door)).rejects.toSatisfy(refusedOn(DOOR_ONE_VEHICLE_INDEX));
    await leaveDoor(first);
    await giveDoor(second, door);

    const onDoor = await readAs(home().user, (tx) => findVehiclesOnDoors(tx, [door]));
    expect(onDoor).toMatchObject([{ gateVisitId: second, vehicleRef: VEHICLE_REF }]);
  });

  it('#2017 TC5 keeps one current door for a visit, and its earlier doors as history', async () => {
    const [firstDoor, secondDoor] = [await storeDoor('DOCK-1'), await storeDoor('DOCK-2')];
    const visit = await vehicleOnSite();
    await giveDoor(visit, firstDoor);

    await expect(giveDoor(visit, secondDoor)).rejects.toSatisfy(refusedOn(CURRENT_DOOR_INDEX));
    await leaveDoor(visit);
    await giveDoor(visit, secondDoor);

    const doors = await readAs(home().user, (tx) => findDoorsOfVisits(tx, [visit]));
    expect(doors.map((door) => [door.code, door.onDoor])).toEqual([
      ['DOCK-2', true],
      ['DOCK-1', false],
    ]);
  });

  it('#2017 TC6 refuses a door of another branch for a visit', async () => {
    const elsewhere = await storeDoor('DOCK-1', home().otherBranch.id);
    const visit = await vehicleOnSite();

    await expectPostgres(FOREIGN_KEY_VIOLATION, () => giveDoor(visit, elsewhere));
  });

  it('#2017 TC8 makes a second command wait for the door until the first one ends', async () => {
    const target = { branchId: home().branch.id, dockDoorId: await storeDoor('DOCK-1') };
    const turns: string[] = [];
    let second = Promise.resolve();

    await asUser(database, home().user, async (tx) => {
      await lockDockDoor(tx, target);
      second = asUser(database, home().user, async (other) => {
        await lockDockDoor(other, target);
        turns.push('second holds the door');
      });
      await new Promise((resolve) => setTimeout(resolve, TIME_TO_ASK_FOR_THE_LOCK_MS));
      turns.push('first ends');
    });
    await second;

    expect(turns).toEqual(['first ends', 'second holds the door']);
  });
});
