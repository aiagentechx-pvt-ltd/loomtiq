import { describe, expect, it } from 'vitest';
import { canEditRow, formIsReadOnly, screenActions } from './actions';

const grants = [
  { module: 'master-data', menu: 'organisation', actions: ['view'] },
  { module: 'master-data', menu: 'other', actions: ['update', 'deactivate'] },
];

describe('screen actions', () => {
  it('treats view without update as a read-only open', () => {
    const actions = screenActions(grants, 'master-data', 'organisation');
    expect(actions).toEqual({ view: true, create: false, update: false, deactivate: false });
    expect(canEditRow(actions)).toBe(true);
    expect(formIsReadOnly(actions, 'edit')).toBe(true);
    expect(formIsReadOnly(actions, 'create')).toBe(false);
  });

  it('ignores grants for a different menu', () => {
    const actions = screenActions(grants, 'master-data', 'missing');
    expect(canEditRow(actions)).toBe(false);
    expect(formIsReadOnly(actions, 'edit')).toBe(true);
  });

  it('lets update edit and deactivate hide when that action is absent', () => {
    const actions = screenActions(
      [
        {
          module: 'master-data',
          menu: 'organisation',
          actions: ['view', 'create', 'update', 'deactivate'],
        },
      ],
      'master-data',
      'organisation',
    );
    expect(formIsReadOnly(actions, 'edit')).toBe(false);
    expect(actions.deactivate).toBe(true);
    expect(actions.create).toBe(true);
  });
});
