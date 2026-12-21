import 'reflect-metadata';
import { readdirSync } from 'node:fs';
import { join } from 'node:path';
import { BranchController } from '../api/branch.controller';
import { CompanyController } from '../api/company.controller';
import { CostCentreController } from '../api/cost-centre.controller';
import { OrganisationController } from '../api/organisation.controller';
import { UnitController } from '../api/unit.controller';
import { WriteErrorFilter } from '../api/write-error.filter';

const controllers = [
  BranchController,
  CompanyController,
  CostCentreController,
  OrganisationController,
  UnitController,
];

describe('org controllers answer their own refusals', () => {
  it('#385 TC1 lists every controller file in api/', () => {
    const files = readdirSync(join(__dirname, '../api')).filter((name) =>
      name.endsWith('.controller.ts'),
    );
    expect(files).toHaveLength(controllers.length);
  });

  it.each(controllers)('#385 TC2 $name binds the org WriteErrorFilter', (controller) => {
    const filters: unknown[] = Reflect.getMetadata('__exceptionFilters__', controller) ?? [];
    expect(filters.some((filter) => filter instanceof WriteErrorFilter)).toBe(true);
  });
});
