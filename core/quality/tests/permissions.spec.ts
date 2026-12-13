import { permissionKey } from '@loomtiq/auth';
import {
  dispositionSave,
  inspectionMoveSave,
  permissions,
  requestSave,
  requestView,
} from '../domain/permissions';

describe('quality permissions', () => {
  it('QA-T02 TC10 registers the view and save keys of the request menu', () => {
    expect(permissions.map(permissionKey)).toEqual([
      'quality.request.view',
      'quality.request.save',
      'quality.disposition.save',
      'quality.inspection-move.save',
    ]);
    for (const definition of [requestView, requestSave, dispositionSave, inspectionMoveSave]) {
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
});
