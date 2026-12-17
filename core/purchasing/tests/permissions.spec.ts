import { permissionKey, PERMISSION_ACTIONS } from '@loomtiq/auth';
import { permissions } from '../domain/permissions';

describe('purchasing permissions', () => {
  it('PUR-T03 TC8 names each key purchasing.<menu>.<action> with an allowed action, once', () => {
    const keys = permissions.map(permissionKey);
    expect(keys).toEqual([
      'purchasing.purchase-order.save',
      'purchasing.purchase-order.approve',
      'purchasing.expected-receipt.save',
      'purchasing.expected-receipt.edit',
      'purchasing.expected-receipt.cancel',
      'purchasing.goods-receipt.save',
      'purchasing.goods-receipt.approve',
      'purchasing.goods-receipt.cancel',
      'purchasing.purchase-order.view',
      'purchasing.expected-receipt.view',
      'purchasing.goods-receipt.view',
      'purchasing.supplier-terms.save',
      'purchasing.gate-pass.save',
      'purchasing.supplier-portal.view',
      'purchasing.supplier-portal.save',
    ]);
    expect(new Set(keys).size).toBe(keys.length);
    for (const definition of permissions) {
      expect(PERMISSION_ACTIONS).toContain(definition.action);
      expect(definition.group).toBe('transaction');
    }
  });
});
