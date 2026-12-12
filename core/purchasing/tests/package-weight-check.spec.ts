import fc from 'fast-check';
import { Decimal } from 'decimal.js';
import { checkPackageWeight } from '../domain/package-weight-check';

const tolerance = { overPercent: '2', underPercent: '2' };

function kilograms(value: string) {
  return { value, unit: 'KGM' };
}

function checkAgainst31(measured: string) {
  return checkPackageWeight({
    declared: kilograms('31.0'),
    measured: kilograms(measured),
    tolerance,
  });
}

describe('package weight check', () => {
  it('RCV-T01 TC1 treats a weight exactly on either limit as within', () => {
    expect(checkAgainst31('31.62').result).toBe('within');
    expect(checkAgainst31('30.38').result).toBe('within');
  });

  it('RCV-T01 TC1 flags a weight one step past a limit', () => {
    expect(checkAgainst31('31.620001').result).toBe('over');
    expect(checkAgainst31('30.379999').result).toBe('under');
  });

  it('RCV-T01 TC1 gives the exact difference and its percent', () => {
    expect(checkAgainst31('30.2')).toEqual({
      result: 'under',
      difference: '-0.8',
      differencePercent: '-2.6',
    });
    expect(checkAgainst31('31')).toEqual({
      result: 'within',
      difference: '0',
      differencePercent: '0.0',
    });
  });

  it('RCV-T01 TC2 agrees with a high-precision reference for any weights and tolerance', () => {
    const weight = fc
      .integer({ min: 1, max: 99_999_999 })
      .map((n) => `${Math.floor(n / 1000)}.${String(n % 1000).padStart(3, '0')}`);
    const percent = fc
      .integer({ min: 0, max: 100_000 })
      .map((n) => `${Math.floor(n / 1000)}.${String(n % 1000).padStart(3, '0')}`);
    const cases = fc.record({
      declared: weight,
      measured: weight,
      overPercent: percent,
      underPercent: percent,
    });
    fc.assert(
      fc.property(cases, ({ declared, measured, overPercent, underPercent }) => {
        const reference = new Decimal(declared);
        const upper = reference.times(new Decimal(1).plus(new Decimal(overPercent).div(100)));
        const lower = reference.times(new Decimal(1).minus(new Decimal(underPercent).div(100)));
        const actual = new Decimal(measured);
        let expected = 'within';
        if (actual.gt(upper)) {
          expected = 'over';
        } else if (actual.lt(lower)) {
          expected = 'under';
        }
        const check = checkPackageWeight({
          declared: kilograms(declared),
          measured: kilograms(measured),
          tolerance: { overPercent, underPercent },
        });
        expect(check.result).toBe(expected);
        expect(check.difference).toBe(actual.minus(reference).toFixed());
      }),
    );
  });

  it('RCV-T01 TC3 does not check a package with no declared weight', () => {
    expect(checkPackageWeight({ declared: null, measured: kilograms('31'), tolerance })).toEqual({
      result: 'not_checked',
      difference: null,
      differencePercent: null,
    });
  });

  it('RCV-T01 TC3 does not check when the edition gives no tolerance', () => {
    expect(
      checkPackageWeight({ declared: kilograms('31'), measured: kilograms('40'), tolerance: null }),
    ).toEqual({ result: 'not_checked', difference: null, differencePercent: null });
  });

  it('RCV-T01 TC3 does not check a package declared at zero weight', () => {
    expect(
      checkPackageWeight({ declared: kilograms('0'), measured: kilograms('1'), tolerance }).result,
    ).toBe('not_checked');
  });

  it('RCV-T01 TC3 names both units when they differ', () => {
    expect(() =>
      checkPackageWeight({
        declared: kilograms('31'),
        measured: { value: '31000', unit: 'GRM' },
        tolerance,
      }),
    ).toThrow(/"KGM".*"GRM"/);
  });
});
