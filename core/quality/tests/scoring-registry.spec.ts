import fc from 'fast-check';
import { z } from 'zod';
import {
  DuplicateScoringMethodError,
  UnknownScoringMethodError,
  createScoringRegistry,
  type ScoreResult,
  type ScoreUnitInput,
  type ScoringMethod,
  type UnitDefect,
} from '../domain';

const emptyParameters = z.object({});

function countBySeverity(input: ScoreUnitInput): ScoreResult {
  const counts = new Map<string, number>();
  for (const defect of input.defects) {
    counts.set(defect.severityClassCode, (counts.get(defect.severityClassCode) ?? 0) + 1);
  }
  const measures = [...counts.entries()]
    .sort(([first], [second]) => (first < second ? -1 : 1))
    .map(([code, count]) => ({ code, value: String(count) }));
  return { measures, grade: null, verdict: measures.length === 0 ? 'pass' : 'fail' };
}

function fakeMethod(key: string): ScoringMethod {
  return {
    key,
    version: 1,
    parametersSchema: emptyParameters,
    scoreUnit: countBySeverity,
    scoreLot: () => ({ measures: [], grade: null, verdict: 'pass' }),
  };
}

const defectArbitrary = fc.record<UnitDefect>({
  defectCode: fc.constantFrom('defect_a', 'defect_b'),
  severityClassCode: fc.constantFrom('class_a', 'class_b', 'class_c'),
  zoneCode: fc.constantFrom('zone_a', null),
});

describe('scoring registry', () => {
  it('#943 TC1 refuses a second method with the same key and names the key', () => {
    const registry = createScoringRegistry();
    registry.register(fakeMethod('method_a'));
    expect(() => registry.register(fakeMethod('method_a'))).toThrow(DuplicateScoringMethodError);
    expect(() => registry.register(fakeMethod('method_a'))).toThrow(/method_a/);
  });

  it('#1387 TC16 a new registry already holds characteristic_limits, and refuses its key a second time', () => {
    const registry = createScoringRegistry();
    const registerAgain = () => registry.register(fakeMethod('characteristic_limits'));

    expect(registry.get('characteristic_limits').version).toBe(1);
    expect(registerAgain).toThrow(DuplicateScoringMethodError);
    expect(registerAgain).toThrow(/characteristic_limits/);
  });

  it('#1757 a new registry already holds acceptance_count', () => {
    expect(createScoringRegistry().get('acceptance_count').version).toBe(1);
  });

  it('#943 TC2 names the key of a method that is not registered', () => {
    const registry = createScoringRegistry();
    registry.register(fakeMethod('method_a'));
    expect(registry.get('method_a').key).toBe('method_a');
    expect(() => registry.get('method_b')).toThrow(UnknownScoringMethodError);
    expect(() => registry.get('method_b')).toThrow(/method_b/);
  });

  it('#943 TC3 scores the same defects to the same result, whatever their order', () => {
    const method = fakeMethod('method_a');
    fc.assert(
      fc.property(fc.array(defectArbitrary), (defects) => {
        const input = { parameters: {}, measurements: [], defects };
        const reordered = { ...input, defects: [...defects].reverse() };
        expect(method.scoreUnit(input)).toEqual(method.scoreUnit(input));
        expect(method.scoreUnit(reordered)).toEqual(method.scoreUnit(input));
      }),
    );
  });
});
