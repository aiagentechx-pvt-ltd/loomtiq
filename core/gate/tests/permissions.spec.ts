import { permissionKey, PERMISSION_ACTIONS } from '@loomtiq/auth';
import { permissions } from '../domain/permissions';

describe('gate permissions', () => {
  it('#114 TC3 names each key gate.visit.<action> with an allowed action, once', () => {
    const keys = permissions.map(permissionKey);
    expect(keys).toEqual(['gate.visit.view', 'gate.visit.save', 'gate.visit.edit']);
    expect(new Set(keys).size).toBe(keys.length);
    for (const definition of permissions) {
      expect(PERMISSION_ACTIONS).toContain(definition.action);
      expect(definition.group).toBe('transaction');
    }
  });
});
