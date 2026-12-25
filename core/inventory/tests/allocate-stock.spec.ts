import fc from 'fast-check';
import { addDecimal, compareDecimal, subtractDecimal } from '@loomtiq/decimal';
import { allocateStock, type AllocationCandidate, type AllocationPolicy } from '../domain';

const policy: AllocationPolicy = {
  id: 'policy_a',
  version: 1,
  messageKey: 'inventory.allocation.policy.policyA',
  consistency: 'none',
  order: ['first_in'],
};

const firstExpiredPolicy: AllocationPolicy = {
  ...policy,
  id: 'policy_b',
  order: ['first_expired', 'first_in'],
};

const ZERO = '0';

function candidate(overrides: Partial<AllocationCandidate> & { stockKeyId: string }) {
  return {
    status: 'available',
    locationType: 'storage',
    unreserved: '10',
    inHandlingUnit: false,
    firstInAt: new Date(Date.UTC(2026, 0, 1)),
    expiryDate: null,
    expired: false,
    ...overrides,
  } satisfies AllocationCandidate;
}

const candidateArbitrary = fc.record({
  stockKeyId: fc.uuid(),
  status: fc.constantFrom('available', 'available', 'quality_hold', 'blocked'),
  locationType: fc.constantFrom('storage', 'staging', 'receiving', 'production'),
  unreserved: fc.integer({ min: 0, max: 50 }).map(String),
  inHandlingUnit: fc.boolean(),
  firstInAt: fc.integer({ min: 0, max: 5 }).map((day) => new Date(Date.UTC(2026, 0, 1 + day))),
  expiryDate: fc.constantFrom(null, '2027-01-01', '2027-03-01'),
  expired: fc.boolean(),
});

const candidatesArbitrary = fc.uniqueArray(candidateArbitrary, {
  selector: (item) => item.stockKeyId,
  maxLength: 12,
});
const needArbitrary = fc.integer({ min: 0, max: 200 }).map(String);

function isEligible(item: AllocationCandidate): boolean {
  return (
    !item.inHandlingUnit &&
    item.status === 'available' &&
    ['storage', 'staging'].includes(item.locationType) &&
    !item.expired &&
    compareDecimal(item.unreserved, ZERO) > 0
  );
}

function sumOf(quantities: readonly string[]): string {
  return quantities.reduce(addDecimal, ZERO);
}

