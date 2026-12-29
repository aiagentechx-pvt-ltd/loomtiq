import { eq } from 'drizzle-orm';
import { inspectionErrors, type SamplingPlan } from '@loomtiq/contracts';
import { uuidv7 } from '@loomtiq/db';
import { asUser } from '@loomtiq/testing';
import { inspectionRequest } from '../../infra/schema';
import { create, database, requestBody } from './request-fixtures';
import {
  clerk,
  createLotsRequest,
  portsWithPlan,
  resetForSampling,
  sampleRowsOf,
  snapshotOf,
  startBody,
  startWith,
  storedInspection,
  tenPercentPlan,
} from './start-sample-fixtures';

describe('the sample an inspection starts with', () => {
  beforeEach(resetForSampling);

  async function startOnLots(
    plan: SamplingPlan | null,
    lots: Parameters<typeof createLotsRequest>[0],
  ): Promise<string> {
    const requestId = await createLotsRequest(lots);
    await startWith(portsWithPlan(plan), startBody(requestId));
    return requestId;
  }

  it('#2049 TC1 is none for a standard with no plan', async () => {
    const requestId = await startOnLots(null, [{ lotCode: 'LOT-A', unitCount: 5 }]);
    expect(await sampleRowsOf(requestId)).toEqual([]);
    expect(await storedInspection(requestId)).toMatchObject({ samplingSnapshot: null });
  });

  it('#2049 TC2 holds ten percent of the units, the same distance apart', async () => {
    const requestId = await startOnLots(tenPercentPlan, [{ lotCode: 'LOT-A', unitCount: 40 }]);
    const rows = await sampleRowsOf(requestId);
    expect(rows).toHaveLength(4);
    expect(
      rows.every(
        ({ entry, origin, lotCode }) =>
          entry === 'joined' && origin === 'plan' && lotCode === 'LOT-A',
      ),
    ).toBe(true);
    const first = rows[0]?.position ?? 0;
    expect(rows.map((row) => row.position)).toEqual([first, first + 10, first + 20, first + 30]);
    expect(await snapshotOf(requestId)).toEqual({
      plan: tenPercentPlan,
      round: 1,
      furtherUnits: null,
      skipped: false,
      lots: [{ lotCode: 'LOT-A', lotSize: 40, targetSize: 4 }],
      tableRow: null,
    });
  });

  it('#2049 TC3 is stored once when the start is sent again', async () => {
    const requestId = await createLotsRequest([{ lotCode: 'LOT-A', unitCount: 40 }]);
    const body = startBody(requestId);
    const first = await startWith(portsWithPlan(tenPercentPlan), body);
    const rows = await sampleRowsOf(requestId);
    const second = await startWith(portsWithPlan(tenPercentPlan), body);
    expect(second.data).toEqual(first.data);
    expect(await sampleRowsOf(requestId)).toEqual(rows);
  });

  it('#2049 TC4 is worked out for each lot of the request', async () => {
    const requestId = await startOnLots(tenPercentPlan, [
      { lotCode: 'LOT-A', unitCount: 20 },
      { lotCode: 'LOT-B', unitCount: 20 },
    ]);
    const rows = await sampleRowsOf(requestId);
    expect(rows.map((row) => row.lotCode)).toEqual([
      ...Array.from({ length: 4 }, () => 'LOT-A'),
      ...Array.from({ length: 4 }, () => 'LOT-B'),
    ]);
    expect(rows.every((row) => row.label.startsWith(`${row.lotCode}-`))).toBe(true);
    expect((await snapshotOf(requestId)).lots).toEqual([
      { lotCode: 'LOT-A', lotSize: 20, targetSize: 4 },
      { lotCode: 'LOT-B', lotSize: 20, targetSize: 4 },
    ]);
  });

  it('#2049 TC4 puts units that state no lot in one group', async () => {
    const requestId = await startOnLots(tenPercentPlan, [{ unitCount: 10 }]);
    expect((await snapshotOf(requestId)).lots).toEqual([
      { lotCode: null, lotSize: 10, targetSize: 4 },
    ]);
    expect(await sampleRowsOf(requestId)).toHaveLength(4);
  });

  it('#2049 TC5 has a size but no units when the inspector picks', async () => {
    const plan: SamplingPlan = { ...tenPercentPlan, selection: 'manual' };
    const requestId = await startOnLots(plan, [{ lotCode: 'LOT-A', unitCount: 40 }]);
    expect(await sampleRowsOf(requestId)).toEqual([]);
    expect((await snapshotOf(requestId)).lots).toEqual([
      { lotCode: 'LOT-A', lotSize: 40, targetSize: 4 },
    ]);
  });

  it('#2049 TC6 is skipped for a request with no handling units', async () => {
    const { data: created } = await create(clerk(), requestBody({ stockKeyId: uuidv7() }));
    await startWith(portsWithPlan(tenPercentPlan), startBody(created.requestId));
    expect(await sampleRowsOf(created.requestId)).toEqual([]);
    expect(await snapshotOf(created.requestId)).toMatchObject({ skipped: true, lots: [] });
  });

  it('#2049 TC7 follows the numbers the tenant set', async () => {
    const requestId = await createLotsRequest([{ lotCode: 'LOT-A', unitCount: 40 }]);
    const tenantSampling = () => Promise.resolve({ percentage: '30' });
    await startWith(portsWithPlan(tenPercentPlan, { tenantSampling }), startBody(requestId));
    expect(await sampleRowsOf(requestId)).toHaveLength(12);
    expect((await snapshotOf(requestId)).plan).toEqual({ ...tenPercentPlan, percentage: '30' });
  });

  it('#2049 TC7 refuses the start when the numbers no longer fit the plan', async () => {
    const requestId = await createLotsRequest([{ lotCode: 'LOT-A', unitCount: 40 }]);
    const tenantSampling = () => Promise.resolve({ maximum: 3 });
    await expect(
      startWith(portsWithPlan(tenPercentPlan, { tenantSampling }), startBody(requestId)),
    ).rejects.toMatchObject({
      code: 'WRITE-001',
      fields: [
        {
          field: 'standardCode',
          message: `${inspectionErrors.limitsDoNotFit.message} maximum: The maximum 3 is below the minimum 4.`,
        },
      ],
    });
    expect(await storedInspection(requestId)).toBeUndefined();
  });

  it.each([
    { name: 'every unit for the method all', numbers: { method: 'all' as const }, joined: 5 },
    {
      name: 'the fixed count',
      numbers: { method: 'fixed' as const, fixedCount: 3 },
      joined: 3,
    },
    {
      name: 'every unit when the fixed count is above the lot',
      numbers: { method: 'fixed' as const, fixedCount: 9 },
      joined: 5,
    },
  ])('#2049 TC8 holds $name', async ({ numbers, joined }) => {
    const plan: SamplingPlan = {
      basis: 'units',
      selection: 'random',
      flaggedUnitsJoin: false,
      onUnitFail: { action: 'none' },
      ...numbers,
    };
    const requestId = await startOnLots(plan, [{ lotCode: 'LOT-A', unitCount: 5 }]);
    const rows = await sampleRowsOf(requestId);
    expect(rows).toHaveLength(joined);
    expect(rows.every((row) => row.origin === 'plan')).toBe(true);
  });

  it.each([
    {
      named: 'acceptance_table',
      plan: { method: 'acceptance_table' as const, basis: 'units' as const, tableCode: 'table_a' },
    },
    { named: 'pieces', plan: { method: 'all' as const, basis: 'pieces' as const } },
  ])('#2049 TC9 cannot follow a plan with $named yet', async ({ named, plan }) => {
    const requestId = await createLotsRequest([{ lotCode: 'LOT-A', unitCount: 5 }]);
    const ports = portsWithPlan({
      selection: 'manual',
      flaggedUnitsJoin: false,
      onUnitFail: { action: 'none' },
      ...plan,
    });
    await expect(startWith(ports, startBody(requestId))).rejects.toThrow(named);
    expect(await storedInspection(requestId)).toBeUndefined();
  });

  it('#2049 TC10 is not stored for a stale request or one that is not ready', async () => {
    const requestId = await createLotsRequest([{ lotCode: 'LOT-A', unitCount: 40 }]);
    const ports = portsWithPlan(tenPercentPlan);
    await expect(
      startWith(ports, startBody(requestId, { expectedRequestVersion: 7 })),
    ).rejects.toMatchObject({ code: 'WRITE-003' });
    await asUser(database, clerk(), (tx) =>
      tx
        .update(inspectionRequest)
        .set({ state: 'requested' })
        .where(eq(inspectionRequest.id, requestId)),
    );
    await expect(startWith(ports, startBody(requestId))).rejects.toMatchObject({
      fields: [{ field: 'requestId', message: inspectionErrors.requestNotReady.message }],
    });
    expect(await sampleRowsOf(requestId)).toEqual([]);
  });
});
