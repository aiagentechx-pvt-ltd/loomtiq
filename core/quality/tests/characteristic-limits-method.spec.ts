import fc from 'fast-check';
import {
  characteristicLimitsMethod,
  type ScoreResult,
  type ScoringParameters,
  type UnitMeasurement,
} from '../domain';

const batchParameters: ScoringParameters = {
  resultDecimals: 1,
  characteristics: {
    flow_time: { unit: 'SEC', min: '60', max: '90', tolerance: '5' },
    solids_percent: { unit: 'P1', min: '40', max: '50' },
  },
};

const contentParameters: ScoringParameters = {
  resultDecimals: 1,
  characteristics: { content_percent: { unit: 'P1', min: '95', max: '105' } },
};

const coldParameters: ScoringParameters = {
  resultDecimals: 1,
  characteristics: { core_temperature: { unit: 'CEL', max: '-18', tolerance: '1' } },
};

const weightParameters: ScoringParameters = {
  resultDecimals: 3,
  characteristics: { net_weight: { unit: 'KGM', min: '1' } },
};

function measured(characteristicCode: string, value: string, unit: string): UnitMeasurement {
  return { characteristicCode, value, unit };
}

function scoreUnit(parameters: ScoringParameters, ...measurements: UnitMeasurement[]): ScoreResult {
  return characteristicLimitsMethod.scoreUnit({ parameters, measurements, defects: [] });
}

function scoreBatch(flowTime: string, solids = '45'): ScoreResult {
  return scoreUnit(
    batchParameters,
    measured('flow_time', flowTime, 'SEC'),
    measured('solids_percent', solids, 'P1'),
  );
}

function scoreLot(...unitScores: ScoreResult[]): ScoreResult {
  return characteristicLimitsMethod.scoreLot({ parameters: batchParameters, unitScores });
}

