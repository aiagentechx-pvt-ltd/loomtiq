import { describe, expect, it } from 'vitest';
import { createConnectionSchema, integrationSetupErrors } from '@loomtiq/contracts';
import { integrationSampleIds, MemoryIntegrationApi } from '@loomtiq/integration/ui';

const commandId = '0199b2a0-7c31-7abc-8def-000000000090';
const connectionId = integrationSampleIds.healthyConnection;

const newConnection = (folder: string) =>
  createConnectionSchema.parse({
    commandId,
    name: 'Branch system',
    adapterKey: 'file',
    settings: { folder, format: 'json' },
    sandbox: false,
  });

describe('memory integration api', () => {
  it('#503 TC1 a new connection starts with every flow off', async () => {
    const api = new MemoryIntegrationApi();

    await api.createConnection(newConnection('stock'));

    const { rows } = await api.connections();
    expect(rows).toHaveLength(1);
    expect(rows[0]?.flows.map((flow) => flow.state)).toEqual(['off', 'off', 'off', 'off']);
  });

  it('#503 TC1 the same command answers the same, and another body with its id is refused', async () => {
    const api = new MemoryIntegrationApi();

    const created = await api.createConnection(newConnection('stock'));
    const sentAgain = await api.createConnection(newConnection('stock'));
    const otherBody = await api.createConnection(newConnection('other'));

    expect(sentAgain).toEqual(created);
    expect(otherBody.ok ? null : otherBody.failure.code).toBe('idempotency_conflict');
  });

  it('#503 TC2 refuses a folder that leaves the root, naming the setting', async () => {
    const refused = await new MemoryIntegrationApi().createConnection(newConnection('../up'));

    expect(refused.ok ? null : refused.failure).toEqual({
      ...integrationSetupErrors.settingsInvalid,
      fields: [
        { field: 'settings.folder', message: integrationSetupErrors.settingsInvalid.message },
      ],
    });
  });

  it('#503 TC3 a flow switch raises the version', async () => {
    const api = new MemoryIntegrationApi({ withSampleConnections: true });

    const switched = await api.switchFlow({
      commandId,
      connectionId,
      flowKey: 'adjustment',
      state: 'on',
    });

    expect(switched.ok && switched.result.version).toBe(4);
  });

  it('#503 TC5 refuses a pause on a stale version', async () => {
    const api = new MemoryIntegrationApi({ withSampleConnections: true });

    const paused = await api.setConnectionState({
      commandId,
      connectionId,
      version: 2,
      state: 'paused',
    });

    expect(paused.ok ? null : paused.failure.code).toBe(
      integrationSetupErrors.connectionChanged.code,
    );
  });

  const mappedRows = [{ unit: 'KGM', externalUnitCode: 'KG', decimals: 3 }];

  it('#504 TC2 saves a unit mapping set as the next version of its connection', async () => {
    const api = new MemoryIntegrationApi({ withSampleConnections: true });

    const saved = await api.saveUnitMappings({
      commandId,
      connectionId,
      basedOnVersion: 2,
      rows: mappedRows,
    });

    expect(saved.ok).toBe(true);
    expect(await api.unitMappings(connectionId)).toMatchObject({ version: 3, rows: mappedRows });
    expect((await api.connections()).rows[0]?.unitMappingsVersion).toBe(3);
  });

  it('#504 TC2 refuses a unit mapping set based on an older version', async () => {
    const api = new MemoryIntegrationApi({ withSampleConnections: true });

    const outcome = await api.saveUnitMappings({
      commandId,
      connectionId,
      basedOnVersion: 1,
      rows: mappedRows,
    });

    expect(outcome.ok ? null : outcome.failure.code).toBe(
      integrationSetupErrors.unitMappingsChanged.code,
    );
  });

  it('#505 TC1 counts the open errors of the hub from the queue', async () => {
    const api = new MemoryIntegrationApi({ withSampleConnections: true });
    const [first] = (await api.deliveries({})).rows;

    await api.retryDeliveries({ commandId, deliveryIds: first ? [first.deliveryId] : [] });

    expect((await api.health()).rows.map(({ openErrors }) => openErrors)).toEqual([0, 13]);
  });

  it('#505 TC1 answers a repeated retry with the stored result', async () => {
    const api = new MemoryIntegrationApi({ withSampleConnections: true });
    const deliveryIds = (await api.deliveries({})).rows.map(({ deliveryId }) => deliveryId);

    const first = await api.retryDeliveries({ commandId, deliveryIds });

    expect(await api.retryDeliveries({ commandId, deliveryIds })).toEqual(first);
  });
});
