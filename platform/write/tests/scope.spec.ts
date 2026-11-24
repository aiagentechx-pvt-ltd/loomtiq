import { stripClientScope } from '../src';
import { writeOutcome } from '../src/outcome';

describe('session scope', () => {
  it('drops client tenant, actor, and audit columns and keeps version', () => {
    expect(
      stripClientScope({
        code: 'nav',
        version: 3,
        tenantId: 'client',
        tenant_id: 'client',
        branchId: 'branch',
        branchIds: ['branch'],
        companyId: 'company',
        userId: 'person',
        createdBy: 'person',
        updatedAt: '2026-10-26T00:00:00.000Z',
      }),
    ).toEqual({ code: 'nav', version: 3 });
  });

  it('leaves a non-object body for validation', () => {
    expect(stripClientScope(null)).toBeNull();
    expect(stripClientScope(['code'])).toEqual(['code']);
  });
});

describe('write outcome', () => {
  it('prefers a module-rule overwrite over created and updated', () => {
    expect(writeOutcome(false, 0)).toBe('created');
    expect(writeOutcome(true, 0)).toBe('updated');
    expect(writeOutcome(false, 1)).toBe('overwritten');
    expect(writeOutcome(true, 2)).toBe('overwritten');
  });
});