describe('the characteristic_limits scoring method', () => {
  it.each([
    { flowTime: '75', figure: { value: '75.0' }, verdict: 'pass' },
    { flowTime: '92', figure: { value: '92.0', limit: '90' }, verdict: 'within_tolerance' },
    { flowTime: '96', figure: { value: '96.0', limit: '90' }, verdict: 'fail' },
  ])(
    '#1387 TC3 judges a flow time of $flowTime s with solids of 45 percent as $verdict',
    ({ flowTime, figure, verdict }) => {
      expect(scoreBatch(flowTime)).toEqual({
        measures: [
          { code: 'flow_time', ...figure },
          { code: 'solids_percent', value: '45.0' },
        ],
        grade: null,
        verdict,
      });
    },
  );

  it('#1387 TC3 takes the worst characteristic for the unit', () => {
    expect(scoreBatch('92', '50.1').verdict).toBe('fail');
  });

  it.each([
    { flowTime: '54.9', verdict: 'fail' },
    { flowTime: '55', verdict: 'within_tolerance' },
    { flowTime: '59.9', verdict: 'within_tolerance' },
    { flowTime: '60', verdict: 'pass' },
    { flowTime: '90', verdict: 'pass' },
    { flowTime: '90.1', verdict: 'within_tolerance' },
    { flowTime: '95', verdict: 'within_tolerance' },
    { flowTime: '95.1', verdict: 'fail' },
  ])(
    '#1387 TC4 a flow time of $flowTime s against 60 to 90 with a tolerance of 5 is $verdict',
    ({ flowTime, verdict }) => {
      expect(scoreBatch(flowTime).verdict).toBe(verdict);
    },
  );

  it.each([
    { content: '94.9', verdict: 'fail' },
    { content: '95', verdict: 'pass' },
    { content: '105', verdict: 'pass' },
    { content: '105.1', verdict: 'fail' },
  ])(
    '#1387 TC5 a content of $content percent against 95 to 105 with no tolerance is $verdict',
    ({ content, verdict }) => {
      const score = scoreUnit(contentParameters, measured('content_percent', content, 'P1'));

      expect(score.verdict).toBe(verdict);
    },
  );

  it.each([
    { temperature: '-19.5', verdict: 'pass' },
    { temperature: '-18', verdict: 'pass' },
    { temperature: '-17', verdict: 'within_tolerance' },
    { temperature: '-16.9', verdict: 'fail' },
  ])(
    '#1387 TC6 a core temperature of $temperature against a maximum of -18 is $verdict',
    ({ temperature, verdict }) => {
      const score = scoreUnit(coldParameters, measured('core_temperature', temperature, 'CEL'));

      expect(score.verdict).toBe(verdict);
    },
  );

  it.each([
    { grams: '1004', measure: { value: '1.004' }, verdict: 'pass' },
    { grams: '996', measure: { value: '0.996', limit: '1' }, verdict: 'fail' },
  ])(
    '#1387 TC7 a net weight of $grams g against a minimum of 1 kg is $verdict',
    ({ grams, measure, verdict }) => {
      expect(scoreUnit(weightParameters, measured('net_weight', grams, 'GRM'))).toEqual({
        measures: [{ code: 'net_weight', ...measure }],
        grade: null,
        verdict,
      });
    },
  );

  it.each([
    { flowTime: '90.04', figure: '90.0', verdict: 'pass' },
    { flowTime: '90.05', figure: '90.1', verdict: 'within_tolerance' },
  ])(
    '#1387 TC8 rounds $flowTime s once, half-up, to $figure and judges that figure',
    ({ flowTime, figure, verdict }) => {
      const score = scoreBatch(flowTime);

      expect([score.measures[0]?.value, score.verdict]).toEqual([figure, verdict]);
    },
  );

  it('#1387 TC8 does not round a converted value before the result decimals', () => {
    const parameters: ScoringParameters = {
      resultDecimals: 2,
      characteristics: { net_weight: { unit: 'GRM', max: '0.44' } },
    };

    const score = scoreUnit(parameters, measured('net_weight', '444.9996', 'MGM'));

    expect(score.measures[0]?.value).toBe('0.44');
  });

  it.each([
    { reason: 'of another dimension', unit: 'KGM' },
    { reason: 'without a factor', unit: 'MON' },
    { reason: 'outside the unit table', unit: 'ZZZ' },
  ])(
    '#1387 TC9 refuses a measurement in a unit $reason, naming the characteristic and both units',
    ({ unit }) => {
      const scoring = () =>
        scoreUnit(
          batchParameters,
          measured('flow_time', '75', unit),
          measured('solids_percent', '45', 'P1'),
        );

      expect(scoring).toThrow(RangeError);
      expect(scoring).toThrow(new RegExp(`"flow_time".*SEC.*75 ${unit}`));
    },
  );

  it('#1387 TC10 names every listed characteristic that has no measurement', () => {
    expect(() => scoreUnit(batchParameters)).toThrow(
      'needs a measurement for: flow_time, solids_percent.',
    );
  });

  it('#1387 TC10 ignores a measurement of a characteristic that is not listed', () => {
    const content = measured('content_percent', '100', 'P1');

    expect(scoreUnit(contentParameters, content, measured('flow_time', '900', 'SEC'))).toEqual(
      scoreUnit(contentParameters, content),
    );
  });

  it('#1387 TC11 scores the same measurements to the same result in any order', () => {
    const tenths = fc.integer({ min: 0, max: 1200 }).map((count) => (count / 10).toFixed(1));

    fc.assert(
      fc.property(tenths, tenths, (flowTime, solids) => {
        const reversed = scoreUnit(
          batchParameters,
          measured('solids_percent', solids, 'P1'),
          measured('flow_time', flowTime, 'SEC'),
        );

        expect(reversed).toEqual(scoreBatch(flowTime, solids));
      }),
    );
  });

  it.each([
    { flowTimes: ['75', '80'], verdict: 'pass' },
    { flowTimes: ['75', '92'], verdict: 'within_tolerance' },
    { flowTimes: ['96', '92', '75'], verdict: 'fail' },
  ])(
    '#1387 TC12 takes the worst unit verdict for the lot: $flowTimes is $verdict',
    ({ flowTimes, verdict }) => {
      const lot = scoreLot(...flowTimes.map((flowTime) => scoreBatch(flowTime)));

      expect([lot.grade, lot.verdict]).toEqual([null, verdict]);
    },
  );

  it('#1387 TC13 counts failed and within-tolerance units and gives the worst figure of each characteristic outside its limit', () => {
    const lot = scoreLot(
      scoreBatch('92', '39'),
      scoreBatch('75'),
      scoreBatch('97'),
      scoreBatch('57', '53.5'),
      scoreBatch('91'),
    );

    expect(lot.measures).toEqual([
      { code: 'units_failed', value: '3' },
      { code: 'units_within_tolerance', value: '1' },
      { code: 'flow_time', value: '97.0', limit: '90' },
      { code: 'solids_percent', value: '53.5', limit: '50' },
    ]);
  });

  it('#1387 TC13 a lot with every figure inside its limits has only the counts', () => {
    expect(scoreLot(scoreBatch('75')).measures).toEqual([
      { code: 'units_failed', value: '0' },
      { code: 'units_within_tolerance', value: '0' },
    ]);
  });

  it('#1387 TC14 breaks a tie between equally far figures by the lower figure, whatever the order of units', () => {
    const below = scoreBatch('58');
    const above = scoreBatch('92');
    const lowerFigure = { code: 'flow_time', value: '58.0', limit: '60' };

    expect(scoreLot(below, above).measures).toContainEqual(lowerFigure);
    expect(scoreLot(above, below).measures).toContainEqual(lowerFigure);
  });

  it('#1387 TC15 refuses a lot with no finished unit', () => {
    expect(() => scoreLot()).toThrow(RangeError);
    expect(() => scoreLot()).toThrow('at least one finished unit');
  });
});
