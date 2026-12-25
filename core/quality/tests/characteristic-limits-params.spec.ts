import { characteristicLimitsParamsSchema } from '../domain';

function parametersOf(limitSet: Record<string, unknown>) {
  return { resultDecimals: 1, characteristics: { solids_percent: { unit: 'P1', ...limitSet } } };
}

describe('the parameters of characteristic_limits', () => {
  it.each([
    {
      limits: 'both limits and a tolerance',
      limitSet: { min: '40', max: '50', tolerance: '1.5' },
      tolerance: '1.5',
    },
    { limits: 'a minimum below zero alone', limitSet: { min: '-18.5' }, tolerance: '0' },
    { limits: 'a maximum alone', limitSet: { max: '90' }, tolerance: '0' },
    { limits: 'one value as both limits', limitSet: { min: '45', max: '45' }, tolerance: '0' },
  ])(
    '#1387 TC1 accepts limits written as decimal strings, signed, with and without a tolerance: $limits',
    ({ limitSet, tolerance }) => {
      const params = characteristicLimitsParamsSchema.parse(parametersOf(limitSet));

      expect(params.characteristics['solids_percent']).toEqual({
        unit: 'P1',
        ...limitSet,
        tolerance,
      });
    },
  );

  it.each([
    { fault: 'a decimal written as a number', limitSet: { min: 40 }, field: ['min'] },
    { fault: 'a minimum above the maximum', limitSet: { min: '50.1', max: '50' }, field: ['min'] },
    { fault: 'a set with neither limit', limitSet: { tolerance: '1' }, field: [] },
    {
      fault: 'a negative tolerance',
      limitSet: { min: '40', tolerance: '-1' },
      field: ['tolerance'],
    },
    { fault: 'a misspelt limit', limitSet: { min: '40', maximum: '50' }, field: [] },
    { fault: 'an unknown unit', limitSet: { min: '40', unit: 'ZZZ' }, field: ['unit'] },
  ])('#1387 TC2 refuses $fault, naming the path', ({ limitSet, field }) => {
    const checked = characteristicLimitsParamsSchema.safeParse(parametersOf(limitSet));

    expect(checked.error?.issues.map((issue) => issue.path)).toEqual([
      ['characteristics', 'solids_percent', ...field],
    ]);
  });

  it('#1387 TC2 refuses an empty list, naming the path', () => {
    const checked = characteristicLimitsParamsSchema.safeParse({
      resultDecimals: 1,
      characteristics: {},
    });

    expect(checked.error?.issues.map((issue) => issue.path)).toEqual([['characteristics']]);
  });
});
