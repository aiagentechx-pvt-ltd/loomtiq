import { permissionKey } from '@loomtiq/auth';
import { supplierRoleKeys, supplierPortalRouteKeys } from '../domain/supplier-portal-keys';
import { permissions } from '../domain/permissions';

describe('the supplier portal key lists', () => {
  it('SUP-U04 TC3 route keys hold exactly the two portal keys', () => {
    expect([...supplierPortalRouteKeys].sort()).toEqual([
      'purchasing.supplier-portal.save',
      'purchasing.supplier-portal.view',
    ]);
  });

  it('SUP-U04 TC3 a supplier role holds the portal keys, the receipt keys and the gate pass key, all registered', () => {
    expect([...supplierRoleKeys].sort()).toEqual([
      'purchasing.expected-receipt.edit',
      'purchasing.expected-receipt.save',
      'purchasing.gate-pass.save',
      'purchasing.supplier-portal.save',
      'purchasing.supplier-portal.view',
    ]);
    const registered = permissions.map(permissionKey);
    for (const key of supplierRoleKeys) {
      expect(registered).toContain(key);
    }
  });

  it('#1999 TC10 #2018 TC9 #2029 TC10 gives a supplier no right at the gate', () => {
    expect(supplierRoleKeys.filter((key) => key.startsWith('gate.'))).toEqual([]);
  });
});
