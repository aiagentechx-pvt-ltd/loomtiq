import { describe, expect, it } from 'vitest';
import { recordGateInSchema } from '@loomtiq/contracts';
import { createGateSample, gateSampleIds } from './gate-sample';
import { MemoryGateApi } from './memory-gate-api';

const commandId = '0199b2a0-7c31-7abc-8def-000000000090';

function gateIn(sealRef: string | null, details: object = {}) {
  return recordGateInSchema.parse({
    commandId,
    businessDate: '2026-12-01',
    vehicleRef: 'TRK-1',
    driverName: 'Driver',
    expectedReceiptIds: [createGateSample().choice.expectedReceiptId],
    details: { sealRef, grossWeight: { value: '14820', unit: 'KGM' }, ...details },
  });
}

describe('memory gate api', () => {
  it('#745 TC4 the total counts every visit on site, whatever the page size', async () => {
    const sample = createGateSample();
    const second = { ...sample.choice, expectedReceiptId: gateSampleIds.expectedReceiptOther };
    const api = new MemoryGateApi({ withSampleVisit: true, choices: [sample.choice, second] });
    await api.recordGateIn({ ...gateIn(null), expectedReceiptIds: [second.expectedReceiptId] });

    const page = await api.onSite({ pageSize: 1 });

    expect(page.rows).toHaveLength(1);
    expect(page.total).toBe(2);
  });

  it('#727 TC10 stores the details and replays the same id and payload', async () => {
    const api = new MemoryGateApi();
    const first = await api.recordGateIn(gateIn('SL-220931'));
    const replay = await api.recordGateIn(gateIn('SL-220931'));

    expect(replay).toEqual(first);
    const { rows } = await api.onSite();
    expect(rows).toHaveLength(1);
    expect(rows[0]?.details).toMatchObject({
      sealRef: 'SL-220931',
      invoiceRef: null,
      grossWeight: { value: '14820.000000', unit: 'KGM' },
    });
  });

  it('#727 TC10 refuses the same id with another seal as idempotency_conflict', async () => {
    const api = new MemoryGateApi();
    await api.recordGateIn(gateIn('SL-220931'));
    const refused = await api.recordGateIn(gateIn('SL-1'));

    expect(refused).toMatchObject({ ok: false, failure: { code: 'idempotency_conflict' } });
  });

  it('#728 TC6 stores the checks and photo ids, and refuses the same id with other checks', async () => {
    const api = new MemoryGateApi();
    const checks = [{ key: 'seal_intact', passed: true }];
    const photoFileIds = [gateSampleIds.guard];
    await api.recordGateIn(gateIn(null, { checks, photoFileIds }));

    const { rows } = await api.onSite();
    expect(rows[0]?.details).toMatchObject({ checks, photoFileIds });
    const other = gateIn(null, { checks: [{ key: 'seal_intact', passed: false }], photoFileIds });
    expect(await api.recordGateIn(other)).toMatchObject({
      ok: false,
      failure: { code: 'idempotency_conflict' },
    });
    expect(await api.recordGateIn(gateIn(null, { checks, photoFileIds }))).toMatchObject({
      ok: true,
    });
  });
});
