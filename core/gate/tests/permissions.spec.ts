import { permissionKey, PERMISSION_ACTIONS } from '@loomtiq/auth';
import { permissions } from '../domain/permissions';

describe('gate permissions', () => {
  it('#114 TC3 #1999 TC9 #2018 #2029 names each key gate.<menu>.<action> with an allowed action, once', () => {
    const keys = permissions.map(permissionKey);
    expect(keys).toEqual([
      'gate.visit.view',
      'gate.visit.save',
      'gate.visit.edit',
      'gate.stop.view',
      'gate.stop.save',
      'gate.stop.edit',
      'gate.dock-door.view',
      'gate.dock-door.save',
      'gate.dock-slot.view',
      'gate.dock-slot.save',
      'gate.dock-slot.edit',
      'gate.dock-slot.cancel',
    ]);
    expect(new Set(keys).size).toBe(keys.length);
    for (const definition of permissions) {
      expect(PERMISSION_ACTIONS).toContain(definition.action);
      expect(definition.group).toBe(definition.menu === 'dock-door' ? 'master' : 'transaction');
    }
  });
});
