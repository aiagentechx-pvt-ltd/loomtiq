import { ZodError } from 'zod';
import { describe, expect, it, vi } from 'vitest';
import { gateCommandErrors, gateReadPaths, recordGateInSchema } from '@loomtiq/contracts';
import { createGateSample, gateSampleIds } from './gate-sample';
import { httpGateApi } from './http-gate-api';
import { MemoryGateApi } from './memory-gate-api';

const commandId = '0199b2a0-7c31-7abc-8def-000000000080';
const businessDate = '2026-12-01';

function reply(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status });
}

describe('http gate api', () => {
  it('PICK-08 TC9 sends pageSize and pageToken and parses nextPageToken', async () => {
    const fetchImpl = vi.fn<typeof fetch>();
    fetchImpl.mockResolvedValueOnce(
      reply({ ['data']: { rows: [], nextPageToken: 'after-this', total: 0 } }),
    );
    fetchImpl.mockResolvedValueOnce(
      reply({ ['data']: { rows: [], nextPageToken: null, total: 0 } }),
    );
    fetchImpl.mockResolvedValueOnce(
      reply({ ['data']: { rows: [], nextPageToken: null, total: 0 } }),
    );
    const api = httpGateApi(fetchImpl);

    const first = await api.onSite({ pageSize: 25 });
    const second = await api.onSite({ pageSize: 25, pageToken: first.nextPageToken ?? undefined });
    await api.onSite();

    expect(first.nextPageToken).toBe('after-this');
    expect(second.nextPageToken).toBeNull();
    expect(fetchImpl.mock.calls[0]?.[0]).toBe(`${gateReadPaths.onSite}?pageSize=25`);
    expect(fetchImpl.mock.calls[1]?.[0]).toBe(
      `${gateReadPaths.onSite}?pageSize=25&pageToken=after-this`,
    );
    expect(fetchImpl.mock.calls[2]?.[0]).toBe(gateReadPaths.onSite);
  });

  it('#745 TC5 the client throws when the page has no total', async () => {
    const fetchImpl = vi.fn<typeof fetch>();
    fetchImpl.mockResolvedValueOnce(reply({ ['data']: { rows: [], nextPageToken: null } }));

    await expect(httpGateApi(fetchImpl).onSite()).rejects.toBeInstanceOf(ZodError);
  });

  it('reads on-site visits and one visit from the contract paths', async () => {
    const sample = createGateSample();
    const memory = new MemoryGateApi({ withSampleVisit: true });
    const onSite = await memory.onSite();
    const visit = await memory.visit(sample.visit.id);

    const fetchImpl = vi.fn<typeof fetch>();
    fetchImpl.mockResolvedValueOnce(reply({ ['data']: onSite }));
    fetchImpl.mockResolvedValueOnce(reply({ ['data']: visit }));

    const api = httpGateApi(fetchImpl);
    expect((await api.onSite()).rows).toHaveLength(1);
    expect((await api.visit(sample.visit.id))?.vehicleRef).toBe('TRK-4471');
    expect(fetchImpl.mock.calls[0]?.[0]).toBe(gateReadPaths.onSite);
    expect(fetchImpl.mock.calls[1]?.[0]).toBe(
      gateReadPaths.visit.replace('{gateVisitId}', sample.visit.id),
    );
  });

  it('posts gate-in and gate-out, and maps a refusal', async () => {
    const sample = createGateSample();
    const fetchImpl = vi.fn<typeof fetch>();
    fetchImpl.mockResolvedValueOnce(
      reply({
        ['data']: {
          commandId,
          gateVisitId: gateSampleIds.visit,
          gateInAt: '2026-12-01T07:00:00.000Z',
          gateOutAt: null,
        },
      }),
    );
    fetchImpl.mockResolvedValueOnce(
      reply(
        {
          code: gateCommandErrors.expectedReceiptOnSite.code,
          message: gateCommandErrors.expectedReceiptOnSite.message,
        },
        422,
      ),
    );
    fetchImpl.mockResolvedValueOnce(
      reply({
        ['data']: {
          commandId: '0199b2a0-7c31-7abc-8def-000000000081',
          gateVisitId: gateSampleIds.visit,
          gateInAt: '2026-12-01T07:00:00.000Z',
          gateOutAt: '2026-12-01T09:00:00.000Z',
        },
      }),
    );

    const api = httpGateApi(fetchImpl);
    const gated = await api.recordGateIn(
      recordGateInSchema.parse({
        commandId,
        businessDate,
        vehicleRef: 'TRK-1',
        driverName: 'Driver',
        expectedReceiptIds: [sample.choice.expectedReceiptId],
      }),
    );
    expect(gated.ok).toBe(true);
    expect(fetchImpl.mock.calls[0]?.[0]).toBe('/v1/gate/visits');

    const refused = await api.recordGateIn(
      recordGateInSchema.parse({
        commandId: '0199b2a0-7c31-7abc-8def-000000000082',
        businessDate,
        vehicleRef: 'TRK-2',
        driverName: 'Driver',
        expectedReceiptIds: [sample.choice.expectedReceiptId],
      }),
    );
    expect(refused).toEqual({
      ok: false,
      failure: {
        code: gateCommandErrors.expectedReceiptOnSite.code,
        message: gateCommandErrors.expectedReceiptOnSite.message,
      },
    });

    const out = await api.recordGateOut({
      commandId: '0199b2a0-7c31-7abc-8def-000000000081',
      businessDate,
      gateVisitId: gateSampleIds.visit,
    });
    expect(out.ok).toBe(true);
    expect(fetchImpl.mock.calls[2]?.[0]).toBe(`/v1/gate/visits/${gateSampleIds.visit}/gate-out`);
  });

  it('#727 TC9 sends the details in the gate-in body and parses them on the visit', async () => {
    const sample = createGateSample();
    const command = recordGateInSchema.parse({
      commandId,
      businessDate,
      vehicleRef: 'TRK-3',
      driverName: 'Driver',
      expectedReceiptIds: [sample.choice.expectedReceiptId],
      details: {
        sealRef: 'SL-220931',
        grossWeight: { value: '14820', unit: 'KGM' },
        invoiceGrossWeight: { value: '14760', unit: 'KGM' },
      },
    });
    // The server stores a weight as numeric(20, 6) and reads it back with six decimals.
    const stored = {
      ...sample.visit,
      details: {
        sealRef: 'SL-220931',
        grossWeight: { value: '14820.000000', unit: 'KGM' },
        invoiceGrossWeight: { value: '14760.000000', unit: 'KGM' },
      },
    };
    const fetchImpl = vi.fn<typeof fetch>();
    fetchImpl.mockResolvedValueOnce(
      reply({
        ['data']: {
          commandId,
          gateVisitId: gateSampleIds.visit,
          gateInAt: '2026-12-01T07:00:00.000Z',
          gateOutAt: null,
        },
      }),
    );
    fetchImpl.mockResolvedValueOnce(reply({ ['data']: stored }));

    const api = httpGateApi(fetchImpl);
    await api.recordGateIn(command);
    const visit = await api.visit(gateSampleIds.visit);

    const body: unknown = JSON.parse(String(fetchImpl.mock.calls[0]?.[1]?.body));
    expect(body).toMatchObject({
      details: { sealRef: 'SL-220931', grossWeight: { value: '14820', unit: 'KGM' } },
    });
    expect(visit?.details).toMatchObject({
      sealRef: 'SL-220931',
      invoiceGrossWeight: { value: '14760.000000', unit: 'KGM' },
    });
  });

  it('#728 TC6 sends the checks and photo ids in the gate-in body and parses them on the visit', async () => {
    const sample = createGateSample();
    const checks = [
      { key: 'seal_intact', passed: true },
      { key: 'driver_ready', passed: false },
    ];
    const photoFileIds = [gateSampleIds.guard];
    const command = recordGateInSchema.parse({
      commandId,
      businessDate,
      vehicleRef: 'TRK-3',
      driverName: 'Driver',
      expectedReceiptIds: [sample.choice.expectedReceiptId],
      details: { checks, photoFileIds },
    });
    const fetchImpl = vi.fn<typeof fetch>();
    fetchImpl.mockResolvedValueOnce(
      reply({
        ['data']: {
          commandId,
          gateVisitId: gateSampleIds.visit,
          gateInAt: '2026-12-01T07:00:00.000Z',
          gateOutAt: null,
        },
      }),
    );
    fetchImpl.mockResolvedValueOnce(
      reply({ ['data']: { ...sample.visit, details: { checks, photoFileIds } } }),
    );

    const api = httpGateApi(fetchImpl);
    await api.recordGateIn(command);
    const visit = await api.visit(gateSampleIds.visit);

    const body: unknown = JSON.parse(String(fetchImpl.mock.calls[0]?.[1]?.body));
    expect(body).toMatchObject({ details: { checks, photoFileIds } });
    expect(visit?.details).toMatchObject({ checks, photoFileIds });
  });
});
