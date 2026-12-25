import 'reflect-metadata';
import { REQUIRED_PERMISSION, permissionKey } from '@loomtiq/auth';
import { RecipeController } from '../api/recipe.controller';
import { permissions } from '../index';

describe('production routes check their own action', () => {
  it.each([
    ['#1495 saveVersion', RecipeController.prototype.saveVersion, 'production.recipe.save'],
  ])('%s requires %s, a registered key', (_route, handler, key) => {
    expect(Reflect.getMetadata(REQUIRED_PERMISSION, handler)).toBe(key);
    expect(permissions.map(permissionKey)).toContain(key);
  });
});
