import { PermissionCatalogue, permissionKey } from '@loomtiq/auth';
import { permissions } from '../domain/permissions';

const grantableKeys = [
  'integration.connection.view',
  'integration.connection.save',
  'integration.mapping.view',
  'integration.mapping.save',
  'integration.delivery.view',
  'integration.delivery.save',
  'integration.reconciliation.view',
  'integration.reconciliation.save',
];
const internalKeys = ['integration.delivery-send.save', 'integration.stock-check.save'];

function registeredCatalogue(): PermissionCatalogue {
  const catalogue = new PermissionCatalogue();
  catalogue.register(permissions);
  return catalogue;
}

describe('integration permissions', () => {
  it('#491 TC1 registers the eight keys a person can hold and the two system keys', () => {
    const keys = registeredCatalogue().list().map(permissionKey);
    expect([...keys].sort()).toEqual([...grantableKeys, ...internalKeys].sort());
  });

  it('#491 TC1 never offers a system key to a role', () => {
    const catalogue = registeredCatalogue();
    expect(catalogue.grantable().map(permissionKey).sort()).toEqual([...grantableKeys].sort());
    expect(internalKeys.map((key) => catalogue.isInternal(key))).toEqual([true, true]);
  });
});
