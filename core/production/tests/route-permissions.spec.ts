import 'reflect-metadata';
import { REQUIRED_PERMISSION, permissionKey } from '@loomtiq/auth';
import { FloorController } from '../api/floor.controller';
import { OrderController } from '../api/order.controller';
import { RecipeController } from '../api/recipe.controller';
import { permissions } from '../index';

const { list, detail, saveVersion, publishVersion, retireVersion } = RecipeController.prototype;
const {
  dispense,
  acceptDeviation,
  finishLine,
  addExtraLine,
  returnLeftover,
  reportOutput,
  reversePosting,
} = FloorController.prototype;

describe('production routes check their own action', () => {
  it.each([
    ['#1497 TC4 list', list, 'production.recipe.view'],
    ['#1497 TC4 detail', detail, 'production.recipe.view'],
    ['#1495 saveVersion', saveVersion, 'production.recipe.save'],
    ['#1496 publishVersion', publishVersion, 'production.recipe.approve'],
    ['#1496 retireVersion', retireVersion, 'production.recipe.approve'],
    ['#1515 list', OrderController.prototype.list, 'production.order.view'],
    ['#1515 detail', OrderController.prototype.detail, 'production.order.view'],
    ['#1499 save', OrderController.prototype.save, 'production.order.save'],
    ['#1500 release', OrderController.prototype.release, 'production.order.approve'],
    ['#1501 cancel', OrderController.prototype.cancel, 'production.order.cancel'],
    ['#1513 TC3 complete', OrderController.prototype.complete, 'production.order.edit'],
    ['#1513 TC3 close', OrderController.prototype.close, 'production.order.approve'],
    ['#1504 dispense', dispense, 'production.dispensing.save'],
    ['#1507 TC2 acceptDeviation', acceptDeviation, 'production.dispensing.approve'],
    ['#1507 finishLine', finishLine, 'production.dispensing.save'],
    ['#1508 TC6 addExtraLine', addExtraLine, 'production.dispensing.save'],
    ['#1506 TC5 returnLeftover', returnLeftover, 'production.dispensing.save'],
    ['#1509 TC7 reportOutput', reportOutput, 'production.output.save'],
    ['#1514 TC5 reversePosting', reversePosting, 'production.order.edit'],
  ])('%s requires %s, a registered key', (_route, handler, key) => {
    expect(Reflect.getMetadata(REQUIRED_PERMISSION, handler)).toBe(key);
    expect(permissions.map(permissionKey)).toContain(key);
  });
});
