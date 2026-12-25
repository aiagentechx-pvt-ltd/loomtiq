import 'reflect-metadata';
import { REQUIRED_PERMISSION, permissionKey } from '@loomtiq/auth';
import { RecipeController } from '../api/recipe.controller';
import { permissions } from '../index';

const { saveVersion, publishVersion, retireVersion } = RecipeController.prototype;

describe('production routes check their own action', () => {
  it.each([
    ['#1495 saveVersion', saveVersion, 'production.recipe.save'],
    ['#1496 publishVersion', publishVersion, 'production.recipe.approve'],
    ['#1496 retireVersion', retireVersion, 'production.recipe.approve'],
  ])('%s requires %s, a registered key', (_route, handler, key) => {
    expect(Reflect.getMetadata(REQUIRED_PERMISSION, handler)).toBe(key);
    expect(permissions.map(permissionKey)).toContain(key);
  });
});
