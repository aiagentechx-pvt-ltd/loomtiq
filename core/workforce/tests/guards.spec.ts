import { AuthError } from '@loomtiq/auth';
import type { EmployeeData, EmployeeListData } from '@loomtiq/contracts';
import { assertSeparationFilter, redactConflict, redactEmployee, redactList } from '../api/guards';

const separation = {
  id: '0199b2a0-7c31-7abc-8def-0000000000b1',
  lastWorkingDay: '2026-11-15',
  reason: 'resigned' as const,
  remarks: 'private note',
  state: 'draft' as const,
  approvedBy: null,
  approvedAt: null,
  fnfStatus: 'pending' as const,
  fnfSettledOn: null,
  fnfReference: null,
  version: 1,
};

const employee = {
  id: '0199b2a0-7c31-7abc-8def-0000000000a1',
  code: '1',
  separation,
} as EmployeeData;

const viewer = new Set(['workforce.employee.view', 'workforce.separation.view']);
const plain = new Set(['workforce.employee.view']);

describe('separation visibility', () => {
  it('clears the separation for a caller without workforce.separation.view, in a record and in a list', () => {
    expect(redactEmployee(employee, plain).separation).toBeNull();
    expect(redactEmployee(employee, viewer).separation).toEqual(separation);
    const list = {
      rows: [employee],
      total: 1,
      activeCount: 1,
      inactiveCount: 0,
    } as EmployeeListData;
    expect(redactList(list, plain).rows[0]?.separation).toBeNull();
    expect(redactList(list, viewer).rows[0]?.separation).toEqual(separation);
  });

  it('refuses the settlement filter without workforce.separation.view instead of dropping it', () => {
    expect(() => assertSeparationFilter({ fnfStatus: 'pending' }, plain)).toThrow(AuthError);
    expect(() => assertSeparationFilter({ fnfStatus: 'settled' }, plain)).toThrow(
      'Missing permission workforce.separation.view.',
    );
    expect(() => assertSeparationFilter({ fnfStatus: 'pending' }, viewer)).not.toThrow();
    expect(() => assertSeparationFilter({ search: 'a' }, plain)).not.toThrow();
    expect(() => assertSeparationFilter({}, plain)).not.toThrow();
  });

  it('clears the separation in a conflict body, and leaves other bodies alone', () => {
    const body = {
      code: 'WRITE-003',
      message: 'Your save was not applied.',
      conflict: {
        version: 2,
        changedBy: { type: 'user' as const, displayName: 'A' },
        changedAt: '2026-11-15T00:00:00.000Z',
        server: employee,
      },
    };
    const hidden = redactConflict(body, plain);
    expect(JSON.stringify(hidden)).not.toContain('private note');
    expect(redactConflict(body, viewer)).toBe(body);
    const bare = { code: 'WRITE-001', message: 'x' };
    expect(redactConflict(bare, plain)).toBe(bare);
    const other = { ...body, conflict: { ...body.conflict, server: { version: 3 } } };
    expect(redactConflict(other, plain)).toBe(other);
  });
});
