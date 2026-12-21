import 'reflect-metadata';
import { readdirSync } from 'node:fs';
import { join } from 'node:path';
import { AccessController } from '../api/access.controller';
import { AdminController } from '../api/admin.controller';
import { BadgeController } from '../api/badge.controller';
import { DeviceController } from '../api/device.controller';
import { FloorStateController } from '../api/floor-state.controller';
import { NoticeController } from '../api/notice.controller';
import { PinController } from '../api/pin.controller';
import { PlanController } from '../api/plan.controller';
import { PolicyController } from '../api/policy.controller';
import { PushDeviceController } from '../api/push-device.controller';
import { SecurityEventsController } from '../api/security-events.controller';
import { SupplierUsersController } from '../api/supplier-users.controller';
import { WriteErrorFilter } from '../api/write-error.filter';

const controllers = [
  AccessController,
  AdminController,
  BadgeController,
  DeviceController,
  FloorStateController,
  NoticeController,
  PinController,
  PlanController,
  PolicyController,
  PushDeviceController,
  SecurityEventsController,
  SupplierUsersController,
];

describe('access controllers answer their own refusals', () => {
  it('#385 TC1 lists every controller file in api/', () => {
    const files = readdirSync(join(__dirname, '../api')).filter((name) =>
      name.endsWith('.controller.ts'),
    );
    expect(files).toHaveLength(controllers.length);
  });

  it.each(controllers)('#385 TC2 $name binds the access WriteErrorFilter', (controller) => {
    const filters: unknown[] = Reflect.getMetadata('__exceptionFilters__', controller) ?? [];
    expect(filters.some((filter) => filter instanceof WriteErrorFilter)).toBe(true);
  });
});
