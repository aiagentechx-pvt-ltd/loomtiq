import { PermissionCatalogue, permissionKey } from '@loomtiq/auth';
import { permissions } from '../index';

const setupKeys = ['production.recipe.approve', 'production.recipe.save', 'production.recipe.view'];
const transactionKeys = [
  'production.dispensing.approve',
  'production.dispensing.save',
  'production.order.approve',
  'production.order.cancel',
  'production.order.edit',
  'production.order.save',
  'production.order.view',
  'production.output.save',
];

function registeredPermissions() {
  const catalogue = new PermissionCatalogue();
  catalogue.register(permissions);
  return catalogue.list();
}

describe('production permissions', () => {
  it('#1484 TC1 registers one permission of this module for each key', () => {
    const registered = registeredPermissions();
    expect(registered.map(permissionKey).sort()).toEqual([...setupKeys, ...transactionKeys].sort());
    expect(new Set(registered.map((permission) => permission.module))).toEqual(
      new Set(['production']),
    );
  });

  it('#1484 TC2 puts recipes in setup and the rest in transaction, each with a label', () => {
    const registered = registeredPermissions();
    const keysIn = (group: string) =>
      registered
        .filter((permission) => permission.group === group)
        .map(permissionKey)
        .sort();
    expect(keysIn('setup')).toEqual(setupKeys);
    expect(keysIn('transaction')).toEqual(transactionKeys);
    expect(registered.filter((permission) => permission.label.trim() === '')).toEqual([]);
  });
});
