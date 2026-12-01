import { permissionKey } from '@loomtiq/auth';
import {
  itemEdit,
  itemSave,
  itemView,
  organisationView,
  partySave,
  permissions,
} from '../domain/permissions';

const allowedActions = new Set(['save', 'view', 'edit', 'cancel', 'approve', 'print', 'export']);

describe('master-data permissions', () => {
  it('MD-T01b TC9 registers the three item keys and keeps the old keys', () => {
    const keys = permissions.map(permissionKey);
    expect(keys).toEqual(
      expect.arrayContaining([
        'master-data.item.view',
        'master-data.item.save',
        'master-data.item.edit',
        permissionKey(organisationView),
      ]),
    );
    expect(permissionKey(itemView)).toBe('master-data.item.view');
    expect(permissionKey(itemSave)).toBe('master-data.item.save');
    expect(permissionKey(itemEdit)).toBe('master-data.item.edit');
    for (const definition of [itemView, itemSave, itemEdit]) {
      expect(definition.group).toBe('master');
      expect(definition.moduleLabel).toBe('Master data');
      expect(allowedActions.has(definition.action)).toBe(true);
    }
  });

  it('MD-T03 TC3 registers the party save key in the master group', () => {
    expect(permissions.map(permissionKey)).toContain('master-data.party.save');
    expect(permissionKey(partySave)).toBe('master-data.party.save');
    expect(partySave.group).toBe('master');
    expect(allowedActions.has(partySave.action)).toBe(true);
  });
});
