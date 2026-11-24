import 'reflect-metadata';
import { REQUIRED_PERMISSION } from '@loomtiq/auth';
import { BranchController } from '../api/branch.controller';
import { CompanyController } from '../api/company.controller';
import { CostCentreController } from '../api/cost-centre.controller';
import { OrganisationController } from '../api/organisation.controller';
import { UnitController } from '../api/unit.controller';

function required(controller: { prototype: object }, method: string): string | undefined {
  const handler = (controller.prototype as Record<string, unknown>)[method];
  return Reflect.getMetadata(REQUIRED_PERMISSION, handler as object) as string | undefined;
}

describe('org routes check their own action', () => {
  it.each([
    ['list', 'master-data.branch.view'],
    ['companyOptions', 'master-data.branch.view'],
    ['read', 'master-data.branch.view'],
    ['create', 'master-data.branch.save'],
    ['update', 'master-data.branch.edit'],
    ['status', 'master-data.branch.edit'],
    ['relocate', 'master-data.branch.edit'],
  ])('branch %s requires %s', (method, key) => {
    expect(required(BranchController, method)).toBe(key);
  });

  it.each([
    ['list', 'master-data.company.view'],
    ['whereUsed', 'master-data.company.view'],
    ['read', 'master-data.company.view'],
    ['create', 'master-data.company.save'],
    ['update', 'master-data.company.edit'],
    ['status', 'master-data.company.edit'],
  ])('company %s requires %s', (method, key) => {
    expect(required(CompanyController, method)).toBe(key);
  });

  it.each([
    ['read', 'master-data.organisation.view'],
    ['create', 'master-data.organisation.save'],
    ['update', 'master-data.organisation.edit'],
  ])('organisation %s requires %s', (method, key) => {
    expect(required(OrganisationController, method)).toBe(key);
  });

  it.each([
    ['tree', 'master-data.org-unit.view'],
    ['parentOptions', 'master-data.org-unit.view'],
    ['read', 'master-data.org-unit.view'],
    ['create', 'master-data.org-unit.save'],
    ['move', 'master-data.org-unit.edit'],
    ['inactive', 'master-data.org-unit.edit'],
  ])('org unit %s requires %s', (method, key) => {
    expect(required(UnitController, method)).toBe(key);
  });

  it.each([
    ['list', 'master-data.cost-centre.view'],
    ['read', 'master-data.cost-centre.view'],
    ['create', 'master-data.cost-centre.save'],
    ['update', 'master-data.cost-centre.edit'],
  ])('cost centre %s requires %s', (method, key) => {
    expect(required(CostCentreController, method)).toBe(key);
  });
});
