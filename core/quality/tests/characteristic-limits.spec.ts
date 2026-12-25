import fc from 'fast-check';
import {
  canonicalParams,
  characteristicLimitsMethod,
  createScoringRegistry,
  type ScoreResult,
  type ScoringParameters,
  type UnitMeasurement,
} from '../domain';

/** A batch of a liquid: limits on both sides, a highest limit alone and a lowest limit alone. */
const batchParameters: ScoringParameters = {
  characteristics: [
    { code: 'solids', unit: 'P1', min: '48', max: '52', tolerance: '1.5', decimals: 1 },
    { code: 'flow_time', unit: 'SEC', min: null, max: '60', tolerance: '5', decimals: 0 },
    { code: 'net_mass', unit: 'KGM', min: '20', max: null, tolerance: '0', decimals: 2 },
  ],
};

/** A moulded part, held to one length with an allowance either side and no band beyond it. */
const partParameters: ScoringParameters = {
  characteristics: [
    { code: 'diameter', unit: 'MMT', min: '11.95', max: '12.05', tolerance: '0', decimals: 2 },
  ],
};

/** A reagent kept cold: limits below zero, in a unit with no conversion factor. */
const reagentParameters: ScoringParameters = {
  characteristics: [
    { code: 'freezing_point', unit: 'CEL', min: '-12', max: '-8', tolerance: '1', decimals: 1 },
  ],
};

function reading(characteristicCode: string, value: string, unit: string): UnitMeasurement {
  return { characteristicCode, value, unit };
}

function scoreUnit(parameters: ScoringParameters, ...measurements: UnitMeasurement[]): ScoreResult {
  return characteristicLimitsMethod.scoreUnit({ parameters, measurements, defects: [] });
}

function batchWithSolids(solids: string): ScoreResult {
  return scoreUnit(
    batchParameters,
    reading('solids', solids, 'P1'),
    reading('flow_time', '55', 'SEC'),
    reading('net_mass', '20.5', 'KGM'),
  );
}

function unitScore(verdict: ScoreResult['verdict']): ScoreResult {
  return { measures: [], grade: null, verdict };
}

function scoreLot(...verdicts: ScoreResult['verdict'][]): ScoreResult {
  return characteristicLimitsMethod.scoreLot({
    parameters: batchParameters,
    unitScores: verdicts.map(unitScore),
  });
}

/** The parameters of one characteristic that is sound but for the given fields. */
function parametersWith(changed: Record<string, unknown>): unknown {
  return {
    characteristics: [
      {
        code: 'solids',
        unit: 'P1',
        min: '48',
        max: '52',
        tolerance: '1.5',
        decimals: 1,
        ...changed,
      },
    ],
  };
}

