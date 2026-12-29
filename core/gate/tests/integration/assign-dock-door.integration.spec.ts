import { dockDoorErrors, gateCommandErrors } from '@loomtiq/contracts';
import { uuidv7 } from '@loomtiq/db';
import { asUser } from '@loomtiq/testing';
import { executeCommand } from '@loomtiq/write';
import { GateController } from '../../api/gate.controller';
import { assignDockDoorCommand } from '../../index';
import { updateDockDoor } from '../../infra/dock-door-repository';
import { findVisitById } from '../../infra/gate-visit-repository';
import { gateVisitDoor } from '../../infra/schema';
import { giveDoor, refusalOf, stampOf, vehicleOnSite } from './dock-door-fixture';
import {
  auditedValues,
  callerWith,
  database,
  home,
  readAs,
  storeDoor,
  storeGateOut,
} from './gate-fixture';

const bodyOf = (gateVisitId: string, dockDoorId: string) => ({
  commandId: uuidv7(),
  businessDate: '2026-12-07',
  gateVisitId,
  dockDoorId,
});

async function assign(body: object, granted?: readonly string[]) {
  const command = assignDockDoorCommand({ branchId: home().branch.id });
  return executeCommand(await callerWith(home().user, granted), command, body);
}

const outcomeOf = (gateVisitId: string, dockDoorId: string) =>
  refusalOf(assign(bodyOf(gateVisitId, dockDoorId)));

/** Each door row of the visits, as its door and whether the vehicle is on it. */
const doorRows = async () => {
  const rows = await readAs(home().user, (tx) =>
    tx.select().from(gateVisitDoor).orderBy(gateVisitDoor.id),
  );
  return rows.map((row) => [row.gateVisitId, row.dockDoorId, row.onDoor]);
};

const visitRow = (id: string) => readAs(home().user, (tx) => findVisitById(tx, id));

const switchOff = (dockDoorId: string) =>
  asUser(database, home().user, (tx) =>
    updateDockDoor(tx, {
      dockDoorId,
      values: { code: 'OFF', name: 'Off', status: 'inactive' },
      stamp: { ...stampOf(home().user), version: 2 },
    }),
  );

describe('give a vehicle on site a dock door', () => {
  beforeEach(async () => {
    await database.reset();
  });

  it('#2020 TC1 puts the vehicle on the door, and leaves the visit row alone', async () => {
    const [door, vehicle] = [await storeDoor('DOCK-1'), await vehicleOnSite()];
    const before = await visitRow(vehicle);

    const { dockDoor } = (await assign(bodyOf(vehicle, door))).data;

    const [row] = await readAs(home().user, (tx) => tx.select().from(gateVisitDoor));
    expect(row).toMatchObject({
      dockDoorId: door,
      onDoor: true,
      assignedById: home().user.id,
      assignedByName: home().user.email,
    });
    expect(row?.assignedAt.toISOString()).toBe(dockDoor.assignedAt);
    expect(dockDoor).toMatchObject({ id: door, code: 'DOCK-1' });
    expect(await visitRow(vehicle)).toEqual(before);
    expect((await auditedValues(home().user, vehicle)).get('dock_door')).toBe('DOCK-1');
  });

  it('#2020 TC2 moves the vehicle to another door, and frees the first', async () => {
    const [first, second] = [await storeDoor('DOCK-1'), await storeDoor('DOCK-2')];
    const [vehicle, next] = [await vehicleOnSite(), await vehicleOnSite()];
    await assign(bodyOf(vehicle, first));

    await assign(bodyOf(vehicle, second));

    expect(await doorRows()).toEqual([
      [vehicle, first, false],
      [vehicle, second, true],
    ]);
    expect(await outcomeOf(next, first)).toBe('done');
  });

  it('#2020 TC3 refuses a door that has another vehicle', async () => {
    const [door, first, second] = [
      await storeDoor('DOCK-1'),
      await vehicleOnSite(),
      await vehicleOnSite(),
    ];
    await assign(bodyOf(first, door));

    expect(await outcomeOf(second, door)).toBe(dockDoorErrors.dockDoorOccupied.code);
    expect(await doorRows()).toEqual([[first, door, true]]);
  });

  it('#2020 TC4 gives the last free door to one of two vehicles sent at once', async () => {
    const [door, first, second] = [
      await storeDoor('DOCK-1'),
      await vehicleOnSite(),
      await vehicleOnSite(),
    ];

    const outcomes = await Promise.all([outcomeOf(first, door), outcomeOf(second, door)]);

    expect(outcomes.sort()).toEqual([dockDoorErrors.dockDoorOccupied.code, 'done']);
    expect(await doorRows()).toHaveLength(1);
  });

  it('#2020 TC5 refuses a door that is switched off, unknown or of another branch', async () => {
    const vehicle = await vehicleOnSite();
    const off = await storeDoor('DOCK-1');
    await switchOff(off);
    const elsewhere = await storeDoor('DOCK-2', home().otherBranch.id);

    expect(await outcomeOf(vehicle, off)).toBe(dockDoorErrors.dockDoorInactive.code);
    expect(await outcomeOf(vehicle, uuidv7())).toBe(dockDoorErrors.dockDoorNotFound.code);
    expect(await outcomeOf(vehicle, elsewhere)).toBe(dockDoorErrors.dockDoorNotFound.code);
  });

  it('#2020 TC6 refuses a vehicle that has left, or is not at the branch', async () => {
    const [door, left] = [await storeDoor('DOCK-1'), await vehicleOnSite()];
    await storeGateOut(home().user, left, new Date());
    const elsewhere = await vehicleOnSite(home().otherBranch.id);

    expect(await outcomeOf(left, door)).toBe(gateCommandErrors.gateVisitAlreadyOut.code);
    expect(await outcomeOf(elsewhere, door)).toBe(gateCommandErrors.gateVisitNotFound.code);
  });

  it('#2020 TC7 refuses the door the vehicle is on already', async () => {
    const [door, vehicle] = [await storeDoor('DOCK-1'), await vehicleOnSite()];
    await giveDoor(vehicle, door);

    expect(await outcomeOf(vehicle, door)).toBe(dockDoorErrors.dockDoorUnchanged.code);
  });

  it('#2020 TC8 refuses a person who may only record a gate-in', async () => {
    const body = bodyOf(await vehicleOnSite(), await storeDoor('DOCK-1'));

    await expect(assign(body, ['gate.visit.save'])).rejects.toMatchObject({ code: 'AUTH-005' });
    expect(await doorRows()).toEqual([]);
  });

  it('#2020 TC9 writes one row when the same command arrives twice', async () => {
    const body = bodyOf(await vehicleOnSite(), await storeDoor('DOCK-1'));

    const [first, second] = [await assign(body), await assign(body)];

    expect(second.data).toEqual(first.data);
    expect(await doorRows()).toHaveLength(1);
  });

  it('#2020 refuses a body that names another vehicle than the address', async () => {
    const controller = new GateController({} as never);

    await expect(
      controller.assignDockDoor({} as never, uuidv7(), bodyOf(uuidv7(), uuidv7())),
    ).rejects.toMatchObject({ fields: [{ field: 'gateVisitId' }] });
  });
});
