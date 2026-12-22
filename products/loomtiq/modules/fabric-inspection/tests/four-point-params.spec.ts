import { fourPointParamsSchema } from '../domain/four-point-params';

const validParams = {
  classPoints: { minor: 1, medium: 2, major: 3, severe: 4 },
  unitBands: [
    { grade: 'a', upTo: '20', verdict: 'pass' },
    { grade: 'b', upTo: '40', verdict: 'within_tolerance' },
    { grade: 'c', upTo: '999999', verdict: 'fail' },
  ],
  lotAverageLimit: '28',
  areaBasis: { per: '100', lengthUnit: 'YRD' },
  lengthCharacteristic: 'length',
  widthCharacteristic: 'width',
  resultDecimals: 1,
};

describe('#953 four-point parameters', () => {
  it('#953 TC1 accepts a complete parameter set', () => {
    expect(fourPointParamsSchema.safeParse(validParams).success).toBe(true);
  });

  const refusals = [
    ['a limit written as a JSON number', { lotAverageLimit: 28 }, ['lotAverageLimit']],
    [
      'a band edge written as a JSON number',
      { unitBands: [{ grade: 'a', upTo: 20, verdict: 'pass' }] },
      ['unitBands', 0, 'upTo'],
    ],
    [
      'bands that do not ascend',
      {
        unitBands: [
          { grade: 'a', upTo: '40', verdict: 'pass' },
          { grade: 'b', upTo: '40.0', verdict: 'fail' },
        ],
      },
      ['unitBands', 1, 'upTo'],
    ],
    [
      'an unknown verdict',
      { unitBands: [{ grade: 'a', upTo: '20', verdict: 'maybe' }] },
      ['unitBands', 0, 'verdict'],
    ],
    ['zero points for a class', { classPoints: { minor: 0 } }, ['classPoints', 'minor']],
    ['no bands', { unitBands: [] }, ['unitBands']],
    ['an area basis of zero', { areaBasis: { per: '0', lengthUnit: 'YRD' } }, ['areaBasis', 'per']],
    [
      'an area basis in a mass unit',
      { areaBasis: { per: '100', lengthUnit: 'KGM' } },
      ['areaBasis', 'lengthUnit'],
    ],
    ['four result decimals', { resultDecimals: 4 }, ['resultDecimals']],
  ] as const;

  it.each(refusals)('#953 TC2 refuses %s at its field', (_name, change, path) => {
    const result = fourPointParamsSchema.safeParse({ ...validParams, ...change });

    expect(result.success).toBe(false);
    expect(result.error?.issues.map((issue) => issue.path)).toContainEqual(path);
  });
});
