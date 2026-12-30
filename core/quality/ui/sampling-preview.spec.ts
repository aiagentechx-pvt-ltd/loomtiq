import { join } from 'node:path';
import type { SamplingNumbers, SamplingPlan, SamplingTable } from '@loomtiq/contracts';
import { describe, expect, it } from 'vitest';
import { numbersFitPlan, planInForce, previewSample } from './sampling-preview';

/** The pure functions a start uses. A screen may not import them, so the test loads them by path. */
interface ServerSampling {
  planSampleSize: (plan: SamplingPlan, lotSize: number, tableSampleSize?: number) => number;
  raisedSampleSize: (plan: SamplingPlan, lotSize: number, currentSize: number) => number;
  settableSamplingNumbers: {
    apply: (plan: SamplingPlan, own: SamplingNumbers) => SamplingPlan;
    problemsWith: (plan: SamplingPlan, own: SamplingNumbers) => readonly unknown[];
  };
}

const serverSampling = join(__dirname, '../domain/sampling/index.ts');

const planOf = (plan: Partial<SamplingPlan>): SamplingPlan => ({
  method: 'percentage',
  basis: 'units',
  selection: 'systematic',
  flaggedUnitsJoin: true,
  onUnitFail: { action: 'raise', raisedPercentage: '30' },
  ...plan,
});

const table: SamplingTable = {
  code: 'table_a',
  label: 'Table A',
  classCodes: [],
  bands: [
    { lotSizeFrom: 2, lotSizeTo: 15, sampleSize: 3, accept: {}, reject: {} },
    { lotSizeFrom: 16, lotSizeTo: null, sampleSize: 20, accept: {}, reject: {} },
  ],
};

const tablePlan = planOf({ method: 'acceptance_table', tableCode: 'table_a' });

describe('sampling preview', () => {
  it('#2079 TC4 counts as a start does, for every method and lot size', async () => {
    const server: ServerSampling = await import(serverSampling);
    const plans = [
      planOf({ method: 'all' }),
      planOf({ method: 'fixed', fixedCount: 5 }),
      planOf({ percentage: '10', minimum: 4 }),
      planOf({ percentage: '12.5', minimum: 1, maximum: 6 }),
      planOf({ percentage: '10', minimum: 1, onUnitFail: { action: 'all' } }),
      planOf({ percentage: '10', minimum: 1, onUnitFail: { action: 'none' } }),
      tablePlan,
    ];
    for (const plan of plans) {
      for (const lotSize of [2, 3, 15, 16, 40, 333]) {
        const row = lotSize <= 15 ? 3 : 20;
        const size = server.planSampleSize(plan, lotSize, row);
        const sizeAfterFailure = server.raisedSampleSize(plan, lotSize, size);
        expect(previewSample(plan, { samplingTable: table }, lotSize)).toEqual({
          size,
          sizeAfterFailure,
        });
      }
    }
  });

  it('#2079 TC2 puts the numbers of the tenant in place as a start does', async () => {
    const server: ServerSampling = await import(serverSampling);
    const plan = planOf({ percentage: '10', minimum: 4 });
    const own = [
      {},
      { percentage: '15' },
      { minimum: 2, maximum: 9 },
      { raisedPercentage: '50', flaggedUnitsJoin: false },
    ];
    for (const numbers of own) {
      expect(planInForce(plan, numbers)).toEqual(
        server.settableSamplingNumbers.apply(plan, numbers),
      );
    }
  });

  it('#2079 TC2 says that numbers fit a plan exactly when a start takes them', async () => {
    const server: ServerSampling = await import(serverSampling);
    const plans = [
      planOf({ percentage: '10', minimum: 4, maximum: 6 }),
      planOf({ percentage: '10', minimum: 4, onUnitFail: { action: 'none' } }),
      planOf({ method: 'fixed', fixedCount: 5 }),
      planOf({ method: 'all' }),
      tablePlan,
    ];
    const own: SamplingNumbers[] = [
      { percentage: '15' },
      { minimum: 9 },
      { maximum: 3 },
      { minimum: 7, maximum: 9 },
      { fixedCount: 2 },
      { raisedPercentage: '50' },
      { flaggedUnitsJoin: false },
    ];
    for (const plan of plans) {
      for (const numbers of own) {
        const isTaken = server.settableSamplingNumbers.problemsWith(plan, numbers).length === 0;
        expect(numbersFitPlan(plan, numbers)).toBe(isTaken);
      }
    }
  });

  it('#2079 TC4 has no preview for a lot size without a row in the table', () => {
    expect(previewSample(tablePlan, { samplingTable: table }, 1)).toBeNull();
  });
});
