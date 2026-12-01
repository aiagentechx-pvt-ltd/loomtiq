import 'reflect-metadata';
import { permissionKey, REQUIRED_PERMISSION } from '@loomtiq/auth';
import { InventoryController } from '../api/inventory.controller';
import { permissions } from '../domain/permissions';

  return Reflect.getMetadata(REQUIRED_PERMISSION, handler as object);
}

const byKey = new Map(permissions.map((definition) => [permissionKey(definition), definition]));

describe('inventory routes check their own action', () => {
  it.each([
    ['createLocation', 'inventory.location.save'],
    ['setTrackingPolicy', 'inventory.tracking-policy.save'],
    ['stockStateLabels', 'inventory.stock.view'],
    ['stockSummary', 'inventory.stock.view'],
    ['stock', 'inventory.stock.view'],
    ['stockLine', 'inventory.stock.view'],
    ['ledger', 'inventory.ledger.view'],
    ['locations', 'inventory.stock.view'],
    expect(permissions.map(permissionKey)).toContain(key);
    const definition = byKey.get(key);
    if (definition === undefined) {
      throw new Error(`missing permission ${key}`);
    }
    if (method === 'ledger' || method.startsWith('stock') || method === 'locations') {
      expect(definition.group).toBe('report');
    } else {
      expect(definition.group).toBe('transaction');
    }
  });
});
