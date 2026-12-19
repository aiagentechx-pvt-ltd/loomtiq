import 'reflect-metadata';
import type { INestApplication } from '@nestjs/common';
import type { Pool } from 'pg';
import { createProbePool } from '@loomtiq/db';
import { createTestIssuer, useTestDatabase } from '@loomtiq/testing';
import { orgScopeResolver } from '@loomtiq/org';
import { HealthService } from '../health/health.service';
import { HEALTH_POOL } from '../pool-shutdown';
import { startHostApi } from './host-support';

const database = useTestDatabase();

describe('The health check probe pool', () => {
  let app: INestApplication;
  /** TC3 closes the app itself; afterAll must not close it a second time. */
  let closed = false;
  let baseUrl: string;
  let probePool: Pool;

  beforeAll(async () => {
    const issuer = await createTestIssuer();
    const started = await startHostApi(database, issuer, orgScopeResolver(database.app));
    app = started.app;
    baseUrl = started.baseUrl;
    probePool = app.get<Pool>(HEALTH_POOL);
  });

  afterAll(async () => {
    if (!closed) {
      await app.close();
    }
  });

  async function getHealth(): Promise<{ status: number; body: unknown }> {
    const reply = await fetch(`${baseUrl}/health`);
    return { status: reply.status, body: await reply.json() };
  }

  it('PERF-F08 TC4 start-up opens no probe connection until the first health check', () => {
    expect(probePool.totalCount).toBe(0);
  });

  it('PERF-F08 TC1 three health checks share one connection', async () => {
    const connections = vi.fn();
    probePool.on('connect', connections);

    for (let call = 0; call < 3; call += 1) {
      expect(await getHealth()).toEqual({
        status: 200,
        body: { status: 'ok', database: 'up' },
      });
    }

    expect(connections).toHaveBeenCalledTimes(1);
  });

  it('PERF-F08 TC2 an unreachable database answers down', async () => {
    const unreachable = createProbePool('postgresql://app:app@127.0.0.1:1/unreachable');

    try {
      expect(await new HealthService(unreachable).checkDatabase()).toBe(false);
    } finally {
      await unreachable.end();
    }
  });

  it('PERF-F08 TC3 closing the app ends the probe pool', async () => {
    await app.close();
    closed = true;

    expect(probePool.ended).toBe(true);
  });
});
