import 'reflect-metadata';
import { REQUIRED_PERMISSION, permissionKey } from '@loomtiq/auth';
import { GateController } from '../api/gate.controller';
import { permissions } from '../domain/permissions';

function requiredKey(method: string): unknown {
  const handler = (GateController.prototype as unknown as Record<string, unknown>)[method];
  return Reflect.getMetadata(REQUIRED_PERMISSION, handler as object);
}

describe('gate routes check their own action', () => {
  it.each([
    ['recordGateIn', 'gate.visit.save'],
    ['recordGateOut', 'gate.visit.edit'],
    ['assignDockDoor', 'gate.visit.edit'],
    ['onSite', 'gate.visit.view'],
    ['visit', 'gate.visit.view'],
    ['passRegister', 'gate.visit.view'],
    ['holdVehicle', 'gate.stop.save'],
    ['turnVehicleAway', 'gate.stop.edit'],
    ['turnHeldVehicleAway', 'gate.stop.edit'],
    ['stops', 'gate.stop.view'],
    ['stop', 'gate.stop.view'],
    ['stopReasons', 'gate.stop.view'],
    ['saveDockDoor', 'gate.dock-door.save'],
    ['dockDoors', 'gate.dock-door.view'],
    ['bookDockSlot', 'gate.dock-slot.save'],
    ['changeDockSlot', 'gate.dock-slot.edit'],
    ['cancelDockSlot', 'gate.dock-slot.cancel'],
    ['dockSlot', 'gate.dock-slot.view'],
    ['dockSchedule', 'gate.dock-slot.view'],
  ])(
    'PICK-08 TC5 #1999 TC9 #2000 TC6 #2004 TC9 #2018 TC7 #2019 TC5 #2020 TC8 #2029 TC9 #2030 TC10 #2032 TC11 #1810 TC5 %s requires %s, a registered key',
    (method, key) => {
      expect(requiredKey(method)).toBe(key);
      expect(permissions.map(permissionKey)).toContain(key);
    },
  );
});
