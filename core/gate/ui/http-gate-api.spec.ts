import { describe, expect, it, vi } from 'vitest';
import { gateCommandErrors, gateReadPaths } from '@loomtiq/contracts';
import { createGateSample, gateSampleIds } from './gate-sample';
import { httpGateApi } from './http-gate-api';
import { MemoryGateApi } from './memory-gate-api';

const commandId = '0199b2a0-7c31-7abc-8def-000000000080';
const businessDate = '2026-12-01';

function reply(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status });
}

describe('http gate api', () => {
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
    const gated = await api.recordGateIn({
      commandId,
      businessDate,
      vehicleRef: 'TRK-1',
      driverName: 'Driver',
      expectedReceiptIds: [sample.choice.expectedReceiptId],
    });
    expect(gated.ok).toBe(true);
    expect(fetchImpl.mock.calls[0]?.[0]).toBe('/v1/gate/visits');

    const refused = await api.recordGateIn({
      commandId: '0199b2a0-7c31-7abc-8def-000000000082',
      businessDate,
      vehicleRef: 'TRK-2',
      driverName: 'Driver',
      expectedReceiptIds: [sample.choice.expectedReceiptId],
    });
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
});
