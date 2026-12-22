import { describe, expect, it } from 'vitest';
import type { InspectionRun, Score } from '@loomtiq/contracts';
import {
  dispositionChoices,
  dispositionOptions,
  isDecidable,
  releaseBlock,
} from './disposition-options';

describe('disposition options', () => {
  it('INS-U8 TC1 lists the five choices in the order of the mockup', () => {
    expect(dispositionOptions.map((option) => option.choice)).toEqual([
      'release',
      'partial',
      'hold',
      'reject',
      'concession',
    ]);
    expect(dispositionOptions.map((option) => option.choice)).toEqual([...dispositionChoices]);
  });

  it('INS-U8 TC1 lets release, partial release and reject decide', () => {
    expect(dispositionChoices.filter(isDecidable)).toEqual(['release', 'partial', 'reject']);
  });

  it('#957 TC3 blocks release for a failed lot, then for a failed unit, and not otherwise', () => {
    const passed: Score = { verdict: 'pass', grade: null, measures: [] };
    const failed: Score = { verdict: 'fail', grade: null, measures: [] };
    const unit = (score: Score): InspectionRun['units'][number] => ({
      inspectionUnitId: '0199b2a0-7c31-7abc-8def-0a0000000001',
      stockKeyId: '0199b2a0-7c31-7abc-8def-0c0000000001',
      label: 'UNIT-1',
      quantity: null,
      state: 'finished',
      measurements: [],
      defects: [],
      score,
      scoreIsLive: false,
      missingCharacteristics: [],
    });
    const run = (
      units: InspectionRun['units'],
      lotResult: InspectionRun['lotResult'],
    ): InspectionRun => ({
      inspectionId: '0199b2a0-7c31-7abc-8def-0b0000000001',
      requestId: '0199b2a0-7c31-7abc-8def-010000000001',
      requestVersion: 1,
      requestState: 'awaiting_decision',
      state: 'finished',
      standard: {
        code: 'standard_a',
        version: 1,
        label: 'Standard A',
        unitLabel: 'Unit',
        minimumUnits: 1,
      },
      units,
      lotResult,
    });
    expect(releaseBlock(null)).toBeNull();
    expect(releaseBlock(run([unit(passed)], { ...passed, unitsInspected: 1 }))).toBeNull();
    expect(releaseBlock(run([unit(passed)], { ...failed, unitsInspected: 1 }))).toBe('lot_failed');
    expect(releaseBlock(run([unit(failed)], { ...passed, unitsInspected: 1 }))).toBe('unit_failed');
    expect(releaseBlock(run([unit(failed)], null))).toBe('unit_failed');
  });
});
