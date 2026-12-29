import type { ReceivingFinding, SamplingNumbers, SamplingPlan } from '@loomtiq/contracts';
import {
  createLotsRequest,
  portsWithPlan,
  resetForSampling,
  sampleRowsOf,
  snapshotOf,
  startBody,
  startWith,
  tenPercentPlan,
  unitCode,
} from './start-sample-fixtures';

function findingOf(packageCode: string): ReceivingFinding {
  return {
    packageCode,
    packageLabel: packageCode,
    kind: 'gross_weight',
    declared: { value: '25', unit: 'KGM' },
    measured: { value: '26', unit: 'KGM' },
    difference: { value: '1', unit: 'KGM' },
    differencePercent: '4.0',
    tolerance: { overPercent: '2.0', underPercent: '2.0' },
    result: 'over',
    reason: { code: 'moisture', label: 'Moisture' },
  };
}

const flaggedJoinPlan: SamplingPlan = { ...tenPercentPlan, flaggedUnitsJoin: true };
const oneLot = [{ lotCode: 'LOT-A', unitCount: 40 }];

describe('the units receiving flagged, when an inspection starts', () => {
  beforeEach(resetForSampling);

  /** Starts on a new request while receiving has findings for these packages. */
  async function startWithFindings(start: {
    plan: SamplingPlan;
    flaggedCodes: readonly string[];
    lots?: Parameters<typeof createLotsRequest>[0];
    request?: Parameters<typeof createLotsRequest>[1];
    numbers?: SamplingNumbers;
  }) {
    const requestId = await createLotsRequest(start.lots ?? oneLot, start.request);
    const receivingFindings = vi.fn(() => Promise.resolve(start.flaggedCodes.map(findingOf)));
    const tenantSampling = () => Promise.resolve(start.numbers ?? {});
    const ports = portsWithPlan(start.plan, { receivingFindings, tenantSampling });
    await startWith(ports, startBody(requestId));
    const rows = await sampleRowsOf(requestId);
    const labelsOf = (origin: string) =>
      rows.filter((row) => row.origin === origin).map((row) => row.label);
    return { requestId, receivingFindings, planned: labelsOf('plan'), flagged: labelsOf('flag') };
  }

  const twoOfLotA = [unitCode('LOT-A', 5), unitCode('LOT-A', 17)];

  it('#2050 TC1 are not asked for while the switch of the plan is off', async () => {
    const { receivingFindings, planned, flagged } = await startWithFindings({
      plan: tenPercentPlan,
      flaggedCodes: twoOfLotA,
    });
    expect(receivingFindings).not.toHaveBeenCalled();
    expect(planned).toHaveLength(4);
    expect(flagged).toEqual([]);
  });

  it('#2050 TC2 TC6 join by their package code, on top of the count of the plan', async () => {
    const { planned, flagged } = await startWithFindings({
      plan: flaggedJoinPlan,
      flaggedCodes: twoOfLotA,
    });
    expect(flagged).toEqual(twoOfLotA);
    expect(planned).toHaveLength(4);
    expect(planned).not.toEqual(expect.arrayContaining(twoOfLotA));
  });

  it('#2050 TC3 leave each lot its own count', async () => {
    const flaggedCode = unitCode('LOT-B', 3);
    const { requestId, planned, flagged } = await startWithFindings({
      plan: flaggedJoinPlan,
      flaggedCodes: [flaggedCode],
      lots: [
        { lotCode: 'LOT-A', unitCount: 20 },
        { lotCode: 'LOT-B', unitCount: 20 },
      ],
    });
    expect(flagged).toEqual([flaggedCode]);
    expect(planned.filter((label) => label.startsWith('LOT-A'))).toHaveLength(4);
    expect(planned.filter((label) => label.startsWith('LOT-B'))).toHaveLength(4);
    expect(planned).not.toContain(flaggedCode);
    expect((await snapshotOf(requestId)).lots.map((lot) => lot.targetSize)).toEqual([4, 4]);
  });

  it('#2050 TC4 are none for a request with no source line', async () => {
    const { receivingFindings, planned, flagged } = await startWithFindings({
      plan: flaggedJoinPlan,
      flaggedCodes: twoOfLotA,
      request: { source: 'manual', sourceDocument: null, kind: 'ad_hoc' },
    });
    expect(receivingFindings).not.toHaveBeenCalled();
    expect(planned).toHaveLength(4);
    expect(flagged).toEqual([]);
  });

  it('#2050 TC4 are none for a host without findings', async () => {
    const requestId = await createLotsRequest(oneLot);
    await startWith(portsWithPlan(flaggedJoinPlan), startBody(requestId));
    expect((await sampleRowsOf(requestId)).map((row) => row.origin)).toEqual([
      'plan',
      'plan',
      'plan',
      'plan',
    ]);
  });

  it('#2050 TC5 leave out a package that is no unit of the request', async () => {
    const { planned, flagged } = await startWithFindings({
      plan: flaggedJoinPlan,
      flaggedCodes: ['PKG-ELSEWHERE'],
    });
    expect(planned).toHaveLength(4);
    expect(flagged).toEqual([]);
  });

  it('#2050 TC7 follow the switch the tenant set', async () => {
    const turnedOn = await startWithFindings({
      plan: tenPercentPlan,
      flaggedCodes: twoOfLotA,
      numbers: { flaggedUnitsJoin: true },
    });
    expect(turnedOn.flagged).toEqual(twoOfLotA);
  });

  it('#2050 TC7 stay out when the tenant turned the switch off', async () => {
    const turnedOff = await startWithFindings({
      plan: flaggedJoinPlan,
      flaggedCodes: twoOfLotA,
      numbers: { flaggedUnitsJoin: false },
    });
    expect(turnedOff.flagged).toEqual([]);
  });

  it('#2050 TC8 join also when the inspector picks the rest', async () => {
    const { planned, flagged } = await startWithFindings({
      plan: { ...flaggedJoinPlan, selection: 'manual' },
      flaggedCodes: twoOfLotA,
    });
    expect(planned).toEqual([]);
    expect(flagged).toEqual(twoOfLotA);
  });

  it('#2050 TC9 are stored once, by the plan, when the plan takes every unit', async () => {
    const { planned, flagged } = await startWithFindings({
      plan: {
        method: 'all',
        basis: 'units',
        selection: 'systematic',
        flaggedUnitsJoin: true,
        onUnitFail: { action: 'none' },
      },
      flaggedCodes: twoOfLotA,
    });
    expect(planned).toHaveLength(40);
    expect(flagged).toEqual([]);
  });
});
