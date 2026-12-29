import { dockDoorErrors, type DockDoorResult } from '@loomtiq/contracts';
import { uuidv7 } from '@loomtiq/db';
import { asUser } from '@loomtiq/testing';
import { executeCommand } from '@loomtiq/write';
import { saveDockDoorCommand } from '../../index';
import { findDockDoors, lockDockDoor } from '../../infra/dock-door-repository';
import { findVehiclesOnDoors } from '../../infra/visit-door-repository';
import {
  giveDoor,
  giveDoorIn,
  refusalOf,
  TIME_TO_ASK_FOR_THE_LOCK_MS,
  vehicleOnSite,
} from './dock-door-fixture';
import { SlotCommands } from './dock-slot-fixture';
import {
  auditedValues,
  callerWith,
  database,
  ExpectedReceipts,
  home,
  optionsFor,
  readAs,
  storeDoor,
} from './gate-fixture';

async function save(door: object, granted?: readonly string[]) {
  const body = {
    commandId: uuidv7(),
    businessDate: '2026-12-07',
    expectedVersion: null,
    code: 'DOCK-1',
    name: 'Dock 1',
    status: 'active',
    ...door,
  };
  return executeCommand(
    await callerWith(home().user, granted),
    saveDockDoorCommand(optionsFor(new ExpectedReceipts())),
    body,
  );
}

const statusOf = async (saved: Promise<{ ['data']: DockDoorResult }>) => (await saved).data.status;
const storedDoors = () =>
  readAs(home().user, (tx) => findDockDoors(tx, { branchId: home().branch.id }));

describe('save a dock door', () => {
  beforeEach(async () => {
    await database.reset();
  });

  it('#2018 TC1 adds an active door at version 1, with an audit row', async () => {
    const { dockDoorId, status, version } = (await save({})).data;

    expect({ status, version }).toEqual({ status: 'active', version: 1 });
    expect(await storedDoors()).toMatchObject([{ id: dockDoorId, code: 'DOCK-1', name: 'Dock 1' }]);
    expect(await auditedValues(home().user, dockDoorId)).toEqual(
      new Map([
        ['code', 'DOCK-1'],
        ['name', 'Dock 1'],
        ['status', 'active'],
        ['write_outcome', 'created'],
      ]),
    );
  });

  it('#2018 TC2 refuses a code that is in use, whatever its letter case', async () => {
    await storeDoor('DOCK-1');
    const second = await storeDoor('DOCK-2');

    expect(await refusalOf(save({ code: 'dock-1' }))).toBe(dockDoorErrors.dockDoorCodeTaken.code);
    expect(await refusalOf(save({ dockDoorId: second, expectedVersion: 1, code: 'dock-1' }))).toBe(
      dockDoorErrors.dockDoorCodeTaken.code,
    );
    expect(await storedDoors()).toHaveLength(2);
  });

  it('#2018 TC3 renames at the version read, and refuses a stale version', async () => {
    const dockDoorId = await storeDoor('DOCK-1');

    const renamed = await save({ dockDoorId, expectedVersion: 1, name: 'North dock' });
    const stale = save({ dockDoorId, expectedVersion: 1, name: 'South dock' });

    expect(renamed.data.version).toBe(2);
    await expect(stale).rejects.toMatchObject({ conflict: { version: 2 } });
    expect(await storedDoors()).toMatchObject([{ name: 'North dock', version: 2 }]);
  });

  it('#2018 refuses a door that is not of the branch', async () => {
    const elsewhere = await storeDoor('DOCK-1', home().otherBranch.id);

    for (const dockDoorId of [elsewhere, uuidv7()]) {
      expect(await refusalOf(save({ dockDoorId, expectedVersion: 1 }))).toBe(
        dockDoorErrors.dockDoorNotFound.code,
      );
    }
  });

  it('#2018 TC4 keeps a door active while a vehicle is on it', async () => {
    const dockDoorId = await storeDoor('DOCK-1');
    const gateVisitId = await vehicleOnSite();
    await giveDoor(gateVisitId, dockDoorId);

    const refused = await refusalOf(save({ dockDoorId, expectedVersion: 1, status: 'inactive' }));

    expect(refused).toBe(dockDoorErrors.dockDoorInUse.code);
    expect(await storedDoors()).toMatchObject([{ status: 'active', version: 1 }]);
  });

  it('#2030 TC9 keeps a door active while a slot is booked at it', async () => {
    const dockDoorId = await storeDoor('DOCK-1');
    const slots = new SlotCommands(dockDoorId);
    const { dockSlotId } = (await slots.book()).data;
    const switchOff = () => refusalOf(save({ dockDoorId, expectedVersion: 1, status: 'inactive' }));

    expect(await switchOff()).toBe(dockDoorErrors.dockDoorInUse.code);
    await slots.cancel(dockSlotId);
    expect(await switchOff()).toBe('done');
  });

  it('#2018 TC5 switches a free door off and on again', async () => {
    const dockDoorId = await storeDoor('DOCK-1');

    expect(await statusOf(save({ dockDoorId, expectedVersion: 1, status: 'inactive' }))).toBe(
      'inactive',
    );
    expect(await statusOf(save({ dockDoorId, expectedVersion: 2, status: 'active' }))).toBe(
      'active',
    );
  });

  it('#2018 TC6 waits for a vehicle that is being given the door, and then refuses', async () => {
    const dockDoorId = await storeDoor('DOCK-1');
    const gateVisitId = await vehicleOnSite();
    let switchedOff = Promise.resolve('');

    await asUser(database, home().user, async (tx) => {
      await lockDockDoor(tx, { branchId: home().branch.id, dockDoorId });
      switchedOff = refusalOf(save({ dockDoorId, expectedVersion: 1, status: 'inactive' }));
      await new Promise((resolve) => setTimeout(resolve, TIME_TO_ASK_FOR_THE_LOCK_MS));
      await giveDoorIn(tx, { gateVisitId, dockDoorId });
    });

    expect(await switchedOff).toBe(dockDoorErrors.dockDoorInUse.code);
    expect(await storedDoors()).toMatchObject([{ status: 'active' }]);
    const onDoor = await readAs(home().user, (tx) => findVehiclesOnDoors(tx, [dockDoorId]));
    expect(onDoor).toMatchObject([{ gateVisitId }]);
  });

  it('#2018 TC7 refuses a person who may only view the doors', async () => {
    await expect(save({}, ['gate.dock-door.view'])).rejects.toMatchObject({ code: 'AUTH-005' });
    expect(await storedDoors()).toEqual([]);
  });

  it('#2018 TC8 adds one door when the same command arrives twice', async () => {
    const commandId = uuidv7();

    const [first, second] = [await save({ commandId }), await save({ commandId })];

    expect(second.data).toEqual(first.data);
    expect(await storedDoors()).toHaveLength(1);
  });
});
