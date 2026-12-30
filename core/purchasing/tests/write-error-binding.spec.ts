import 'reflect-metadata';
import { readdirSync } from 'node:fs';
import { join } from 'node:path';
import { MeasuresController } from '../api/measures.controller';
import { PurchaseOrderController } from '../api/purchase-order.controller';
import { PurchasingController } from '../api/purchasing.controller';
import { ReceivingDepthController } from '../api/receiving-depth.controller';
import { SupplierClaimController } from '../api/supplier-claim.controller';
import { SupplierPortalController } from '../api/supplier-portal.controller';
import { WriteErrorFilter } from '../api/write-error.filter';

const controllers = [
  MeasuresController,
  PurchaseOrderController,
  PurchasingController,
  ReceivingDepthController,
  SupplierClaimController,
  SupplierPortalController,
];

describe('purchasing controllers answer their own refusals', () => {
  it('#385 TC1 lists every controller file in api/', () => {
    const files = readdirSync(join(__dirname, '../api')).filter((name) =>
      name.endsWith('.controller.ts'),
    );
    expect(files).toHaveLength(controllers.length);
  });

  it.each(controllers)('#385 TC2 $name binds the purchasing WriteErrorFilter', (controller) => {
    const filters: unknown[] = Reflect.getMetadata('__exceptionFilters__', controller) ?? [];
    expect(filters.some((filter) => filter instanceof WriteErrorFilter)).toBe(true);
  });
});
