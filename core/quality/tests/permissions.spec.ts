import { permissionKey } from '@loomtiq/auth';
import { dispositionSave, permissions, requestSave, requestView } from '../domain/permissions';

describe('quality permissions', () => {
  it('QA-T02 TC10 registers the view and save keys of the request menu', () => {
    expect(permissions.map(permissionKey)).toEqual([
      'quality.request.view',
      'quality.request.save',
      'quality.disposition.save',
    ]);
    for (const definition of [requestView, requestSave, dispositionSave]) {
      expect(definition.group).toBe('transaction');
      expect(definition.moduleLabel).toBe('Quality');
    }
  });
});
