import { PermissionCatalogue, permissionKey } from '@loomtiq/auth';
import { ownEmploymentSource } from '@loomtiq/contracts';
import { externalEmploymentEventSchema, permissions } from '../domain';

describe('workforce permissions', () => {
  it('registers the agreed keys and no others', () => {
    expect(permissions.map(permissionKey).sort()).toEqual([
      'workforce.access-request.approve',
      'workforce.employee-status.edit',
      'workforce.employee-sync.save',
      'workforce.employee.edit',
      'workforce.employee.export',
      'workforce.employee.save',
      'workforce.employee.view',
      'workforce.employment-event.edit',
      'workforce.separation.approve',
      'workforce.separation.save',
      'workforce.separation.view',
    ]);
  });

  it('uses only the allowed actions', () => {
    const allowed = new Set(['save', 'view', 'edit', 'cancel', 'approve', 'print', 'export']);
    for (const permission of permissions) {
      expect(allowed.has(permission.action)).toBe(true);
    }
  });

  it('registers in a catalogue', () => {
    const catalogue = new PermissionCatalogue();
    catalogue.register(permissions);
    expect(catalogue.has('workforce.employee-status.edit')).toBe(true);
  });

  it('places each screen in its group and keeps system keys out of roles', () => {
    const catalogue = new PermissionCatalogue();
    catalogue.register(permissions);
    const groupOf = (key: string) =>
      catalogue.list().find((permission) => permissionKey(permission) === key)?.group;
    for (const key of [
      'workforce.employee.view',
      'workforce.employee.save',
      'workforce.employee.edit',
      'workforce.employee.export',
      'workforce.employee-status.edit',
    ]) {
      expect(groupOf(key)).toBe('master');
    }
    for (const key of ['workforce.separation.view', 'workforce.separation.save', 'workforce.separation.approve']) {
      expect(groupOf(key)).toBe('transaction');
    }
    const internal = [
      'workforce.employee-sync.save',
      'workforce.access-request.approve',
      'workforce.employment-event.edit',
    ];
    for (const key of internal) {
      expect(catalogue.isInternal(key)).toBe(true);
    }
    const grantable = catalogue.grantable().map(permissionKey);
    expect(grantable).toHaveLength(8);
    expect(grantable.filter((key) => internal.includes(key))).toEqual([]);
  });
});

describe('external employment event', () => {
  const base = { source: 'acme-hrms', eventId: 'e-1', externalRef: 'EMP-9' };

  it('accepts the three kinds', () => {
    expect(
      externalEmploymentEventSchema.safeParse({
        ...base,
        kind: 'status_changed',
        status: 'inactive',
        reason: 'Left',
        effectiveOn: '2026-11-15',
      }).success,
    ).toBe(true);
    expect(
      externalEmploymentEventSchema.safeParse({ ...base, kind: 'profile_updated', fullName: 'A B' })
        .success,
    ).toBe(true);
    expect(
      externalEmploymentEventSchema.safeParse({
        ...base,
        kind: 'joined',
        code: '104382',
        fullName: 'A B',
        designation: 'Manager',
        dateOfJoining: '2026-01-02',
        companyCode: 'C1',
        branchCode: 'B1',
      }).success,
    ).toBe(true);
  });

  it('refuses the built-in source name', () => {
    const result = externalEmploymentEventSchema.safeParse({
      ...base,
      source: ownEmploymentSource,
      kind: 'status_changed',
      status: 'inactive',
      reason: 'x',
      effectiveOn: '2026-11-15',
    });
    expect(result.success).toBe(false);
  });
});
