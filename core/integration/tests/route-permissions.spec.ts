import 'reflect-metadata';
import { REQUIRED_PERMISSION, permissionKey } from '@loomtiq/auth';
import { AdapterController } from '../api/adapter.controller';
import { ConnectionController } from '../api/connection.controller';
import { DeliveryController } from '../api/delivery.controller';
import { HealthController } from '../api/health.controller';
import { MappingController } from '../api/mapping.controller';
import { ReconciliationController } from '../api/reconciliation.controller';
import { WriteErrorFilter } from '../api/write-error.filter';
import { permissions } from '../domain/permissions';

const handlers = ConnectionController.prototype;

describe('integration routes', () => {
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

  it.each([
    ['read', MappingController.prototype.read, 'integration.mapping.view'],
    ['save', MappingController.prototype.save, 'integration.mapping.save'],
  ])('#495 TC5 %s of unit mappings needs a registered permission', (_name, handler, key) => {
    expect(Reflect.getMetadata(REQUIRED_PERMISSION, handler)).toBe(key);
    expect(permissions.map(permissionKey)).toContain(key);
  });

  it.each([
    ['list', DeliveryController.prototype.list, 'integration.delivery.view'],
    ['read', DeliveryController.prototype.read, 'integration.delivery.view'],
    ['health', HealthController.prototype.health, 'integration.delivery.view'],
    ['runs', HealthController.prototype.runs, 'integration.delivery.view'],
    ['retry', DeliveryController.prototype.retry, 'integration.delivery.save'],
    ['ignore', DeliveryController.prototype.ignore, 'integration.delivery.save'],
    ['markPosted', DeliveryController.prototype.markPosted, 'integration.delivery.save'],
  ])('#498 TC7 %s of deliveries needs a registered permission', (_name, handler, key) => {
    expect(Reflect.getMetadata(REQUIRED_PERMISSION, handler)).toBe(key);
    expect(permissions.map(permissionKey)).toContain(key);
  });

  it('#1279 TC5 the backlog needs the permission to see deliveries', () => {
    expect(Reflect.getMetadata(REQUIRED_PERMISSION, HealthController.prototype.backlog)).toBe(
      'integration.delivery.view',
    );
  });

  it.each([
    ConnectionController,
    MappingController,
    DeliveryController,
    HealthController,
    ReconciliationController,
  ])('#494 TC8 $name answers its own refusals', (controller) => {
    const filters: unknown[] = Reflect.getMetadata('__exceptionFilters__', controller) ?? [];
    expect(filters.some((filter) => filter instanceof WriteErrorFilter)).toBe(true);
  });
});

describe('reconciliation routes', () => {
  const { preview, importFile, runCheck, latestCheck } = ReconciliationController.prototype;

  it.each([
    ['preview', preview, 'integration.reconciliation.save'],
    ['importFile', importFile, 'integration.reconciliation.save'],
    ['runCheck', runCheck, 'integration.reconciliation.save'],
    ['latestCheck', latestCheck, 'integration.reconciliation.view'],
  ])('#499 TC5 %s needs a registered permission', (_name, handler, key) => {
    expect(Reflect.getMetadata(REQUIRED_PERMISSION, handler)).toBe(key);
    expect(permissions.map(permissionKey)).toContain(key);
  });
});
