import 'reflect-metadata';
import { REQUIRED_PERMISSION, permissionKey } from '@loomtiq/auth';
import { AdapterController } from '../api/adapter.controller';
import { ConnectionController } from '../api/connection.controller';
import { ReconciliationController } from '../api/reconciliation.controller';
import { WriteErrorFilter } from '../api/write-error.filter';
import { permissions } from '../domain/permissions';

const handlers = ConnectionController.prototype;

describe('connection routes', () => {
  it.each([
    ['adapters', AdapterController.prototype.list, 'integration.connection.view'],
    ['list', handlers.list, 'integration.connection.view'],
    ['test', handlers.test, 'integration.connection.save'],
    ['create', handlers.create, 'integration.connection.save'],
    ['edit', handlers.edit, 'integration.connection.save'],
    ['setState', handlers.setState, 'integration.connection.save'],
    ['switchFlow', handlers.switchFlow, 'integration.connection.save'],
  ])('#494 TC8 %s needs a registered permission', (_name, handler, key) => {
    expect(Reflect.getMetadata(REQUIRED_PERMISSION, handler)).toBe(key);
    expect(permissions.map(permissionKey)).toContain(key);
  });

  it('#494 TC8 answer their own refusals', () => {
    const filters: unknown[] =
      Reflect.getMetadata('__exceptionFilters__', ConnectionController) ?? [];
    expect(filters.some((filter) => filter instanceof WriteErrorFilter)).toBe(true);
  });
});

describe('reconciliation routes', () => {
  const { preview, importFile } = ReconciliationController.prototype;

  it.each([
    ['preview', preview, 'integration.reconciliation.save'],
    ['importFile', importFile, 'integration.reconciliation.save'],
  ])('#499 TC5 %s needs a registered permission', (_name, handler, key) => {
    expect(Reflect.getMetadata(REQUIRED_PERMISSION, handler)).toBe(key);
    expect(permissions.map(permissionKey)).toContain(key);
  });
});
