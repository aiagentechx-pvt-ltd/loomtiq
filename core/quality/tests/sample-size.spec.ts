import type { SamplingPlan } from '@loomtiq/contracts';
import {
  planSampleSize,
  raisedSampleSize,
  readSamplingSnapshot,
  samplingSnapshotText,
  type SamplingSnapshot,
} from '../domain';

function planOf(changes: Partial<SamplingPlan>): SamplingPlan {
  return {
    method: 'percentage',
    basis: 'units',
    selection: 'systematic',
    flaggedUnitsJoin: false,
    onUnitFail: { action: 'none' },
    ...changes,
  };
}

describe('sample size of a plan', () => {
  it.each([
    { percentage: '10', lotSize: 40, size: 4 },
    { percentage: '30', lotSize: 40, size: 12 },
    { percentage: '10', lotSize: 41, size: 5 },
    { percentage: '12.5', lotSize: 8, size: 1 },
  ])(
    '#2043 TC1 takes $size units for $percentage percent of $lotSize, rounded up',
    ({ percentage, lotSize, size }) => {
      expect(planSampleSize(planOf({ percentage }), lotSize)).toBe(size);
    },
  );

  it.each([
    { name: 'raises to the minimum', plan: { percentage: '10', minimum: 3 }, lotSize: 20, size: 3 },
    { name: 'cuts to the maximum', plan: { percentage: '50', maximum: 5 }, lotSize: 40, size: 5 },
    { name: 'never exceeds the lot', plan: { percentage: '10', minimum: 9 }, lotSize: 4, size: 4 },
  ])('#2043 TC2 $name', ({ plan, lotSize, size }) => {
    expect(planSampleSize(planOf(plan), lotSize)).toBe(size);
  });

  it('#2043 TC3 cuts a fixed count to the lot', () => {
    expect(planSampleSize(planOf({ method: 'fixed', fixedCount: 3 }), 2)).toBe(2);
  });

  it('#2043 TC3 takes the whole lot for the method all', () => {
    expect(planSampleSize(planOf({ method: 'all' }), 40)).toBe(40);
  });

  it('#2043 TC3 cuts the size of a table row to the lot', () => {
    const plan = planOf({ method: 'acceptance_table', tableCode: 'fabric' });
    expect(planSampleSize(plan, 5, 8)).toBe(5);
  });

  it('#2043 TC3 names the number a plan lacks', () => {
    expect(() => planSampleSize(planOf({ method: 'fixed' }), 5)).toThrow('has no fixedCount');
  });
});

describe('sample size after a failed unit', () => {
  it('#2043 TC4 raises to the raised percentage', () => {
    const plan = planOf({
      percentage: '10',
      minimum: 4,
      onUnitFail: { action: 'raise', raisedPercentage: '30' },
    });
    expect(raisedSampleSize(plan, 40, 4)).toBe(12);
  });

  it('#2043 TC4 takes the whole lot for the action all', () => {
    const plan = planOf({ percentage: '10', onUnitFail: { action: 'all' } });
    expect(raisedSampleSize(plan, 40, 4)).toBe(40);
  });

  it('#2043 TC4 leaves the size as it is for the action none', () => {
    expect(raisedSampleSize(planOf({ percentage: '10' }), 40, 4)).toBe(4);
  });

  it('#2043 TC4 never makes a sample smaller', () => {
    const plan = planOf({
      percentage: '10',
      onUnitFail: { action: 'raise', raisedPercentage: '30' },
    });
    expect(raisedSampleSize(plan, 40, 15)).toBe(15);
  });
});

describe('sampling snapshot', () => {
  const snapshot: SamplingSnapshot = {
    plan: planOf({ percentage: '12.5', minimum: 2 }),
    round: 1,
    furtherUnits: null,
    skipped: false,
    lots: [{ lotCode: null, lotSize: 8, targetSize: 2 }],
    tableRow: null,
  };

  it('#2043 TC10 is written with sorted keys', () => {
    expect(samplingSnapshotText(snapshot)).toBe(
      '{"furtherUnits":null,"lots":[{"lotCode":null,"lotSize":8,"targetSize":2}],' +
        '"plan":{"basis":"units","flaggedUnitsJoin":false,"method":"percentage","minimum":2,' +
        '"onUnitFail":{"action":"none"},"percentage":"12.5","selection":"systematic"},' +
        '"round":1,"skipped":false,"tableRow":null}',
    );
  });

  it('#2043 TC10 is read back unchanged', () => {
    expect(readSamplingSnapshot(samplingSnapshotText(snapshot))).toEqual(snapshot);
  });
});