describe('allocate stock', () => {
  it('MRI-T01 TC1 gives the same result for any order of the same candidates', () => {
    fc.assert(
      fc.property(candidatesArbitrary, needArbitrary, fc.integer(), (candidates, need, seed) => {
        const shuffled = [...candidates].sort(
          (left, right) =>
            ((left.stockKeyId.charCodeAt(0) * seed) % 7) -
            ((right.stockKeyId.charCodeAt(0) * seed) % 7),
        );
        expect(allocateStock(policy, need, shuffled)).toEqual(
          allocateStock(policy, need, [...candidates].reverse()),
        );
      }),
    );
  });

  it('MRI-T01 TC2 never takes a candidate that fails eligibility', () => {
    fc.assert(
      fc.property(candidatesArbitrary, needArbitrary, (candidates, need) => {
        const takenIds = allocateStock(policy, need, candidates).taken.map((t) => t.stockKeyId);
        for (const item of candidates.filter((c) => !isEligible(c))) {
          expect(takenIds).not.toContain(item.stockKeyId);
        }
      }),
    );
  });

  it('MRI-T01 TC3 takes the smaller of the need and the eligible total, and reports the rest as short', () => {
    fc.assert(
      fc.property(candidatesArbitrary, needArbitrary, (candidates, need) => {
        const result = allocateStock(policy, need, candidates);
        const eligible = candidates.filter(isEligible);
        const eligibleTotal = sumOf(eligible.map((item) => item.unreserved));
        const takenTotal = sumOf(result.taken.map((item) => item.quantity));
        const expectedTotal = compareDecimal(need, eligibleTotal) < 0 ? need : eligibleTotal;
        expect(compareDecimal(takenTotal, expectedTotal)).toBe(0);
        expect(result.short).toBe(subtractDecimal(need, takenTotal));
        for (const taken of result.taken) {
          const source = candidates.find((item) => item.stockKeyId === taken.stockKeyId);
          expect(compareDecimal(taken.quantity, source?.unreserved ?? ZERO)).toBeLessThanOrEqual(0);
        }
      }),
    );
  });

  it('MRI-T01 TC4 takes the older stock first', () => {
    const older = candidate({ stockKeyId: 'key_b', firstInAt: new Date(Date.UTC(2026, 0, 1)) });
    const newer = candidate({ stockKeyId: 'key_a', firstInAt: new Date(Date.UTC(2026, 0, 2)) });
    const result = allocateStock(policy, '4', [newer, older]);
    expect(result.taken).toEqual([{ stockKeyId: 'key_b', quantity: '4' }]);
    expect(result.skipped).toEqual([{ stockKeyId: 'key_a', reason: 'need_met' }]);
  });

  it('MRI-T01 TC4 takes the lower key id when the instants are equal', () => {
    const result = allocateStock(policy, '15', [
      candidate({ stockKeyId: 'key_b' }),
      candidate({ stockKeyId: 'key_a' }),
    ]);
    expect(result.taken).toEqual([
      { stockKeyId: 'key_a', quantity: '10' },
      { stockKeyId: 'key_b', quantity: '5' },
    ]);
    expect(result.short).toBe('0');
  });

  it('MRI-T01 TC5 lists each kind of ineligible stock and the stock left after the need is met', () => {
    const result = allocateStock(policy, '10', [
      candidate({ stockKeyId: 'key_1' }),
      candidate({ stockKeyId: 'key_2', status: 'quality_hold' }),
      candidate({ stockKeyId: 'key_3', locationType: 'receiving' }),
      candidate({ stockKeyId: 'key_4', unreserved: '0' }),
      candidate({ stockKeyId: 'key_5', firstInAt: new Date(Date.UTC(2026, 0, 3)) }),
    ]);
    expect(result.taken).toEqual([{ stockKeyId: 'key_1', quantity: '10' }]);
    expect(result.skipped).toEqual([
      { stockKeyId: 'key_2', reason: 'not_available' },
      { stockKeyId: 'key_3', reason: 'not_issuable_place' },
      { stockKeyId: 'key_4', reason: 'no_unreserved_quantity' },
      { stockKeyId: 'key_5', reason: 'need_met' },
    ]);
  });

  it('INV-M2-T23a TC1 skips stock in a handling unit, even the oldest or the only stock', () => {
    const roll = candidate({
      stockKeyId: 'key_roll',
      inHandlingUnit: true,
      firstInAt: new Date(Date.UTC(2025, 0, 1)),
    });
    const loose = candidate({ stockKeyId: 'key_loose', unreserved: '4' });

    const mixed = allocateStock(policy, '6', [roll, loose]);
    expect(mixed.taken).toEqual([{ stockKeyId: 'key_loose', quantity: '4' }]);
    expect(mixed.skipped).toContainEqual({ stockKeyId: 'key_roll', reason: 'in_handling_unit' });

    const onlyRoll = allocateStock(policy, '6', [roll]);
    expect(onlyRoll.taken).toEqual([]);
    expect(onlyRoll.short).toBe('6');
  });

  it('#1548 TC1 takes the earliest expiry first and undated stock last', () => {
    const result = allocateStock(firstExpiredPolicy, '30', [
      candidate({ stockKeyId: 'key_undated', firstInAt: new Date(Date.UTC(2025, 0, 1)) }),
      candidate({ stockKeyId: 'key_march', expiryDate: '2027-03-01' }),
      candidate({ stockKeyId: 'key_january', expiryDate: '2027-01-01' }),
    ]);

    expect(result.taken.map((taken) => taken.stockKeyId)).toEqual([
      'key_january',
      'key_march',
      'key_undated',
    ]);
  });

  it('#1548 TC2 takes the older stock, then the lower key id, when the expiry is the same', () => {
    const sameExpiry = { expiryDate: '2027-01-01' };
    const candidates = [
      candidate({ stockKeyId: 'key_c', ...sameExpiry }),
      candidate({ stockKeyId: 'key_b', ...sameExpiry }),
      candidate({
        stockKeyId: 'key_z',
        firstInAt: new Date(Date.UTC(2025, 0, 1)),
        ...sameExpiry,
      }),
    ];

    const result = allocateStock(firstExpiredPolicy, '30', candidates);

    expect(result.taken.map((taken) => taken.stockKeyId)).toEqual(['key_z', 'key_b', 'key_c']);
    expect(allocateStock(firstExpiredPolicy, '30', [...candidates].reverse())).toEqual(result);
  });

  it('#1548 TC3 skips expired stock and says so, also when none of it is free', () => {
    const result = allocateStock(firstExpiredPolicy, '30', [
      candidate({ stockKeyId: 'key_1', expiryDate: '2026-12-24', expired: true }),
      candidate({ stockKeyId: 'key_2', expiryDate: '2026-12-24', expired: true, unreserved: '0' }),
      candidate({ stockKeyId: 'key_3', expiryDate: '2026-12-25' }),
    ]);

    expect(result.taken).toEqual([{ stockKeyId: 'key_3', quantity: '10' }]);
    expect(result.skipped).toEqual([
      { stockKeyId: 'key_1', reason: 'expired' },
      { stockKeyId: 'key_2', reason: 'expired' },
    ]);
  });
});
