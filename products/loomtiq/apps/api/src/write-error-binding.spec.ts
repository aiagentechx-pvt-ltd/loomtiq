import 'reflect-metadata';
import { FilesController } from './files/files.controller';
import { SettingsController } from './settings/settings.controller';
import { WriteErrorFilter } from './write-error.filter';

describe('host controllers answer their own refusals', () => {
  it.each([FilesController, SettingsController])(
    '#385 TC2 $name binds the host WriteErrorFilter',
    (controller) => {
      const filters: unknown[] = Reflect.getMetadata('__exceptionFilters__', controller) ?? [];
      expect(filters.some((filter) => filter instanceof WriteErrorFilter)).toBe(true);
    },
  );
});
