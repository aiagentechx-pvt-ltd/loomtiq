import { permissionKey } from '@loomtiq/auth';
import {
  dispositionSave,
  inspectionApprove,
  inspectionMoveSave,
  inspectionSave,
  inspectionView,
  permissions,
  requestSave,
  requestView,
  samplingPlanEdit,
  samplingPlanView,
  standardLimitEdit,
  supplierPeriodSave,
  standardLimitView,
} from '../domain/permissions';

describe('quality permissions', () => {
  it('QA-T02 TC10 registers the view and save keys of the request menu', () => {
    expect(permissions.map(permissionKey)).toEqual([
      'quality.request.view',
      'quality.request.save',
      'quality.request.edit',
      'quality.disposition.save',
      'quality.inspection-move.save',
      'quality.inspection.view',
      'quality.inspection.save',
      'quality.inspection.approve',
      'quality.standard-limit.view',
      'quality.standard-limit.edit',
      'quality.sampling-plan.view',
      'quality.sampling-plan.edit',
      'quality.supplier-period.save',
    ]);
    for (const definition of [
      requestView,
      requestSave,
      dispositionSave,
      inspectionMoveSave,
      inspectionView,
      inspectionSave,
    ]) {
      expect(definition.group).toBe('transaction');
      expect(definition.moduleLabel).toBe('Quality');
    }
  });

  it('INS-T05 TC8 labels the move key for the role editor', () => {
    expect(inspectionMoveSave).toMatchObject({
      label: 'Move material to an inspection place',
      menuLabel: 'Inspection moves',
    });
  });

  it('#2063 TC6 labels the approval of a further inspection for the role editor', () => {
    expect(inspectionApprove).toMatchObject({
      group: 'transaction',
      label: 'Approve further inspection of a failed lot',
    });
  });

  it('#1222 TC11 the limits of a standard have keys of their own among the setup screens', () => {
    for (const definition of [standardLimitView, standardLimitEdit]) {
      expect(definition).toMatchObject({ group: 'setup', menuLabel: 'Standard limits' });
    }
  });

  it('#2045 TC7 the numbers of a sampling plan have keys of their own among the setup screens', () => {
    for (const definition of [samplingPlanView, samplingPlanEdit]) {
      expect(definition).toMatchObject({ group: 'setup', menuLabel: 'Sampling plans' });
    }
  });

  it('#1797 only a system caller can hold the key that writes the supplier figures', () => {
    expect(supplierPeriodSave.internal).toBe(true);
  });
});
