import 'reflect-metadata';
import { readdirSync } from 'node:fs';
import { join } from 'node:path';
import { MeasuresController } from '../api/measures.controller';
import { QualityController } from '../api/quality.controller';
import { WriteErrorFilter } from '../api/write-error.filter';

const controllers = [MeasuresController, QualityController];

describe('quality controllers answer their own refusals', () => {
  it('#385 TC1 lists every controller file in api/', () => {
    const files = readdirSync(join(__dirname, '../api')).filter((name) =>
      name.endsWith('.controller.ts'),
    );
    expect(files).toHaveLength(controllers.length);
  });

  it.each(controllers)('#385 TC2 $name binds the quality WriteErrorFilter', (controller) => {
    const filters: unknown[] = Reflect.getMetadata('__exceptionFilters__', controller) ?? [];
    expect(filters.some((filter) => filter instanceof WriteErrorFilter)).toBe(true);
  });
});
