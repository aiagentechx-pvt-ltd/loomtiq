import 'reflect-metadata';
import { REQUIRED_PERMISSION, permissionKey } from '@loomtiq/auth';
import { OrderController } from '../api/order.controller';
import { RecipeController } from '../api/recipe.controller';
import { permissions } from '../index';

const { list, detail, saveVersion, publishVersion, retireVersion } = RecipeController.prototype;

describe('production routes check their own action', () => {
  it.each([
    ['#1497 TC4 list', list, 'production.recipe.view'],
    ['#1497 TC4 detail', detail, 'production.recipe.view'],
    ['#1495 saveVersion', saveVersion, 'production.recipe.save'],
    ['#1496 publishVersion', publishVersion, 'production.recipe.approve'],
    ['#1496 retireVersion', retireVersion, 'production.recipe.approve'],
    ['#1499 save', OrderController.prototype.save, 'production.order.save'],
    ['#1500 release', OrderController.prototype.release, 'production.order.approve'],
    ['#1501 cancel', OrderController.prototype.cancel, 'production.order.cancel'],
  ])('%s requires %s, a registered key', (_route, handler, key) => {
    expect(Reflect.getMetadata(REQUIRED_PERMISSION, handler)).toBe(key);
    expect(permissions.map(permissionKey)).toContain(key);
  });
});
