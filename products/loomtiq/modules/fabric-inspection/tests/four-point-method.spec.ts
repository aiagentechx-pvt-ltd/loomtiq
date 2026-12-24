import fc from 'fast-check';
import type { ScoreResult, UnitDefect, UnitMeasurement } from '@loomtiq/quality';
import { fourPointMethod } from '../domain/four-point-method';

const parameters = {
  classPoints: { minor: 1, medium: 2, major: 3, severe: 4 },
  unitBands: [
    { grade: 'a', upTo: '15', verdict: 'pass' },
    { grade: 'b', upTo: '20', verdict: 'within_tolerance' },
  ],
  lotAverageLimit: '16',
  areaBasis: { per: '100', lengthUnit: 'YRD' },
  lengthCharacteristic: 'length',
  widthCharacteristic: 'width',
  resultDecimals: 1,
};

function size(characteristicCode: string, value: string, unit: string): UnitMeasurement {
  return { characteristicCode, value, unit };
}

/** Defects worth the given points: as many severe (4) as fit, then one smaller defect for the rest. */
function defectsWorth(points: number): UnitDefect[] {
  const classByPoints = ['', 'minor', 'medium', 'major'];
  const severeCount = Math.floor(points / 4);
  const remainder = classByPoints[points % 4] ?? '';
  const classes = [...Array<string>(severeCount).fill('severe'), ...(remainder ? [remainder] : [])];
  return classes.map((severityClassCode) => ({
    defectCode: 'defect_a',
    severityClassCode,
    zoneCode: null,
  }));
}

function scoreRoll(points: number, length: UnitMeasurement, width: UnitMeasurement) {
  return fourPointMethod.scoreUnit({
    parameters,
    measurements: [length, width],
    defects: defectsWorth(points),
  });
}

function figureOf(result: ScoreResult): string | undefined {
  return result.measures.find((measure) => measure.code === 'points_per_area')?.value;
}

function unitScore(figure: string, verdict: ScoreResult['verdict']): ScoreResult {
  return { measures: [{ code: 'points_per_area', value: figure }], grade: null, verdict };
}

const length = (value: string, unit: string) => size('length', value, unit);
const width = (value: string, unit: string) => size('width', value, unit);

