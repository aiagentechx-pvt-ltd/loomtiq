import { describe, expect, it, vi } from 'vitest';
import {
  createConnectionSchema,
  integrationBacklogPaths,
  integrationOperationsPaths,
  integrationSetupErrors,
  integrationSetupPaths,
} from '@loomtiq/contracts';
import {
  connectionSamples,
  httpIntegrationApi,
  integrationSampleIds,
  MemoryIntegrationApi,
} from '@loomtiq/integration/ui';

function reply(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status });
}

const commandId = '0199b2a0-7c31-7abc-8def-000000000090';
const connectionId = integrationSampleIds.healthyConnection;

describe('http integration api', () => {
  it('#502 TC1 reads the health of the connections from the contract path', async () => {
    const health = await new MemoryIntegrationApi({ withSampleConnections: true }).health();
    const fetchImpl = vi.fn<typeof fetch>().mockResolvedValue(reply({ ['data']: health }));

    expect(await httpIntegrationApi(fetchImpl).health()).toEqual(health);
    expect(fetchImpl.mock.calls[0]?.[0]).toBe(integrationOperationsPaths.health);
  });

  it('#502 TC1 a refused read throws, so the screen offers to try again', async () => {
    const fetchImpl = vi.fn<typeof fetch>().mockResolvedValue(reply({ code: 'AUTH-006' }, 403));

    await expect(httpIntegrationApi(fetchImpl).health()).rejects.toThrow(
      'The connections could not be loaded.',
    );
  });

  it('#1279 TC1 reads the backlog of the active branch from the contract path', async () => {
    const backlog = await new MemoryIntegrationApi({ withSampleConnections: true }).backlog();
    const fetchImpl = vi.fn<typeof fetch>().mockResolvedValue(reply({ ['data']: backlog }));

    expect(await httpIntegrationApi(fetchImpl).backlog()).toEqual(backlog);
    expect(fetchImpl.mock.calls[0]?.[0]).toBe(integrationBacklogPaths.backlog);
  });

  it('#503 TC1 reads the adapters and the connections from the contract paths', async () => {
    const memory = new MemoryIntegrationApi({ withSampleConnections: true });
    const fetchImpl = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(reply({ ['data']: await memory.adapters() }))
      .mockResolvedValueOnce(reply({ ['data']: await memory.connections() }));
    const api = httpIntegrationApi(fetchImpl);

    expect((await api.adapters()).rows).toHaveLength(1);
    expect((await api.connections()).rows).toEqual(connectionSamples);
    expect(fetchImpl.mock.calls.map((call) => call[0])).toEqual([
      integrationSetupPaths.adapters,
      integrationSetupPaths.connections,
    ]);
  });

  it('#503 TC1 posts each setup command to the path of its connection and flow', async () => {
    const fetchImpl = vi.fn<typeof fetch>(() =>
      Promise.resolve(reply({ ['data']: { commandId, connectionId, version: 4 } })),
    );
    const api = httpIntegrationApi(fetchImpl);
    const setup = {
      name: 'First system',
      settings: { folder: 'first' },
      sandbox: false,
      retryWaitsMinutes: [5],
      sendsInParallelMax: 1,
      adapterTimeoutSeconds: 60,
    };

    await api.createConnection(
      createConnectionSchema.parse({ ...setup, commandId, adapterKey: 'file' }),
    );
    await api.editConnection({ ...setup, commandId, connectionId, version: 3 });
    await api.setConnectionState({ commandId, connectionId, version: 3, state: 'paused' });
    const switched = await api.switchFlow({
      commandId,
      connectionId,
      flowKey: 'transfer',
      state: 'on',
    });

    expect(switched).toEqual({ ok: true, result: { commandId, connectionId, version: 4 } });
    expect(fetchImpl.mock.calls.map((call) => [call[1]?.method, call[0]])).toEqual([
      ['POST', '/v1/integration/connections'],
      ['POST', `/v1/integration/connections/${connectionId}`],
      ['POST', `/v1/integration/connections/${connectionId}/state`],
      ['POST', `/v1/integration/connections/${connectionId}/flows/transfer`],
    ]);
  });

  it('#503 TC4 a refused test keeps the code of the refusal', async () => {
    const fetchImpl = vi
      .fn<typeof fetch>()
      .mockResolvedValue(reply(integrationSetupErrors.connectionNotFound, 422));

    expect(await httpIntegrationApi(fetchImpl).testConnection(connectionId)).toEqual({
      ok: false,
      failure: { ...integrationSetupErrors.connectionNotFound },
    });
    expect(fetchImpl.mock.calls[0]?.[0]).toBe(`/v1/integration/connections/${connectionId}/test`);
  });

  const mappingsPath = `/v1/integration/connections/${connectionId}/unit-mappings`;

  it('#504 TC1 reads the unit mapping of a connection', async () => {
    const saved = await new MemoryIntegrationApi({ withSampleConnections: true }).unitMappings(
      connectionId,
    );
    const fetchImpl = vi.fn<typeof fetch>().mockResolvedValue(reply({ ['data']: saved }));

    expect(await httpIntegrationApi(fetchImpl).unitMappings(connectionId)).toEqual(saved);
    expect(fetchImpl.mock.calls[0]?.[0]).toBe(mappingsPath);
  });

  it('#504 TC2 posts a new unit mapping set to its connection', async () => {
    const fetchImpl = vi
      .fn<typeof fetch>()
      .mockResolvedValue(reply({ ['data']: { commandId, connectionId, version: 3 } }));

    const outcome = await httpIntegrationApi(fetchImpl).saveUnitMappings({
      commandId,
      connectionId,
      basedOnVersion: 2,
      rows: [{ unit: 'KGM', externalUnitCode: 'KG', decimals: 2 }],
    });

    expect(outcome.ok).toBe(true);
    expect(fetchImpl.mock.calls[0]?.[0]).toBe(mappingsPath);
    expect(fetchImpl.mock.calls[0]?.[1]?.method).toBe('POST');
  });

  const deliveryId = '0199b2a0-7c31-7abc-8def-600000000001';

  it('#505 TC1 reads the error queue of one connection, page by page', async () => {
    const queue = await new MemoryIntegrationApi({ withSampleConnections: true }).deliveries({});
    const fetchImpl = vi.fn<typeof fetch>().mockResolvedValue(reply({ ['data']: queue }));

    const page = await httpIntegrationApi(fetchImpl).deliveries({ connectionId, pageToken: 'a b' });

    expect(page).toEqual(queue);
    expect(fetchImpl.mock.calls[0]?.[0]).toBe(
      `/v1/integration/deliveries?connectionId=${connectionId}&pageToken=a+b`,
    );
  });

  it('#505 TC2 posts each action to its own path', async () => {
    const fetchImpl = vi
      .fn<typeof fetch>()
      .mockImplementation(() =>
        Promise.resolve(reply({ ['data']: { commandId, deliveryIds: [deliveryId] } })),
      );
    const api = httpIntegrationApi(fetchImpl);

    await api.retryDeliveries({ commandId, deliveryIds: [deliveryId] });
    await api.ignoreDelivery({ commandId, deliveryId, reason: 'Sent on paper' });
    await api.markPostedManually({ commandId, deliveryId, documentNumber: 'X-77', year: null });

    expect(fetchImpl.mock.calls.map(([path]) => path)).toEqual([
      '/v1/integration/deliveries/retry',
      `/v1/integration/deliveries/${deliveryId}/ignore`,
      `/v1/integration/deliveries/${deliveryId}/posted-manually`,
    ]);
  });

  it('#505 TC3 reads one document by its id', async () => {
    const detail = await new MemoryIntegrationApi({ withSampleConnections: true }).delivery(
      deliveryId,
    );
    const fetchImpl = vi.fn<typeof fetch>().mockResolvedValue(reply({ ['data']: detail }));

    expect(await httpIntegrationApi(fetchImpl).delivery(deliveryId)).toEqual(detail);
    expect(fetchImpl.mock.calls[0]?.[0]).toBe(`/v1/integration/deliveries/${deliveryId}`);
  });

  it('#505 TC3 reads the runs since an instant', async () => {
    const since = '2026-12-01T00:00:00.000Z';
    const fetchImpl = vi.fn<typeof fetch>().mockResolvedValue(reply({ ['data']: { rows: [] } }));

    await httpIntegrationApi(fetchImpl).runs({ since });

    expect(fetchImpl.mock.calls[0]?.[0]).toBe(
      `/v1/integration/runs?since=${encodeURIComponent(since)}`,
    );
  });

  it('#506 TC2 sends a stock file as a form, without a content type of its own', async () => {
    const file = new File(['Item code'], 'stock.csv');
    const takenAt = '2026-12-01T18:30:00.000Z';
    const fetchImpl = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(reply({ ['data']: { rowCount: 1, issueCount: 0, issues: [] } }))
      .mockResolvedValueOnce(
        reply({ ['data']: { commandId, snapshotId: commandId, rowCount: 1 } }, 201),
      );
    const api = httpIntegrationApi(fetchImpl);

    await api.previewStockSnapshot({ connectionId, takenAt, file });
    await api.importStockSnapshot({ commandId, connectionId, takenAt, file });

    const [preview, imported] = fetchImpl.mock.calls.map(([path, request]) => {
      const { body, headers } = request ?? {};
      if (!(body instanceof FormData)) {
        throw new Error('The request has no form.');
      }
      return { path, headerNames: Object.keys(headers ?? {}), parts: Object.fromEntries(body) };
    });
    expect(preview).toEqual({
      path: `/v1/integration/connections/${connectionId}/stock-snapshots/preview`,
      headerNames: ['X-Request-Id'],
      parts: { takenAt, file },
    });
    expect(imported?.path).toBe(`/v1/integration/connections/${connectionId}/stock-snapshots`);
    expect(imported?.parts).toEqual({ commandId, takenAt, file });
  });

  it('#506 TC1 a refused stock file answers with the reason of the server', async () => {
    const refusal = { code: 'VALIDATION', message: 'Save the file as UTF-8.' };
    const fetchImpl = vi.fn<typeof fetch>().mockResolvedValue(reply(refusal, 422));

    const answer = await httpIntegrationApi(fetchImpl).previewStockSnapshot({
      connectionId,
      takenAt: '2026-12-01T18:30:00.000Z',
      file: new File(['Item code'], 'stock.csv'),
    });

    expect(answer).toMatchObject({ ok: false, failure: { message: 'Save the file as UTF-8.' } });
  });

  it('#506 TC4 reads the last check, runs another, and knows when none ran', async () => {
    const memory = new MemoryIntegrationApi({ withSampleConnections: true });
    const check = await memory.latestStockCheck(connectionId);
    const fetchImpl = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(reply({ ['data']: check }))
      .mockResolvedValueOnce(reply({ ['data']: null }))
      .mockResolvedValueOnce(reply({ ['data']: check }, 201));
    const api = httpIntegrationApi(fetchImpl);

    expect(await api.latestStockCheck(connectionId)).toEqual(check);
    expect(await api.latestStockCheck(connectionId)).toBeNull();
    expect(await api.runStockCheck({ commandId, connectionId })).toEqual({
      ok: true,
      result: check,
    });
    expect(fetchImpl.mock.calls.map(([path]) => path)).toEqual([
      `/v1/integration/connections/${connectionId}/stock-checks/latest`,
      `/v1/integration/connections/${connectionId}/stock-checks/latest`,
      `/v1/integration/connections/${connectionId}/stock-checks`,
    ]);
  });
});
