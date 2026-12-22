import 'reflect-metadata';
import { readdirSync } from 'node:fs';
import { join } from 'node:path';
import { LabellingController } from '../api/labelling.controller';
import { WriteErrorFilter } from '../api/write-error.filter';

const controllers = [LabellingController];

describe('labelling controllers answer their own refusals', () => {
  it('PRT-05 lists every controller file in api/', () => {
    const files = readdirSync(join(__dirname, '../api')).filter((name) =>
      name.endsWith('.controller.ts'),
    );
    expect(files).toHaveLength(controllers.length);
  });

  it.each(controllers)('PRT-05 $name binds the labelling WriteErrorFilter', (controller) => {
    const filters: unknown[] = Reflect.getMetadata('__exceptionFilters__', controller) ?? [];
    expect(filters.some((filter) => filter instanceof WriteErrorFilter)).toBe(true);
  });
});
