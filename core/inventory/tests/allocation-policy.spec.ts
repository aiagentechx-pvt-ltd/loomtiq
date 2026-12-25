import { allocationPolicyPackSchema } from '../domain';

const policy = {
  id: 'policy_a',
  version: 1,
  messageKey: 'inventory.allocation.policy.policyA',
  consistency: 'none',
  order: ['first_in'],
};

const validPack = { defaultPolicyId: 'policy_a', policies: [policy] };

function pathsOf(input: unknown): string[] {
  const result = allocationPolicyPackSchema.safeParse(input);
  return result.success ? [] : result.error.issues.map((issue) => issue.path.join('.'));
}

describe('allocation policy pack', () => {
  it('MRI-T01 TC6 accepts a policy list with its default', () => {
    expect(allocationPolicyPackSchema.safeParse(validPack).success).toBe(true);
  });

  it('#1548 TC1 accepts first expired as an order, alone or before first in', () => {
    const policies = [
      { ...policy, order: ['first_expired', 'first_in'] },
      { ...policy, id: 'policy_b', order: ['first_expired'] },
    ];
    expect(pathsOf({ ...validPack, policies })).toEqual([]);
  });

  it('MRI-T01 TC6 refuses an unknown order key with its path', () => {
    const pack = { ...validPack, policies: [{ ...policy, order: ['first_in', 'order_x'] }] };
    expect(pathsOf(pack)).toEqual(['policies.0.order.1']);
  });

  it('MRI-T01 TC6 refuses an empty order list', () => {
    const pack = { ...validPack, policies: [{ ...policy, order: [] }] };
    expect(pathsOf(pack)).toEqual(['policies.0.order']);
  });

  it('MRI-T01 TC6 refuses a policy id listed twice with its path', () => {
    const pack = { ...validPack, policies: [policy, { ...policy, version: 2 }] };
    expect(pathsOf(pack)).toEqual(['policies.1.id']);
  });

  it('MRI-T01 TC6 refuses a default that is not listed', () => {
    expect(pathsOf({ ...validPack, defaultPolicyId: 'policy_b' })).toEqual(['defaultPolicyId']);
  });

  it('MRI-T01 TC6 refuses a consistency other than none', () => {
    const pack = { ...validPack, policies: [{ ...policy, consistency: 'by_lot' }] };
    expect(pathsOf(pack)).toEqual(['policies.0.consistency']);
  });
});
