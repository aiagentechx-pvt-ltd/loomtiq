import 'reflect-metadata';
import { readdirSync } from 'node:fs';
import { join } from 'node:path';
import { FloorController } from '../api/floor.controller';
import { OrderController } from '../api/order.controller';
import { ProductionController } from '../api/production.controller';
import { RecipeController } from '../api/recipe.controller';
import { WriteErrorFilter } from '../api/write-error.filter';

/** The status route refuses nothing, so it has no filter. */
const withoutRefusals = [ProductionController];
const controllers = [RecipeController, OrderController, FloorController];

describe('production controllers answer their own refusals', () => {
  it('#1495 lists every controller file in api/', () => {
    const files = readdirSync(join(process.cwd(), 'api')).filter((name) =>
      name.endsWith('.controller.ts'),
    );
    expect(files).toHaveLength(controllers.length + withoutRefusals.length);
  });

  it.each(controllers)('#1495 $name binds the WriteErrorFilter', (controller) => {
    const filters: unknown[] = Reflect.getMetadata('__exceptionFilters__', controller) ?? [];
    expect(filters.some((filter) => filter instanceof WriteErrorFilter)).toBe(true);
  });
});
