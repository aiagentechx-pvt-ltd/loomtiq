import { describe, expect, it } from 'vitest';
import type { InspectionSample, SamplingPlan } from '@loomtiq/contracts';
import { translate } from '@loomtiq/i18n';
import { sampleProgressLine, sampleSummaryLine } from './sample-summary';

const percentagePlan: SamplingPlan = {
  method: 'percentage',
  basis: 'units',
  selection: 'systematic',
  percentage: '10',
  minimum: 4,
  flaggedUnitsJoin: true,
  onUnitFail: { action: 'raise', raisedPercentage: '30' },
};

const wholeLotPlan: SamplingPlan = {
  method: 'all',
  basis: 'units',
  selection: 'systematic',
  flaggedUnitsJoin: true,
  onUnitFail: { action: 'none' },
};

function sampleOf(plan: SamplingPlan, change: Partial<InspectionSample> = {}): InspectionSample {
  const { method, basis, selection } = plan;
  return {
    method,
    basis,
    selection,
    plan,
    targetSize: 4,
    lotSize: 40,
    unitsInSample: 4,
    unitsFinished: 2,
    piecesChecked: 0,
    raised: false,
    skipped: false,
    lots: [{ lotCode: null, lotSize: 40, targetSize: 4 }],
    ...change,
  };
}

const lineOf = (sample: InspectionSample) =>
  sampleSummaryLine(sample, { unitLabel: 'Unit' }, translate);

describe('the sample in one line', () => {
  it('#2071 TC6 names the size, the numbers of the plan and the raise after a failed unit', () => {
    expect(lineOf(sampleOf(percentagePlan, { raised: true }))).toBe(
      'Sample 4 of 40 · plan: 10 percent, minimum 4 · raised to 30 percent after a failed unit',
    );
  });

  it.each<[string, SamplingPlan, string]>([
    ['every unit', wholeLotPlan, 'plan: all'],
    ['a fixed number', { ...wholeLotPlan, method: 'fixed', fixedCount: 4 }, 'plan: 4 fixed'],
    [
      'a sampling table',
      { ...wholeLotPlan, method: 'acceptance_table', tableCode: 'table_a' },
      'plan: by the sampling table',
    ],
    [
      'a percentage with a maximum',
      { ...percentagePlan, maximum: 9 },
      'plan: 10 percent, minimum 4, maximum 9',
    ],
  ])('#2071 TC6 names a plan of %s', (_name, plan, words) => {
    expect(lineOf(sampleOf(plan))).toBe(`Sample 4 of 40 · ${words}`);
  });

  it('#2071 TC6 names a raise to the whole lot', () => {
    const plan: SamplingPlan = { ...percentagePlan, onUnitFail: { action: 'all' } };
    expect(lineOf(sampleOf(plan, { raised: true, targetSize: 40 }))).toBe(
      'Sample 40 of 40 · plan: 10 percent, minimum 4 · raised to all after a failed unit',
    );
  });

  it('#2071 TC6 counts the units that joined on top of the plan', () => {
    const sample = sampleOf(percentagePlan, { unitsInSample: 5 });
    expect(lineOf(sample)).toContain('Sample 5 of 40');
    expect(sampleProgressLine(sample, translate)).toBe('2 of 5 finished');
  });

  it('#2071 TC6 counts pieces for a plan on pieces', () => {
    const plan: SamplingPlan = {
      ...wholeLotPlan,
      method: 'fixed',
      fixedCount: 50,
      basis: 'pieces',
      selection: 'manual',
    };
    const sample = sampleOf(plan, { targetSize: 50, lotSize: 400, piecesChecked: 20 });
    expect(lineOf(sample)).toBe('Sample 50 of 400 pieces · plan: 50 fixed');
    expect(sampleProgressLine(sample, translate)).toBe('20 of 50 pieces checked');
  });

  it('#2071 TC6 says that a request without handling units has no sample', () => {
    const skipped = sampleOf(percentagePlan, { skipped: true, targetSize: 0, lots: [] });
    expect(lineOf(skipped)).toBe('No sample: this request has no handling units');
  });
});
