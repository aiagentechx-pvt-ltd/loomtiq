import { describe, expect, it } from 'vitest';
import type { InspectionRun } from '@loomtiq/contracts';
import { decisionIntentKey, partialBlock, rejectedStockKeys } from './partial-release';

const score = { verdict: 'fail', grade: null, measures: [] } as const;

function runOf(units: { stockKeyId: string | null; failed: boolean }[]): InspectionRun {
  return {
    inspectionId: '0199b2a0-7c31-7abc-8def-0b0000000001',
    requestId: '0199b2a0-7c31-7abc-8def-010000000001',
    requestVersion: 1,
    requestState: 'awaiting_decision',
    state: 'finished',
    standard: { code: 'standard_a', version: 1, label: 'A', unitLabel: 'Unit', minimumUnits: 1 },
    units: units.map((unit, index) => ({
      inspectionUnitId: `0199b2a0-7c31-7abc-8def-0a000000000${String(index)}`,
      stockKeyId: unit.stockKeyId,
      label: `UNIT-${String(index)}`,
      quantity: null,
      state: 'finished',
      measurements: [],
      defects: [],
      score: unit.failed ? { ...score, measures: [] } : null,
      scoreIsLive: false,
      missingCharacteristics: [],
      earlierResult: null,
      lotCode: null,
      sampleOrigin: null,
      removal: null,
      piecesChecked: null,
    })),
    lotResult: null,
    round: 1,
    furtherUnits: null,
    sample: null,
  };
}

describe('partial release choices', () => {
  it('#958 TC1 locks every failed unit as rejected and lists the ticked ones once, in order', () => {
    const run = runOf([
      { stockKeyId: 'key_b', failed: true },
      { stockKeyId: 'key_a', failed: true },
      { stockKeyId: 'key_c', failed: false },
    ]);
    expect(rejectedStockKeys(run, ['key_c', 'key_a'])).toEqual(['key_a', 'key_b', 'key_c']);
    expect(partialBlock(run)).toBeNull();
  });

  it('#958 TC1 turns Partial release off without results, or when a failed unit has no stock key', () => {
    expect(partialBlock(null)).toBe('no_results');
    expect(partialBlock(runOf([{ stockKeyId: null, failed: true }]))).toBe('unit_without_key');
    expect(partialBlock(runOf([{ stockKeyId: null, failed: false }]))).toBeNull();
  });

  it('#958 TC5 gives a changed choice or a changed set of rejected units its own intent', () => {
    expect(decisionIntentKey('partial', ['key_a'])).toBe(decisionIntentKey('partial', ['key_a']));
    expect(decisionIntentKey('partial', ['key_a'])).not.toBe(
      decisionIntentKey('partial', ['key_a', 'key_b']),
    );
    expect(decisionIntentKey('partial', ['key_a'])).not.toBe(decisionIntentKey('release', []));
  });
});
