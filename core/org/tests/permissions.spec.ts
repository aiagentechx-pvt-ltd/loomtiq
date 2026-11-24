import { permissionKey } from '@loomtiq/auth';
import {
  branchEdit,
  branchSave,
  branchView,
  companyEdit,
  companySave,
  companyView,
  costCentreEdit,
  costCentreSave,
  costCentreView,
  orgUnitEdit,
  orgUnitSave,
  orgUnitView,
  organisationEdit,
  organisationSave,
  organisationView,
} from '../domain/permissions';

describe('organisation permissions', () => {
  it('publishes view, save and edit under master data', () => {
    expect(permissionKey(organisationView)).toBe('master-data.organisation.view');
    expect(permissionKey(organisationSave)).toBe('master-data.organisation.save');
    expect(permissionKey(organisationEdit)).toBe('master-data.organisation.edit');
    expect(permissionKey(companyView)).toBe('master-data.company.view');
    expect(permissionKey(companySave)).toBe('master-data.company.save');
    expect(permissionKey(companyEdit)).toBe('master-data.company.edit');
    expect(permissionKey(branchView)).toBe('master-data.branch.view');
    expect(permissionKey(branchSave)).toBe('master-data.branch.save');
    expect(permissionKey(branchEdit)).toBe('master-data.branch.edit');
    expect(permissionKey(orgUnitView)).toBe('master-data.org-unit.view');
    expect(permissionKey(orgUnitSave)).toBe('master-data.org-unit.save');
    expect(permissionKey(orgUnitEdit)).toBe('master-data.org-unit.edit');
    expect(permissionKey(costCentreView)).toBe('master-data.cost-centre.view');
    expect(permissionKey(costCentreSave)).toBe('master-data.cost-centre.save');
    expect(permissionKey(costCentreEdit)).toBe('master-data.cost-centre.edit');
  });

  it('puts every master-data screen in the master group', () => {
    for (const item of [organisationView, companyView, branchView, orgUnitView, costCentreView]) {
      expect(item.group).toBe('master');
    }
  });
});
