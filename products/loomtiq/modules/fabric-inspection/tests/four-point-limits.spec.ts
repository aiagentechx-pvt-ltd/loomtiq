import { fourPointLimits } from '../domain/four-point-limits';
import { fourPointMethod } from '../domain/four-point-method';

const parameters = {
  classPoints: { minor: 1 },
  unitBands: [
    { grade: 'a', upTo: '28', verdict: 'pass' },
    { grade: 'b', upTo: '40', verdict: 'within_tolerance' },
    { grade: 'c', upTo: '999999', verdict: 'fail' },
  ],
  lotAverageLimit: '20',
  areaBasis: { per: '100', lengthUnit: 'YRD' },
  lengthCharacteristic: 'length',
  widthCharacteristic: 'width',
  resultDecimals: 1,
};

const packLimits = { unit_pass: '28', unit_tolerance: '40', lot_average: '20' };

/** A unit of 100 square yards, so its figure is its points. */
function scoreUnit(points: number, limits: Readonly<Record<string, string>>) {
  return fourPointMethod.scoreUnit({
    parameters: fourPointLimits.apply(parameters, limits),
    measurements: [
      { characteristicCode: 'length', value: '100', unit: 'YRD' },
      { characteristicCode: 'width', value: '36', unit: 'INH' },
    ],
    defects: Array.from({ length: points }, () => ({
      defectCode: 'hole',
      severityClassCode: 'minor',
      zoneCode: null,
    })),
  });
}

describe('#1222 the limits a tenant may set', () => {
  it('#1222 TC1 are the pack limits while none is set', () => {
    expect(fourPointLimits.read(parameters)).toEqual(packLimits);
    expect(fourPointLimits.apply(parameters, {})).toEqual(parameters);
  });

  it('#1222 TC2 judge a unit in place of the pack limits', () => {
    const limits = { unit_pass: '10', unit_tolerance: '15' };
    expect(scoreUnit(11, {}).verdict).toBe('pass');
    expect(scoreUnit(10, limits).verdict).toBe('pass');
    expect(scoreUnit(11, limits).verdict).toBe('within_tolerance');
    expect(scoreUnit(16, limits).verdict).toBe('fail');
  });

  it('#1222 TC8 keep the pack value of a limit left out', () => {
    const applied = fourPointLimits.apply(parameters, { lot_average: '18.5' });
    expect(fourPointLimits.read(applied)).toEqual({ ...packLimits, lot_average: '18.5' });
  });

  it('#1222 TC17 show on the figure they judged', () => {
    const limits = { unit_tolerance: '35', lot_average: '18' };
    const unit = scoreUnit(11, limits);
    const lot = fourPointMethod.scoreLot({
      parameters: fourPointLimits.apply(parameters, limits),
      unitScores: [unit],
    });
    expect(unit.measures).toContainEqual({ code: 'points_per_area', value: '11.0', limit: '35' });
    expect(lot.measures).toEqual([{ code: 'average_points_per_area', value: '11.0', limit: '18' }]);
  });

  it.each([
    ['a pass limit equal to the tolerance limit', { unit_pass: '40' }, 'unit_pass'],
    ['a pass limit above the tolerance limit', { unit_pass: '41' }, 'unit_pass'],
    ['a tolerance limit at the pack pass limit', { unit_tolerance: '28' }, 'unit_tolerance'],
    [
      'a tolerance limit no failing figure is above',
      { unit_tolerance: '999999' },
      'unit_tolerance',
    ],
    ['a negative limit', { unit_pass: '-1' }, 'unit_pass'],
    ['two limits that do not rise', { unit_pass: '9', unit_tolerance: '8' }, 'unit_tolerance'],
    ['a unit limit that is no number', { unit_pass: 'abc' }, 'unit_pass'],
    ['a lot limit with a comma', { lot_average: '1,5' }, 'lot_average'],
    ['a zero lot limit', { lot_average: '0' }, 'lot_average'],
    ['a lot limit no failing figure is above', { lot_average: '999999' }, 'lot_average'],
    ['a leading zero', { lot_average: '015' }, 'lot_average'],
    ['a limit the standard does not have', { unit_other: '5' }, 'unit_other'],
  ])('#1222 TC5 TC6 refuse %s with one problem', (_name, limits, limitCode) => {
    expect(fourPointLimits.problemsWith(parameters, limits)).toEqual([
      { limitCode, message: expect.any(String) },
    ]);
  });

  it('#1222 TC15 accept a lot limit below the pass limit', () => {
    expect(fourPointLimits.problemsWith(parameters, { lot_average: '5' })).toEqual([]);
  });
});