describe('#954 the four_point scoring method', () => {
  it('#954 TC1 gives 8.9, grade A and pass for 14 points on 91.0 m by 57 in, or by 144.78 cm', () => {
    const inInches = scoreRoll(14, length('91.0', 'MTR'), width('57', 'INH'));
    const inCentimetres = scoreRoll(14, length('91.0', 'MTR'), width('144.78', 'CMT'));

    expect(inInches).toEqual({
      measures: [
        { code: 'points_total', value: '14' },
        { code: 'points_per_area', value: '8.9', limit: '20' },
      ],
      grade: 'a',
      verdict: 'pass',
    });
    expect(inCentimetres).toEqual(inInches);
  });

  it('#954 TC2 a figure exactly at the limit is within tolerance, one point more fails', () => {
    const atLimit = scoreRoll(20, length('100', 'YRD'), width('36', 'INH'));
    const aboveLimit = scoreRoll(21, length('100', 'YRD'), width('36', 'INH'));

    expect([figureOf(atLimit), atLimit.grade, atLimit.verdict]).toEqual([
      '20.0',
      'b',
      'within_tolerance',
    ]);
    expect([figureOf(aboveLimit), aboveLimit.grade, aboveLimit.verdict]).toEqual([
      '21.0',
      null,
      'fail',
    ]);
  });

  it('#954 TC2 a figure just above a band edge falls in the next band', () => {
    const atEdge = scoreRoll(15, length('100', 'YRD'), width('36', 'INH'));
    const justAbove = scoreRoll(151, length('1000', 'YRD'), width('36', 'INH'));

    expect([figureOf(atEdge), atEdge.grade, atEdge.verdict]).toEqual(['15.0', 'a', 'pass']);
    expect([figureOf(justAbove), justAbove.grade]).toEqual(['15.1', 'b']);
  });

  it('#954 TC3 compares the figure rounded once, half-up', () => {
    const roundsDown = scoreRoll(501, length('2500', 'YRD'), width('36', 'INH'));
    const roundsUp = scoreRoll(401, length('2000', 'YRD'), width('36', 'INH'));

    expect([figureOf(roundsDown), roundsDown.verdict]).toEqual(['20.0', 'within_tolerance']);
    expect([figureOf(roundsUp), roundsUp.verdict]).toEqual(['20.1', 'fail']);
  });

  it('#954 TC4 a unit with no defects scores 0.0 and passes', () => {
    const result = scoreRoll(0, length('91.0', 'MTR'), width('57', 'INH'));

    expect(result).toEqual({
      measures: [
        { code: 'points_total', value: '0' },
        { code: 'points_per_area', value: '0.0', limit: '20' },
      ],
      grade: 'a',
      verdict: 'pass',
    });
  });

  const sizeRefusals = [
    ['a missing length', [width('57', 'INH')], 'needs a measurement for: length.'],
    ['a zero width', [length('91', 'MTR'), width('0', 'INH')], 'Characteristic "width"'],
    ['a negative width', [length('91', 'MTR'), width('-57', 'INH')], 'Characteristic "width"'],
    ['a width in kilograms', [length('91', 'MTR'), width('57', 'KGM')], 'Characteristic "width"'],
  ] as const;

  it.each(sizeRefusals)('#954 TC5 refuses %s naming the characteristic', (_case, sizes, naming) => {
    const scoring = () =>
      fourPointMethod.scoreUnit({ parameters, measurements: sizes, defects: [] });

    expect(scoring).toThrow(naming);
  });

  it('#954 TC5 refuses an unknown severity class naming it', () => {
    const scoring = () =>
      fourPointMethod.scoreUnit({
        parameters,
        measurements: [length('91', 'MTR'), width('57', 'INH')],
        defects: [{ defectCode: 'defect_a', severityClassCode: 'class_x', zoneCode: null }],
      });

    expect(scoring).toThrow('"class_x"');
  });

  it('#954 TC6 the lot figure is the rounded mean of the unit figures', () => {
    const oneFlagged = fourPointMethod.scoreLot({
      parameters,
      unitScores: [
        unitScore('6.2', 'pass'),
        unitScore('18.7', 'within_tolerance'),
        unitScore('8.9', 'pass'),
      ],
    });

    expect(oneFlagged).toEqual({
      measures: [{ code: 'average_points_per_area', value: '11.3', limit: '16' }],
      grade: null,
      verdict: 'within_tolerance',
    });
  });

  it('#954 TC6 a lot mean that rounds above the lot limit fails, one at the limit passes', () => {
    const aboveLimit = fourPointMethod.scoreLot({
      parameters,
      unitScores: [unitScore('16.0', 'pass'), unitScore('16.1', 'pass')],
    });
    const atLimit = fourPointMethod.scoreLot({
      parameters,
      unitScores: [unitScore('16.0', 'pass'), unitScore('16.0', 'pass')],
    });

    expect([aboveLimit.measures[0]?.value, aboveLimit.verdict]).toEqual(['16.1', 'fail']);
    expect([atLimit.measures[0]?.value, atLimit.verdict]).toEqual(['16.0', 'pass']);
  });

  it('#954 TC7 the same defects in any order give the same score, every time', () => {
    const defectArbitrary = fc.record<UnitDefect>({
      defectCode: fc.constantFrom('defect_a', 'defect_b'),
      severityClassCode: fc.constantFrom('minor', 'medium', 'major', 'severe'),
      zoneCode: fc.constantFrom('zone_a', null),
    });
    const sizes = [length('91.0', 'MTR'), width('57', 'INH')];

    const defectsAndShuffle = fc
      .array(defectArbitrary, { maxLength: 40 })
      .chain((defects) =>
        fc.tuple(
          fc.constant(defects),
          fc.shuffledSubarray(defects, { minLength: defects.length, maxLength: defects.length }),
        ),
      );

    fc.assert(
      fc.property(defectsAndShuffle, ([defects, shuffled]) => {
        const first = fourPointMethod.scoreUnit({ parameters, measurements: sizes, defects });
        const reordered = fourPointMethod.scoreUnit({
          parameters,
          measurements: sizes,
          defects: shuffled,
        });
        const again = fourPointMethod.scoreUnit({ parameters, measurements: sizes, defects });

        expect(reordered).toEqual(first);
        expect(again).toEqual(first);
      }),
    );
  });

  it('#954 TC8 every measure value is a decimal string, never a number', () => {
    const unit = scoreRoll(14, length('91.0', 'MTR'), width('57', 'INH'));
    const lot = fourPointMethod.scoreLot({ parameters, unitScores: [unit] });
    const values = [...unit.measures, ...lot.measures].map((measure) => measure.value);

    expect(values.every((value) => typeof value === 'string')).toBe(true);
  });
});
