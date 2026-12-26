import { describe, expect, it } from 'vitest';
import {
  dockDoorErrors,
  gateCommandErrors,
  recordGateInSchema,
  type SaveDockDoorInput,
} from '@loomtiq/contracts';
import { newCommandId } from '@loomtiq/ui/form';
import { gateSampleIds, heldReceiptChoice } from './gate-sample';
import { MemoryGateApi } from './memory-gate-api';

const envelope = () => ({ commandId: newCommandId(), businessDate: '2026-12-01' });
const { visit, dockDoor, dockDoorOther } = gateSampleIds;

const newApi = () => new MemoryGateApi({ withSampleVisit: true, withSampleDoors: true });

const assign = (gateVisitId: string, dockDoorId: string) => ({
  ...envelope(),
  gateVisitId,
  dockDoorId,
});

function gateInOn(dockDoorId?: string) {
  return recordGateInSchema.parse({
    ...envelope(),
    vehicleRef: 'TRK-9001',
    driverName: 'Asha',
    expectedReceiptIds: [heldReceiptChoice.expectedReceiptId],
    dockDoorId,
  });
}

function doorChange(changes: Partial<SaveDockDoorInput>): SaveDockDoorInput {
  return {
    ...envelope(),
    dockDoorId: dockDoor,
    expectedVersion: 1,
    code: 'DOCK-1',
    name: 'Dock 1',
    status: 'active',
    ...changes,
  };
}

const refusedWith = (error: { code: string }) => ({ ok: false, failure: { code: error.code } });

describe('dock doors of the memory gate api', () => {
  it('#2023 TC5 refuses an occupied door to a second vehicle, in an assign and at gate-in', async () => {
    const api = newApi();
    await api.assignDockDoor(assign(visit, dockDoor));
    expect(await api.recordGateIn(gateInOn(dockDoor))).toMatchObject(
      refusedWith(dockDoorErrors.dockDoorOccupied),
    );

    const arrived = await api.recordGateIn(gateInOn());
    const secondVisitId = arrived.ok ? arrived.visit.gateVisitId : '';
    expect(await api.assignDockDoor(assign(secondVisitId, dockDoor))).toMatchObject(
      refusedWith(dockDoorErrors.dockDoorOccupied),
    );
  });

  it('#2023 shows the door on the visit and the vehicle on the door, and frees the old door on a move', async () => {
    const api = newApi();
    await api.assignDockDoor(assign(visit, dockDoor));
    await api.assignDockDoor(assign(visit, dockDoorOther));

    expect((await api.visit(visit))?.dockDoor).toMatchObject({ code: 'DOCK-2', name: 'Dock 2' });
    const { rows } = await api.dockDoors();
    expect(rows.map((door) => door.vehicleOnDoor?.vehicleRef ?? null)).toEqual([
      null,
      'TRK-4471',
      null,
    ]);
  });

  it('#2023 gives the door that a gate-in names', async () => {
    const api = newApi();
    await api.recordGateIn(gateInOn(dockDoor));

    const { rows } = await api.dockDoors();
    expect(rows[0]?.vehicleOnDoor?.vehicleRef).toBe('TRK-9001');
  });

  it('#2023 refuses the same gate-in id with another door as idempotency_conflict', async () => {
    const api = newApi();
    const gateIn = gateInOn(dockDoor);
    await api.recordGateIn(gateIn);

    expect(await api.recordGateIn({ ...gateIn, dockDoorId: dockDoorOther })).toMatchObject(
      refusedWith({ code: 'idempotency_conflict' }),
    );
  });

  it('#2023 shows a renamed door by its new name on the visit', async () => {
    const api = newApi();
    await api.assignDockDoor(assign(visit, dockDoor));
    await api.saveDockDoor(doorChange({ name: 'North dock' }));

    expect((await api.visit(visit))?.dockDoor).toMatchObject({
      code: 'DOCK-1',
      name: 'North dock',
    });
  });

  it('#2023 TC6 keeps a door active while a vehicle is on it', async () => {
    const api = newApi();
    await api.assignDockDoor(assign(visit, dockDoor));

    expect(await api.saveDockDoor(doorChange({ status: 'inactive' }))).toMatchObject(
      refusedWith(dockDoorErrors.dockDoorInUse),
    );
    expect((await api.dockDoors({ status: 'active' })).total).toBe(3);
  });

  it('#2023 TC7 frees the door when the vehicle leaves', async () => {
    const api = newApi();
    await api.assignDockDoor(assign(visit, dockDoor));
    await api.recordGateOut({ ...envelope(), gateVisitId: visit });

    const { rows } = await api.dockDoors();
    expect(rows[0]?.vehicleOnDoor).toBeNull();
    expect(await api.assignDockDoor(assign(visit, dockDoor))).toMatchObject(
      refusedWith(gateCommandErrors.gateVisitAlreadyOut),
    );
  });

  it('#2023 refuses a stale version, and a code that another door has in any case', async () => {
    const api = newApi();
    expect(await api.saveDockDoor(doorChange({ expectedVersion: 7 }))).toMatchObject(
      refusedWith({ code: 'WRITE-003' }),
    );
    expect(await api.saveDockDoor(doorChange({ code: 'dock-2' }))).toMatchObject(
      refusedWith(dockDoorErrors.dockDoorCodeTaken),
    );
  });

  it('#2023 refuses an unknown door, an inactive one and the same one again', async () => {
    const api = newApi();
    await api.saveDockDoor(doorChange({ status: 'inactive' }));
    expect(await api.assignDockDoor(assign(visit, newCommandId()))).toMatchObject(
      refusedWith(dockDoorErrors.dockDoorNotFound),
    );
    expect(await api.assignDockDoor(assign(visit, dockDoor))).toMatchObject(
      refusedWith(dockDoorErrors.dockDoorInactive),
    );
    await api.assignDockDoor(assign(visit, dockDoorOther));
    expect(await api.assignDockDoor(assign(visit, dockDoorOther))).toMatchObject(
      refusedWith(dockDoorErrors.dockDoorUnchanged),
    );
  });

  it('#2023 answers the same save once, so there is one new door', async () => {
    const api = newApi();
    const command = doorChange({
      dockDoorId: undefined,
      expectedVersion: null,
      code: 'DOCK-4',
      name: 'Dock 4',
    });
    const first = await api.saveDockDoor(command);

    expect(await api.saveDockDoor(command)).toEqual(first);
    expect((await api.dockDoors()).total).toBe(4);
  });
});
