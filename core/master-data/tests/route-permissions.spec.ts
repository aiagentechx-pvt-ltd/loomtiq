import 'reflect-metadata';
import { permissionKey, REQUIRED_PERMISSION } from '@loomtiq/auth';
import { ItemController } from '../api/item.controller';
import { ItemDefinitionsController } from '../api/item-definitions.controller';
import { ItemImportController } from '../api/item-import.controller';
import { WriteErrorFilter } from '../api/write-error.filter';
import { permissions } from '../domain/permissions';

const PRIVATE_METHODS = ['constructor', 'readerOf'];

function permissionOf(method: string): unknown {
  return Reflect.getMetadata(REQUIRED_PERMISSION, Reflect.get(ItemController.prototype, method));
}

describe('item routes check their own action', () => {
  const routes = [
    { method: 'list', key: 'master-data.item.view' },
    { method: 'detail', key: 'master-data.item.view' },
    { method: 'create', key: 'master-data.item.save' },
    { method: 'update', key: 'master-data.item.edit' },
    { method: 'variants', key: 'master-data.item.view' },
    { method: 'createVariant', key: 'master-data.item.save' },
    { method: 'updateVariant', key: 'master-data.item.edit' },
  ];

  it.each(routes)('#1462 TC1 #1463 TC5 #1464 TC1 $method requires $key', ({ method, key }) => {
    expect(permissionOf(method)).toBe(key);
    expect(permissions.map(permissionKey)).toContain(key);
  });

  it('#1462 TC1 leaves no route out of this list', () => {
    const handlers = Object.getOwnPropertyNames(ItemController.prototype).filter(
      (name) => !PRIVATE_METHODS.includes(name),
    );
    expect(handlers.sort()).toEqual(routes.map((route) => route.method).sort());
  });

  it('#1464 TC1 reads the definitions behind the item view permission', () => {
    const { definitions } = ItemDefinitionsController.prototype;

    expect(Reflect.getMetadata(REQUIRED_PERMISSION, definitions)).toBe('master-data.item.view');
  });

  it.each([ItemController, ItemDefinitionsController])(
    '#1464 TC1 answers a refusal of %o as a refusal, not as a server error',
    (controller) => {
      const filters: object[] = Reflect.getMetadata('__exceptionFilters__', controller) ?? [];

      expect(filters.some((filter) => filter instanceof WriteErrorFilter)).toBe(true);
    },
  );

  it('#1464 TC1 keeps the definitions controller to its one route', () => {
    expect(Object.getOwnPropertyNames(ItemDefinitionsController.prototype)).toEqual([
      'constructor',
      'definitions',
    ]);
  });

  it('#1468 TC6 lets a viewer take the import template, and only a saver import', () => {
    const { template, preview, commit } = ItemImportController.prototype;
    const keys = [template, preview, commit].map((handler): unknown =>
      Reflect.getMetadata(REQUIRED_PERMISSION, handler),
    );

    expect(keys).toEqual([
      'master-data.item.view',
      'master-data.item.save',
      'master-data.item.save',
    ]);
    expect(Object.getOwnPropertyNames(ItemImportController.prototype)).toEqual([
      'constructor',
      'template',
      'preview',
      'commit',
    ]);
  });
});
