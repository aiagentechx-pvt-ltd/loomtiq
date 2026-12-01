import { permissionKey } from '@loomtiq/auth';

describe('quality permissions', () => {
  it('QA-T02 TC10 registers the view and save keys of the request menu', () => {
    expect(permissions.map(permissionKey)).toEqual([
      'quality.request.view',
      'quality.request.save',
    ]);
      expect(definition.group).toBe('transaction');
      expect(definition.moduleLabel).toBe('Quality');
    }
  });
});
