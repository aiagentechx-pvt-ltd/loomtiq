import {
  DEFAULT_PLAN,
  EntitlementError,
  entitlementInputSchema,
  inactiveReason,
  limitFor,
  limitReached,
  planHasFeature,
  planNotActive,
  isBusinessDate,
  type Plan,
} from '../src';

const plan: Plan = {
  planCode: 'starter',
  allFeatures: false,
  features: ['core'],
  limits: { 'named-user': 10 },
  validFrom: '2026-01-01',
  validTo: '2026-12-31',
  state: 'active',
};

describe('plan rules', () => {
  it('gives the default plan every feature and no limit', () => {
    expect(DEFAULT_PLAN.planCode).toBe('default');
    expect(planHasFeature(DEFAULT_PLAN, 'food-ops')).toBe(true);
    expect(limitFor(DEFAULT_PLAN, 'named-user')).toBeNull();
    expect(inactiveReason(DEFAULT_PLAN, '2099-01-01')).toBeNull();
  });

  it('#1485 TC4 gives the default plan the production feature', () => {
    expect(planHasFeature(DEFAULT_PLAN, 'production')).toBe(true);
  });

  it('checks features by key', () => {
    expect(planHasFeature(plan, 'core')).toBe(true);
    expect(planHasFeature(plan, 'portals')).toBe(false);
  });

  it('treats a missing kind as unlimited and a zero as none allowed', () => {
    expect(limitFor(plan, 'named-user')).toBe(10);
    expect(limitFor(plan, 'site')).toBeNull();
    expect(limitFor({ ...plan, limits: { site: 0 } }, 'site')).toBe(0);
  });

  it.each([
    [{ state: 'suspended' as const }, '2026-06-01', 'suspended'],
    [{ state: 'expired' as const }, '2026-06-01', 'expired'],
    [{}, '2027-01-01', 'expired'],
    [{}, '2026-12-31', null],
    [{ validTo: null }, '2099-01-01', null],
  ])('applies E1 for %j on %s', (change, today, expected) => {
    expect(inactiveReason({ ...plan, ...change }, today)).toBe(expected);
  });

  it('takes today only as a real YYYY-MM-DD date', () => {
    expect(isBusinessDate('2024-02-29')).toBe(true);
    expect(isBusinessDate('2026-02-30')).toBe(false);
    expect(isBusinessDate('2026-11-21T23:59:59Z')).toBe(false);
  });
});

describe('refusals', () => {
  it('names the limit and the count in use', () => {
    const error = limitReached('named-user', 50, 50);
    expect(error).toBeInstanceOf(EntitlementError);
    expect(error.code).toBe('ENT-001');
    expect(error.status).toBe(409);
    expect(error.message).toBe('Your plan allows 50 named-user, and 50 are in use.');
    expect(error.toBody()).toEqual({
      code: 'ENT-001',
      message: error.message,
      kind: 'named-user',
      limit: 50,
      inUse: 50,
    });
  });

  it('says why a plan takes no new units', () => {
    const error = planNotActive('site', 'suspended');
    expect(error.code).toBe('ENT-002');
    expect(error.message).toBe(
      'Your plan is suspended, so no new site can be added until it is renewed.',
    );
    expect(error.toBody()).toEqual({ code: 'ENT-002', message: error.message, kind: 'site' });
  });
});

describe('plan input', () => {
  const valid = {
    product: 'loomtiq',
    planCode: 'starter',
    features: ['core', 'food-ops'],
    limits: { 'named-user': 50, site: 12 },
    validFrom: '2026-01-01',
    validTo: null,
    state: 'active',
  };

  it('accepts a plan', () => {
    expect(entitlementInputSchema.safeParse(valid).success).toBe(true);
  });

  it.each([
    ['a negative limit', { limits: { site: -1 } }],
    ['a fractional limit', { limits: { site: 1.5 } }],
    ['a bad key', { features: ['Core'] }],
    ['an unknown state', { state: 'paused' }],
    ['an impossible date', { validFrom: '2026-02-30' }],
    ['an end before the start', { validTo: '2025-12-31' }],
    ['an unknown field', { extra: true }],
  ])('rejects %s', (_name, change) => {
    expect(entitlementInputSchema.safeParse({ ...valid, ...change }).success).toBe(false);
  });
});
