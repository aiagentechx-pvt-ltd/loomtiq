import 'reflect-metadata';
import { readdirSync } from 'node:fs';
import { join } from 'node:path';
import { AllocationController } from '../api/allocation.controller';
import { HandlingUnitController } from '../api/handling-unit.controller';
import { InventoryController } from '../api/inventory.controller';
import { MaterialRequestController } from '../api/material-request.controller';
import { MeasuresController } from '../api/measures.controller';
import { MovementController } from '../api/movement.controller';
import { StockCountController } from '../api/stock-count.controller';
import { WriteErrorFilter } from '../api/write-error.filter';

const controllers = [
  AllocationController,
  HandlingUnitController,
  InventoryController,
  MaterialRequestController,
  MeasuresController,
  MovementController,
  StockCountController,
];

describe('inventory controllers answer their own refusals', () => {
  it('#385 TC1 lists every controller file in api/', () => {
    const files = readdirSync(join(__dirname, '../api')).filter((name) =>
      name.endsWith('.controller.ts'),
    );
    expect(files).toHaveLength(controllers.length);
  });

  it.each(controllers)('#385 TC2 $name binds the inventory WriteErrorFilter', (controller) => {
    const filters: unknown[] = Reflect.getMetadata('__exceptionFilters__', controller) ?? [];
    expect(filters.some((filter) => filter instanceof WriteErrorFilter)).toBe(true);
  });
});
