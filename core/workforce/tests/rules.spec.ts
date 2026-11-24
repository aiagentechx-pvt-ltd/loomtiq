import {
  WorkforceRuleError,
  assertAccessRequestOpen,
  assertAccessRequestable,
  assertFnfSettleable,
  assertSeparationApprovable,
  assertSeparationEditable,
  assertStatusChange,
  initialFnfStatus,
} from '../domain';

describe('status change', () => {
  it('refuses the status the employee already has', () => {
    expect(() => assertStatusChange('active', 'active')).toThrow('The employee is already active.');
    expect(() => assertStatusChange('inactive', 'inactive')).toThrow(
      'The employee is already inactive.',
    );
    expect(() => assertStatusChange('active', 'inactive')).not.toThrow();
    expect(() => assertStatusChange('inactive', 'active')).not.toThrow();
  });

  it('names the field for a form error', () => {
    try {
      assertStatusChange('active', 'active');
    } catch (error) {
      expect(error).toBeInstanceOf(WorkforceRuleError);
      expect((error as WorkforceRuleError).field).toBe('status');
    }
  });
});

describe('separation', () => {
  it('edits only a draft', () => {
    expect(() => assertSeparationEditable({ state: 'draft', fnfStatus: 'pending' })).not.toThrow();
    expect(() => assertSeparationEditable({ state: 'approved', fnfStatus: 'pending' })).toThrow(
      'An approved separation cannot be changed.',
    );
  });

  it('approves a draft once', () => {
    expect(() =>
      assertSeparationApprovable({ state: 'draft', fnfStatus: 'pending' }),
    ).not.toThrow();
    expect(() => assertSeparationApprovable({ state: 'approved', fnfStatus: 'pending' })).toThrow(
      'The separation is already approved.',
    );
  });

  it('settles only a pending settlement on an approved separation', () => {
    expect(() => assertFnfSettleable({ state: 'approved', fnfStatus: 'pending' })).not.toThrow();
    expect(() => assertFnfSettleable({ state: 'draft', fnfStatus: 'pending' })).toThrow(
      'Approve the separation before recording settlement.',
    );
    expect(() => assertFnfSettleable({ state: 'approved', fnfStatus: 'settled' })).toThrow(
      'There is no settlement waiting to be recorded.',
    );
    expect(() => assertFnfSettleable({ state: 'approved', fnfStatus: 'not_applicable' })).toThrow(
      'There is no settlement waiting to be recorded.',
    );
  });

  it('starts settlement as pending, or not applicable', () => {
    expect(initialFnfStatus(true)).toBe('pending');
    expect(initialFnfStatus(false)).toBe('not_applicable');
  });
});

describe('access request', () => {
  it('needs an active employee and no open request', () => {
    expect(() => assertAccessRequestable('active', false)).not.toThrow();
    expect(() => assertAccessRequestable('inactive', false)).toThrow(
      'An inactive employee cannot be given access.',
    );
    expect(() => assertAccessRequestable('active', true)).toThrow(
      'Access has already been requested for this employee.',
    );
  });

  it('changes only while open', () => {
    expect(() => assertAccessRequestOpen('open')).not.toThrow();
    expect(() => assertAccessRequestOpen('fulfilled')).toThrow('Only an open request can change.');
    expect(() => assertAccessRequestOpen('cancelled')).toThrow('Only an open request can change.');
  });
});
