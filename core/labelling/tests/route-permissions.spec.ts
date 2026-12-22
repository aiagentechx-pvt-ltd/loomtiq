import 'reflect-metadata';
import { REQUIRED_PERMISSION, permissionKey } from '@loomtiq/auth';
import { LabellingController } from '../api/labelling.controller';
import { permissions } from '../domain/permissions';

describe('labelling routes check their own action', () => {
  it.each([
    ['printers', LabellingController.prototype.printers, 'labelling.printer.view'],
    ['savePrinter', LabellingController.prototype.savePrinter, 'labelling.printer.save'],
    ['print', LabellingController.prototype.print, 'labelling.print.save'],
  ])('PRT-05 TC5 and PRT-06 %s requires %s, a registered key', (_method, handler, key) => {
    expect(Reflect.getMetadata(REQUIRED_PERMISSION, handler)).toBe(key);
    expect(permissions.map(permissionKey)).toContain(key);
  });
});
