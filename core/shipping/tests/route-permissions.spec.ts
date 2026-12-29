import 'reflect-metadata';
import { REQUIRED_PERMISSION, permissionKey } from '@loomtiq/auth';
import { ShippingController } from '../api/shipping.controller';
import { permissions } from '../domain/permissions';

function requiredKey(method: string): unknown {
  const handler = Reflect.get(ShippingController.prototype, method);
  return Reflect.getMetadata(REQUIRED_PERMISSION, handler);
}

describe('shipping routes check their own action', () => {
  it.each([
    ['create', 'shipping.dispatch.save'],
    ['list', 'shipping.dispatch.view'],
    ['lookup', 'shipping.gate-out.save'],
    ['readyDispatchesOfStock', 'shipping.dispatch.view'],
    ['sheet', 'shipping.dispatch.view'],
    ['gateOut', 'shipping.gate-out.save'],
    ['cancel', 'shipping.dispatch.save'],
  ])('FGD-T09 TC1 %s requires %s, a registered key', (method, key) => {
    expect(requiredKey(method)).toBe(key);
    expect(permissions.map(permissionKey)).toContain(key);
  });
});

describe('shipping routes are declared in an order that keeps the fixed paths apart from a dispatch id', () => {
  it('FGD-T09 TC4 declares lookup before the dispatch id route', () => {
    const declared = Object.getOwnPropertyNames(ShippingController.prototype);
    expect(declared.indexOf('lookup')).toBeGreaterThan(-1);
    expect(declared.indexOf('lookup')).toBeLessThan(declared.indexOf('sheet'));
  });

  it('#2276 TC5 declares the dispatches of a stock key before the dispatch id route', () => {
    const declared = Object.getOwnPropertyNames(ShippingController.prototype);
    expect(declared.indexOf('readyDispatchesOfStock')).toBeGreaterThan(-1);
    expect(declared.indexOf('readyDispatchesOfStock')).toBeLessThan(declared.indexOf('sheet'));
  });
});
