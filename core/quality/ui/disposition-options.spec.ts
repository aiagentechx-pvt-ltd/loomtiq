import { describe, expect, it } from 'vitest';
import type { InspectionRun, Score } from '@loomtiq/contracts';
import {
  dispositionChoices,
  dispositionOptions,
  isDecidable,
  optionOutcome,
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

  it('INS-U8 TC1 #2075 TC1 lets every choice but a concession decide', () => {
    expect(dispositionChoices.filter(isDecidable)).toEqual([
      'release',
      'partial',
      'hold',
      'reject',
    ]);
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
      earlierResult: null,
      lotCode: null,
      sampleOrigin: null,
      removal: null,
      piecesChecked: null,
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
      round: 1,
      furtherUnits: null,
      sample: null,
    });
    expect(releaseBlock(null)).toBeNull();
    expect(
      releaseBlock(run([unit(passed)], { ...passed, unitsInspected: 1, rounds: 1 })),
    ).toBeNull();
    expect(releaseBlock(run([unit(passed)], { ...failed, unitsInspected: 1, rounds: 1 }))).toBe(
      'lot_failed',
    );
    expect(releaseBlock(run([unit(failed)], { ...passed, unitsInspected: 1, rounds: 1 }))).toBe(
      'unit_failed',
    );
    expect(releaseBlock(run([unit(failed)], null))).toBe('unit_failed');
  });

  it('#957 TC1 words release, partial release and reject from the lot units, and keeps the reason of the rest', () => {
    const facts = { quantity: '12.5 KG', unitTotal: 40, rejectedCount: 2 };
    const [release, partial, hold, reject] = dispositionOptions;
    if (
      release === undefined ||
      partial === undefined ||
      hold === undefined ||
      reject === undefined
    ) {
      throw new Error('The options are missing');
    }
    expect(optionOutcome(release, facts).key).toBe('quality.disposition.option.release.outcome');
    expect(optionOutcome(partial, facts).values).toMatchObject({ released: 38, rejected: 2 });
    expect(optionOutcome(reject, facts).key).toBe('quality.disposition.option.reject.outcome');
    expect(optionOutcome(hold, facts).key).toBe('quality.disposition.option.hold.effect');
  });

  it('#957 TC4 keeps the general sentence while the lot units are not known', () => {
    const [release] = dispositionOptions;
    if (release === undefined) throw new Error('The options are missing');
    expect(
      optionOutcome(release, { quantity: '12.5 KG', unitTotal: 0, rejectedCount: 0 }).key,
    ).toBe('quality.disposition.option.release.effect');
  });

  it('#957 TC1 uses the singular sentences when one unit is left', () => {
    const [release, partial, , reject] = dispositionOptions;
    if (release === undefined || partial === undefined || reject === undefined) {
      throw new Error('The options are missing');
    }
    const one = { quantity: '1 KG', unitTotal: 1, rejectedCount: 0 };
    expect(optionOutcome(release, one).key).toBe('quality.disposition.option.release.outcome.one');
    expect(optionOutcome(reject, one).key).toBe('quality.disposition.option.reject.outcome.one');
    const twoOfThree = { quantity: '3 KG', unitTotal: 3, rejectedCount: 2 };
    expect(optionOutcome(partial, twoOfThree).key).toBe(
      'quality.disposition.option.partial.outcome.one',
    );
  });
});
