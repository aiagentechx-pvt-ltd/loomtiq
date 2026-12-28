import { dockDoorLimits, dockDoorSchema, dockDoorsQuerySchema } from '../src/gate-dock-door';
import {
  assignDockDoorSchema,
  dockDoorErrors,
  saveDockDoorSchema,
} from '../src/gate-dock-door-commands';

const idAt = (index: number) => `0199b2a0-7c31-7abc-8def-${String(index).padStart(12, '0')}`;
const envelope = { commandId: idAt(1), businessDate: '2026-12-26' };
const newDoor = {
  ...envelope,
  expectedVersion: null,
  code: 'DOCK-1',
  name: 'Dock 1',
  status: 'active',
};

function failedPaths(fields: object) {
  const result = saveDockDoorSchema.safeParse({ ...newDoor, ...fields });
  return result.error?.issues.map((issue) => issue.path.join('.')) ?? [];
}

describe('dock door contract', () => {
  it('#2016 TC1 takes a new door, and refuses a long code or an empty name', () => {
    expect(saveDockDoorSchema.parse(newDoor).expectedVersion).toBeNull();
    expect(failedPaths({ code: 'D'.repeat(dockDoorLimits.codeLength + 1) })).toEqual(['code']);
    expect(failedPaths({ name: ' ' })).toEqual(['name']);
  });

  it('#2016 TC2 takes a change only with the version read', () => {
    expect(failedPaths({ dockDoorId: idAt(2), expectedVersion: 3 })).toEqual([]);
    expect(failedPaths({ dockDoorId: idAt(2), expectedVersion: undefined })).toEqual([
      'expectedVersion',
    ]);
    expect(failedPaths({ dockDoorId: idAt(2), expectedVersion: null })).toEqual([
      'expectedVersion',
    ]);
    expect(failedPaths({ expectedVersion: 3 })).toEqual(['expectedVersion']);
  });

  it('#2016 TC5 refuses an unknown door status', () => {
    const door = {
      id: idAt(2),
      code: 'DOCK-1',
      name: 'Dock 1',
      status: 'active',
      version: 1,
      vehicleOnDoor: null,
    };
    expect(dockDoorSchema.safeParse(door).success).toBe(true);
    expect(dockDoorSchema.safeParse({ ...door, status: 'closed' }).success).toBe(false);
    expect(failedPaths({ status: 'closed' })).toEqual(['status']);
    expect(dockDoorsQuerySchema.safeParse({ status: 'closed' }).success).toBe(false);
  });

  it('#2016 TC6 refuses to give a door without the visit', () => {
    const assign = { ...envelope, gateVisitId: idAt(3), dockDoorId: idAt(2) };
    expect(assignDockDoorSchema.safeParse(assign).success).toBe(true);
    expect(assignDockDoorSchema.safeParse({ ...assign, gateVisitId: undefined }).success).toBe(
      false,
    );
  });

  it('#2016 exports the six error codes', () => {
    expect(Object.values(dockDoorErrors).map((error) => error.code)).toEqual([
      'dock_door_not_found',
      'dock_door_code_taken',
      'dock_door_inactive',
      'dock_door_in_use',
      'dock_door_occupied',
      'dock_door_unchanged',
    ]);
  });
});
