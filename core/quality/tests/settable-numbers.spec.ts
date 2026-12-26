import type { SamplingNumbers, SamplingPlan } from '@loomtiq/contracts';
import { settableSamplingNumbers } from '../domain';

const { apply, problemsWith, read } = settableSamplingNumbers;

const percentagePlan: SamplingPlan = {
  method: 'percentage',
  basis: 'units',
  selection: 'systematic',
  percentage: '10',
  minimum: 4,
  flaggedUnitsJoin: false,
  onUnitFail: { action: 'none' },
};

function numbersNamed(plan: SamplingPlan, numbers: SamplingNumbers): string[] {
  return problemsWith(plan, numbers).map((problem) => problem.number);
}

describe('the numbers a tenant may set over a sampling plan', () => {
  it('#2045 TC1 reads the numbers the plan has and no others', () => {
    expect(Object.entries(read(percentagePlan))).toEqual([
      ['percentage', '10'],
      ['minimum', 4],
      ['flaggedUnitsJoin', false],
    ]);
  });

  it('#2045 TC2 puts the tenant number in place and keeps the rest of the plan', () => {
    expect(apply(percentagePlan, { percentage: '15' })).toEqual({
      ...percentagePlan,
      percentage: '15',
    });
    expect(percentagePlan.percentage).toBe('10');
  });

  it('#2045 TC2 puts a raised percentage with what follows a failed unit', () => {
    const plan: SamplingPlan = {
      ...percentagePlan,
      onUnitFail: { action: 'raise', raisedPercentage: '30' },
    };
    expect(read(plan).raisedPercentage).toBe('30');
    expect(apply(plan, { raisedPercentage: '50' }).onUnitFail).toEqual({
      action: 'raise',
      raisedPercentage: '50',
    });
  });

  it('#2045 TC3 names a number the plan does not have', () => {
    expect(problemsWith(percentagePlan, { fixedCount: 3 })).toEqual([
      { number: 'fixedCount', message: 'This plan has no fixed count.' },
    ]);
  });

  it('#2045 TC4 names a maximum below the minimum of the plan', () => {
    expect(problemsWith(percentagePlan, { maximum: 3 })).toEqual([
      { number: 'maximum', message: 'The maximum 3 is below the minimum 4.' },
    ]);
  });

  it('#2045 TC4 names a minimum above the maximum of the plan', () => {
    expect(problemsWith({ ...percentagePlan, maximum: 5 }, { minimum: 6 })).toEqual([
      { number: 'minimum', message: 'The minimum 6 is above the maximum 5.' },
    ]);
  });

  it('#2045 TC5 refuses a raised percentage on a plan that raises nothing', () => {
    expect(numbersNamed(percentagePlan, { raisedPercentage: '30' })).toEqual(['raisedPercentage']);
  });

  it.each([
    { method: 'all' as const, numbersOfPlan: {} },
    { method: 'acceptance_table' as const, numbersOfPlan: { tableCode: 'table_a' } },
  ])(
    '#2045 TC5 TC6 allows only the flagged units and the raise on a plan with the method $method',
    ({ method, numbersOfPlan }) => {
      const plan: SamplingPlan = {
        method,
        basis: 'units',
        selection: 'systematic',
        flaggedUnitsJoin: false,
        onUnitFail: { action: 'raise', raisedPercentage: '30' },
        ...numbersOfPlan,
      };
      expect(
        numbersNamed(plan, { percentage: '10', minimum: 1, maximum: 2, fixedCount: 3 }),
      ).toEqual(['percentage', 'minimum', 'maximum', 'fixedCount']);
      expect(numbersNamed(plan, { flaggedUnitsJoin: true, raisedPercentage: '40' })).toEqual([]);
    },
  );
});
