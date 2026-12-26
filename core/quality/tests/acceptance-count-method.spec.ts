import fc from 'fast-check';
import {
  acceptanceCountMethod,
  type ScoreResult,
  type ScoringParameters,
  type UnitDefect,
} from '../domain';

const parameters: ScoringParameters = {
  classes: { class_a: { accept: 2, reject: 3 }, class_b: { accept: 1, reject: 4 } },
};

function defectsOf(classCode: string, count: number): UnitDefect[] {
  return Array.from({ length: count }, () => ({
    defectCode: 'defect_a',
    severityClassCode: classCode,
    zoneCode: null,
  }));
}

function scoreUnit(...defects: UnitDefect[]): ScoreResult {
  return acceptanceCountMethod.scoreUnit({ parameters, measurements: [], defects });
}

function scoreLot(...unitScores: ScoreResult[]): ScoreResult {
  return acceptanceCountMethod.scoreLot({ parameters, unitScores });
}

describe('the acceptance_count scoring method', () => {
  it.each([
    { count: 2, measure: { value: '2' }, verdict: 'pass' },
    { count: 3, measure: { value: '3', limit: '2' }, verdict: 'fail' },
  ])(
    '#1757 TC1 passes at the accept number and fails at the reject number: $count defects is $verdict',
    ({ count, measure, verdict }) => {
      const oneDefectEach = defectsOf('class_a', count).map((defect) => scoreUnit(defect));

      expect(scoreLot(...oneDefectEach)).toEqual({
        measures: [
          { code: 'class_a', ...measure },
          { code: 'class_b', value: '0' },
        ],
        grade: null,
        verdict,
      });
    },
  );

  it('#1757 TC1 flags a count between the two numbers for a person to decide', () => {
    const lot = scoreLot(scoreUnit(...defectsOf('class_b', 2)));

    expect(lot.verdict).toBe('within_tolerance');
    expect(lot.measures).toContainEqual({ code: 'class_b', value: '2', limit: '1' });
  });

  it('#1757 TC1 adds up counts that come back from the database with decimals', () => {
    const stored = { measures: [{ code: 'class_a', value: '1.000000' }], grade: null } as const;

    const lot = scoreLot({ ...stored, verdict: 'pass' }, { ...stored, verdict: 'pass' });

    expect(lot.measures).toContainEqual({ code: 'class_a', value: '2' });
    expect(lot.verdict).toBe('pass');
  });

  it('#1757 TC2 takes the worst class', () => {
    const lot = scoreLot(
      scoreUnit(...defectsOf('class_a', 1), ...defectsOf('class_b', 3)),
      scoreUnit(...defectsOf('class_b', 1)),
    );

    expect(lot).toEqual({
      measures: [
        { code: 'class_a', value: '1' },
        { code: 'class_b', value: '4', limit: '1' },
      ],
      grade: null,
      verdict: 'fail',
    });
  });

  it('#1757 TC2 passes a unit whose own defects do not fail the lot', () => {
    expect(scoreUnit(...defectsOf('class_a', 2)).verdict).toBe('pass');
  });

  it('#1757 TC3 does not depend on the order', () => {
    const unitDefects = fc.array(fc.constantFrom('class_a', 'class_b'), { maxLength: 6 });

    fc.assert(
      fc.property(fc.array(unitDefects, { minLength: 1, maxLength: 5 }), (units) => {
        const defectsByUnit = units.map((codes) => codes.flatMap((code) => defectsOf(code, 1)));
        const inOrder = scoreLot(...defectsByUnit.map((defects) => scoreUnit(...defects)));
        const reversed = scoreLot(
          ...defectsByUnit.map((defects) => scoreUnit(...[...defects].reverse())).reverse(),
        );

        expect(reversed).toEqual(inOrder);
      }),
    );
  });

  it('#1757 TC5 refuses an unknown class', () => {
    expect(() => scoreUnit(...defectsOf('class_c', 1))).toThrow(/"class_c"/);
    expect(() =>
      scoreLot({ measures: [{ code: 'class_c', value: '1' }], grade: null, verdict: 'pass' }),
    ).toThrow(/"class_c"/);
  });

  it('#1757 refuses a lot without a finished unit', () => {
    expect(() => scoreLot()).toThrow('at least one finished unit');
  });
});