describe('#1391 the characteristic_limits scoring method', () => {
  it('#1391 TC1 a unit passes with every characteristic within its limits, with a figure for each', () => {
    expect(batchWithSolids('50.2')).toEqual({
      measures: [
        { code: 'solids', value: '50.2', limit: '53.5' },
        { code: 'flow_time', value: '55', limit: '65' },
        { code: 'net_mass', value: '20.50', limit: '20' },
      ],
      grade: null,
      verdict: 'pass',
    });
  });

  it.each([
    { solids: '46.4', verdict: 'fail', limit: '46.5' },
    { solids: '46.5', verdict: 'within_tolerance', limit: '46.5' },
    { solids: '47.9', verdict: 'within_tolerance', limit: '46.5' },
    { solids: '48', verdict: 'pass', limit: '46.5' },
    { solids: '52', verdict: 'pass', limit: '53.5' },
    { solids: '52.1', verdict: 'within_tolerance', limit: '53.5' },
    { solids: '53.5', verdict: 'within_tolerance', limit: '53.5' },
    { solids: '53.6', verdict: 'fail', limit: '53.5' },
  ])(
    '#1391 TC2 a reading of $solids against 48 to 52 with a tolerance of 1.5 is $verdict',
    ({ solids, verdict, limit }) => {
      const score = batchWithSolids(solids);

      expect(score.verdict).toBe(verdict);
      expect(score.measures[0]?.limit).toBe(limit);
    },
  );

  it.each([
    { flowTime: '0', netMass: '20', verdict: 'pass' },
    { flowTime: '61', netMass: '900', verdict: 'within_tolerance' },
    { flowTime: '66', netMass: '900', verdict: 'fail' },
    { flowTime: '0', netMass: '19.99', verdict: 'fail' },
  ])(
    '#1391 TC3 a characteristic with one limit is open on its other side: $flowTime s, $netMass kg is $verdict',
    ({ flowTime, netMass, verdict }) => {
      const score = scoreUnit(
        batchParameters,
        reading('solids', '50', 'P1'),
        reading('flow_time', flowTime, 'SEC'),
        reading('net_mass', netMass, 'KGM'),
      );

      expect(score.verdict).toBe(verdict);
    },
  );

  it('#1391 TC4 the worst characteristic decides the unit', () => {
    const score = scoreUnit(
      batchParameters,
      reading('solids', '52.1', 'P1'),
      reading('flow_time', '70', 'SEC'),
      reading('net_mass', '25', 'KGM'),
    );

    expect(score.verdict).toBe('fail');
  });

  it.each([
    { value: '1.2', unit: 'CMT', figure: '12.00', verdict: 'pass' },
    { value: '0.01206', unit: 'MTR', figure: '12.06', verdict: 'fail' },
    { value: '0.5', unit: 'INH', figure: '12.70', verdict: 'fail' },
  ])(
    '#1391 TC5 a reading of $value $unit is judged as $figure mm',
    ({ value, unit, figure, verdict }) => {
      const score = scoreUnit(partParameters, reading('diameter', value, unit));

      expect(score.measures[0]?.value).toBe(figure);
      expect(score.verdict).toBe(verdict);
    },
  );

  it.each([
    { diameter: '12.054', figure: '12.05', verdict: 'pass' },
    { diameter: '12.055', figure: '12.06', verdict: 'fail' },
  ])(
    '#1391 TC6 a reading of $diameter is rounded once, half-up, to $figure and that figure is judged',
    ({ diameter, figure, verdict }) => {
      const score = scoreUnit(partParameters, reading('diameter', diameter, 'MMT'));

      expect([score.measures[0]?.value, score.verdict]).toEqual([figure, verdict]);
    },
  );

  it.each([
    { temperature: '-10', limit: '-7', verdict: 'pass' },
    { temperature: '-12.5', limit: '-13', verdict: 'within_tolerance' },
    { temperature: '-13.1', limit: '-13', verdict: 'fail' },
    { temperature: '4', limit: '-7', verdict: 'fail' },
  ])(
    '#1391 TC7 limits below zero hold: $temperature degrees is $verdict',
    ({ temperature, limit, verdict }) => {
      const score = scoreUnit(reagentParameters, reading('freezing_point', temperature, 'CEL'));

      expect([score.measures[0]?.limit, score.verdict]).toEqual([limit, verdict]);
    },
  );

  it('#1391 TC8 a unit without a reading for every limit is refused, naming what is missing', () => {
    expect(() => scoreUnit(batchParameters, reading('solids', '50', 'P1'))).toThrow(
      'needs a measurement for: flow_time, net_mass.',
    );
  });

  it('#1391 TC8 a reading the parameters set no limits for changes nothing', () => {
    const judged = reading('diameter', '12', 'MMT');

    expect(scoreUnit(partParameters, judged, reading('length', '900', 'MTR'))).toEqual(
      scoreUnit(partParameters, judged),
    );
  });

  it.each([
    { reason: 'of another dimension', unit: 'KGM' },
    { reason: 'not in the unit table', unit: 'ZZZ' },
  ])('#1391 TC9 a reading in a unit $reason is refused, naming both', ({ unit }) => {
    expect(() => scoreUnit(partParameters, reading('diameter', '12', unit))).toThrow(
      new RegExp(`"diameter".*MMT.*12 ${unit}`),
    );
  });

  it('#1391 TC9 a reading in another unit is refused when the unit of the limits has no factor', () => {
    const parameters: ScoringParameters = {
      characteristics: [
        { code: 'content', unit: 'SET', min: '1', max: null, tolerance: '0', decimals: 0 },
      ],
    };

    expect(() => scoreUnit(parameters, reading('content', '4', 'H87'))).toThrow(/"content".*SET/);
  });

  it.each([
    { lot: ['pass', 'pass'], failedUnits: '0', verdict: 'pass' },
    { lot: ['pass', 'within_tolerance'], failedUnits: '0', verdict: 'within_tolerance' },
    {
      lot: ['fail', 'pass', 'within_tolerance', 'fail'],
      failedUnits: '2',
      verdict: 'fail',
    },
  ] as const)(
    '#1391 TC10 a lot of $lot counts $failedUnits failed units and is $verdict',
    ({ lot, failedUnits, verdict }) => {
      expect(scoreLot(...lot)).toEqual({
        measures: [{ code: 'units_failed', value: failedUnits, limit: '0' }],
        grade: null,
        verdict,
      });
    },
  );

  it('#1391 TC10 a lot with no finished unit is refused', () => {
    expect(() => scoreLot()).toThrow('needs at least one finished unit');
  });

  it.each([
    { fault: 'a limit written as a number', changed: { min: 48 }, field: 'min' },
    { fault: 'a limit with a leading zero', changed: { max: '052' }, field: 'max' },
    { fault: 'neither limit', changed: { min: null, max: null }, field: 'min' },
    { fault: 'a lowest limit above the highest', changed: { min: '52.1' }, field: 'min' },
    { fault: 'a tolerance below zero', changed: { tolerance: '-1' }, field: 'tolerance' },
    { fault: 'a limit finer than its decimals', changed: { max: '52.25' }, field: 'max' },
    {
      fault: 'a tolerance finer than its decimals',
      changed: { tolerance: '1.25' },
      field: 'tolerance',
    },
    { fault: 'a unit not in the unit table', changed: { unit: 'ZZZ' }, field: 'unit' },
    { fault: 'more decimals than a figure keeps', changed: { decimals: 7 }, field: 'decimals' },
  ])('#1391 TC11 the parameters refuse $fault', ({ changed, field }) => {
    const checked = characteristicLimitsMethod.parametersSchema.safeParse(parametersWith(changed));

    expect(checked.error?.issues.map((issue) => issue.path)).toEqual([
      ['characteristics', 0, field],
    ]);
  });

  it('#1391 TC11 the parameters refuse a repeated characteristic, naming it', () => {
    const solids = { code: 'solids', unit: 'P1', min: '1', max: null, tolerance: '0', decimals: 0 };

    const checked = characteristicLimitsMethod.parametersSchema.safeParse({
      characteristics: [solids, solids],
    });

    expect(checked.error?.issues).toMatchObject([
      { path: ['characteristics', 1, 'code'], message: expect.stringContaining('"solids"') },
    ]);
  });

  it('#1391 TC11 the parameters refuse an empty list', () => {
    const checked = characteristicLimitsMethod.parametersSchema.safeParse({ characteristics: [] });

    expect(checked.success).toBe(false);
  });

  it('#1391 TC11 the limits may be one value, which a tolerance widens', () => {
    const checked = characteristicLimitsMethod.parametersSchema.safeParse(
      parametersWith({ min: '50', max: '50' }),
    );

    expect(checked.success).toBe(true);
  });

  it('#1391 TC12 the registry gives the method by its key', () => {
    const registry = createScoringRegistry();
    registry.register(characteristicLimitsMethod);

    expect(registry.get('characteristic_limits')).toBe(characteristicLimitsMethod);
  });

  it('#1391 TC12 the parameters an inspection stores as text score the same', () => {
    const stored = characteristicLimitsMethod.parametersSchema.parse(
      JSON.parse(canonicalParams(partParameters)),
    );
    const diameter = reading('diameter', '12.06', 'MMT');

    expect(scoreUnit(stored, diameter)).toEqual(scoreUnit(partParameters, diameter));
  });

  it('#1391 TC13 the same readings in any order give the same score', () => {
    const tenths = fc.integer({ min: 0, max: 1000 }).map((value) => (value / 10).toFixed(1));
    const readings = fc
      .tuple(tenths, tenths, tenths)
      .map(([solids, flowTime, netMass]) => [
        reading('solids', solids, 'P1'),
        reading('flow_time', flowTime, 'SEC'),
        reading('net_mass', netMass, 'KGM'),
      ]);
    const readingsAndShuffle = readings.chain((inOrder) =>
      fc.tuple(
        fc.constant(inOrder),
        fc.shuffledSubarray(inOrder, { minLength: inOrder.length, maxLength: inOrder.length }),
      ),
    );

    fc.assert(
      fc.property(readingsAndShuffle, ([inOrder, shuffled]) => {
        expect(scoreUnit(batchParameters, ...shuffled)).toEqual(
          scoreUnit(batchParameters, ...inOrder),
        );
      }),
    );
  });
});
