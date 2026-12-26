import { asUser } from '@loomtiq/testing';
import { readDockDoors } from '../../application/read-dock-doors';
import { updateDockDoor } from '../../infra/dock-door-repository';
import { doorReader, giveDoor, leaveDoor, stampOf, vehicleOnSite } from './dock-door-fixture';
import { database, home, storeDoor, VEHICLE_REF } from './gate-fixture';

const read = (query: object = {}) => readDockDoors(doorReader(), home().branch.id, query);

const switchOff = (dockDoorId: string, code: string) =>
  asUser(database, home().user, (tx) =>
    updateDockDoor(tx, {
      dockDoorId,
      values: { code, name: code, status: 'inactive' },
      stamp: { ...stampOf(home().user), version: 2 },
    }),
  );

const doorRow = (id: string, code: string) => ({
  id,
  code,
  name: code,
  status: 'active',
  version: 1,
  vehicleOnDoor: null,
});

describe('the read of the dock doors', () => {
  beforeEach(async () => {
    await database.reset();
  });

  it('#2019 TC1 lists the doors in code order, with the vehicle on the one that has it', async () => {
    const third = await storeDoor('DOCK-3');
    const first = await storeDoor('DOCK-1');
    const second = await storeDoor('DOCK-2');
    await switchOff(third, 'DOCK-3');
    const gateVisitId = await vehicleOnSite();
    await giveDoor(gateVisitId, second);

    const { rows, total } = await read();

    const vehicleOnDoor = { gateVisitId, vehicleRef: VEHICLE_REF };
    expect(rows).toEqual([
      doorRow(first, 'DOCK-1'),
      { ...doorRow(second, 'DOCK-2'), vehicleOnDoor },
      { ...doorRow(third, 'DOCK-3'), status: 'inactive', version: 2 },
    ]);
    expect(total).toBe(3);
  });

  it('#2019 TC2 lists only the doors of the active branch', async () => {
    await storeDoor('DOCK-1');
    await storeDoor('DOCK-9', home().otherBranch.id);

    expect((await read()).rows.map((door) => door.code)).toEqual(['DOCK-1']);
  });

  it('#2019 TC3 leaves inactive doors out when only active ones are asked', async () => {
    await storeDoor('DOCK-1');
    await switchOff(await storeDoor('DOCK-2'), 'DOCK-2');

    const { rows, total } = await read({ status: 'active' });

    expect(rows.map((door) => door.code)).toEqual(['DOCK-1']);
    expect(total).toBe(1);
  });

  it('#2019 TC4 shows a door as free once its vehicle left it', async () => {
    const door = await storeDoor('DOCK-1');
    const gateVisitId = await vehicleOnSite();
    await giveDoor(gateVisitId, door);
    await leaveDoor(gateVisitId);

    expect((await read()).rows).toMatchObject([{ code: 'DOCK-1', vehicleOnDoor: null }]);
  });
});
