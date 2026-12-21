import { permissionKey, PERMISSION_ACTIONS } from '@loomtiq/auth';
import { permissions } from '../domain/permissions';

describe('shipping permissions', () => {
  it('FGD-T05 TC1 names the three keys shipping.<menu>.<action> with an allowed action, once', () => {
    const keys = permissions.map(permissionKey);
    expect(keys).toEqual([
      'shipping.dispatch.view',
      'shipping.dispatch.save',
      'shipping.gate-out.save',
    ]);
    expect(new Set(keys).size).toBe(keys.length);
    for (const definition of permissions) {
      expect(PERMISSION_ACTIONS).toContain(definition.action);
      expect(definition.group).toBe('transaction');
    }
  });
});
