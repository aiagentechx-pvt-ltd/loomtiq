import 'reflect-metadata';
import { permissionKey, REQUIRED_PERMISSION } from '@loomtiq/auth';
import { ItemController } from '../api/item.controller';
import { permissions } from '../domain/permissions';

const PRIVATE_METHODS = ['constructor', 'readerOf', 'writerOf'];

function permissionOf(method: string): unknown {
  return Reflect.getMetadata(REQUIRED_PERMISSION, Reflect.get(ItemController.prototype, method));
}

describe('item routes check their own action', () => {
  const routes = [
    { method: 'list', key: 'master-data.item.view' },
    { method: 'detail', key: 'master-data.item.view' },
    { method: 'create', key: 'master-data.item.save' },
    { method: 'update', key: 'master-data.item.edit' },
  ];

  it.each(routes)('#1462 TC1 #1463 TC5 $method requires $key', ({ method, key }) => {
    expect(permissionOf(method)).toBe(key);
    expect(permissions.map(permissionKey)).toContain(key);
  });

  it('#1462 TC1 leaves no route out of this list', () => {
    const handlers = Object.getOwnPropertyNames(ItemController.prototype).filter(
      (name) => !PRIVATE_METHODS.includes(name),
    );
    expect(handlers.sort()).toEqual(routes.map((route) => route.method).sort());
  });
});
