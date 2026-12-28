import { dockDoorErrors } from '@loomtiq/contracts';
import { uuidv7 } from '@loomtiq/db';
import { asUser, countingDatabase } from '@loomtiq/testing';
import { executeCommand } from '@loomtiq/write';
import { readDockDoors } from '../../application/read-dock-doors';
import { readGateVisit, readOnSiteVisits } from '../../application/read-gate-visit';
import { assignDockDoorCommand, recordGateOutCommand } from '../../index';
import { updateDockDoor } from '../../infra/dock-door-repository';
import { gateVisitDoor } from '../../infra/schema';
import { doorReader, giveDoor, stampOf, vehicleOnSite } from './dock-door-fixture';
import { auditedValues, callerWith, database, home, readAs, storeDoor } from './gate-fixture';
import { gateIn, gateInBody, gateInOutcome, receipts, storedVisits } from './let-in-fixture';

const reader = (db = database.app) => ({
  ...doorReader(),
  db,
  ports: { lookupExpectedReceipts: receipts.lookup },
});

const bodyFor = (dockDoorId?: string) => gateInBody([receipts.add('submitted')], { dockDoorId });
const gateInAt = async (dockDoorId?: string) =>
  (await gateIn(bodyFor(dockDoorId))).data.gateVisitId;

async function gateOut(gateVisitId: string) {
  const command = recordGateOutCommand({ branchId: home().branch.id });
  const body = { commandId: uuidv7(), businessDate: '2026-12-07', gateVisitId };
  return executeCommand(await callerWith(home().user), command, body);
}

async function moveTo(gateVisitId: string, dockDoorId: string) {
  const command = assignDockDoorCommand({ branchId: home().branch.id });
  const body = { commandId: uuidv7(), businessDate: '2026-12-07', gateVisitId, dockDoorId };
  return executeCommand(await callerWith(home().user), command, body);
}

/** The visit on each door of the branch, in code order; null for a free door. */
async function visitsOnDoors() {
  const { rows } = await readDockDoors(reader(), home().branch.id, {});
  return rows.map((door) => door.vehicleOnDoor?.gateVisitId ?? null);
}

describe('the door of a vehicle from gate-in to gate-out', () => {
  beforeEach(async () => {
    await database.reset();
  });

  it('#2021 TC1 puts the vehicle on the door named at gate-in, and the read shows it', async () => {
    const door = await storeDoor('DOCK-1');

    const visit = await readGateVisit(reader(), await gateInAt(door));

    expect(visit.dockDoor).toEqual({
      id: door,
      code: 'DOCK-1',
      name: 'DOCK-1',
      assignedAt: visit.gateInAt,
    });
    expect(await visitsOnDoors()).toEqual([visit.id]);
    expect((await auditedValues(home().user, visit.id)).get('dock_door')).toBe('DOCK-1');
  });

  it('#2021 TC2 refuses a gate-in at a door that has another vehicle, and records no visit', async () => {
    const door = await storeDoor('DOCK-1');
    const first = await vehicleOnSite();
    await giveDoor(first, door);

    expect(await gateInOutcome(bodyFor(door))).toBe(dockDoorErrors.dockDoorOccupied.code);
    expect((await storedVisits()).map((visit) => visit.id)).toEqual([first]);
  });

  it('#2021 TC3 refuses a gate-in at an unknown door or one that is switched off', async () => {
    const off = await storeDoor('DOCK-1');
    await asUser(database, home().user, (tx) =>
      updateDockDoor(tx, {
        dockDoorId: off,
        values: { code: 'DOCK-1', name: 'Dock 1', status: 'inactive' },
        stamp: { ...stampOf(home().user), version: 2 },
      }),
    );

    expect(await gateInOutcome(bodyFor(off))).toBe(dockDoorErrors.dockDoorInactive.code);
    expect(await gateInOutcome(bodyFor(uuidv7()))).toBe(dockDoorErrors.dockDoorNotFound.code);
    expect(await storedVisits()).toEqual([]);
  });

  it('#2021 TC4 has no door for a vehicle that waits for one', async () => {
    expect((await readGateVisit(reader(), await gateInAt())).dockDoor).toBeNull();
  });

  it('#2021 TC5 frees the door when the guard records the gate-out', async () => {
    const vehicle = await gateInAt(await storeDoor('DOCK-1'));

    await gateOut(vehicle);

    expect(await visitsOnDoors()).toEqual([null]);
  });

  it('#2021 TC6 frees the door of a voided visit for the same vehicle that comes in again', async () => {
    const door = await storeDoor('DOCK-1');
    const replaced = receipts.add('submitted');
    const first = (await gateIn(gateInBody([replaced], { dockDoorId: door }))).data.gateVisitId;
    receipts.void(replaced);

    const again = await gateInAt(door);

    expect(await visitsOnDoors()).toEqual([again]);
    expect((await readGateVisit(reader(), first)).gateOutAt).not.toBeNull();
  });

  it('#2021 TC7 TC10 leaves no door taken, and shows the last door of a vehicle that left', async () => {
    const [first, second] = [await storeDoor('DOCK-1'), await storeDoor('DOCK-2')];
    const vehicle = await gateInAt(first);
    await moveTo(vehicle, second);
    await moveTo(vehicle, first);

    await gateOut(vehicle);

    const rows = await readAs(home().user, (tx) => tx.select().from(gateVisitDoor));
    expect(rows.map((row) => row.onDoor)).toEqual([false, false, false]);
    expect((await readGateVisit(reader(), vehicle)).dockDoor).toMatchObject({ id: first });
  });

  it('#2021 TC9 reads the doors of a page in one query', async () => {
    const counting = countingDatabase(database.appUrl, 1);
    const statementsOfPage = async () => {
      counting.reset();
      const { rows } = await readOnSiteVisits(reader(counting.db), {});
      return { rows, statements: counting.statements() };
    };
    await gateInAt(await storeDoor('DOCK-01'));
    const oneVisit = await statementsOfPage();
    for (const code of ['02', '03', '04', '05', '06', '07', '08', '09', '10']) {
      await gateInAt(await storeDoor(`DOCK-${code}`));
    }

    const tenVisits = await statementsOfPage();
    await counting.end();

    expect(new Set(tenVisits.rows.map((row) => row.dockDoor?.code)).size).toBe(10);
    expect(tenVisits.statements).toBe(oneVisit.statements);
  });
});
