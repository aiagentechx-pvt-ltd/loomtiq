import { Module, ServiceUnavailableException, type INestApplication } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { createProbePool } from '@loomtiq/db';
import { applyApiVersionPrefix } from '../api-prefix';
import { HEALTH_POOL } from '../pool-shutdown';
import { HealthController } from './health.controller';
import { HealthService } from './health.service';

const UNREACHABLE_DATABASE_URL = 'postgresql://app:app@127.0.0.1:1/unreachable';

function serviceReturning(up: boolean): HealthService {
  return {
    checkDatabase: () => Promise.resolve(up),
  } as HealthService;
}

describe('HealthController', () => {
  it('reports the database up', async () => {
    const controller = new HealthController(serviceReturning(true));
    await expect(controller.check()).resolves.toEqual({ status: 'ok', database: 'up' });
  });

  it('reports the database down', async () => {
    const controller = new HealthController(serviceReturning(false));
    await expect(controller.check()).rejects.toBeInstanceOf(ServiceUnavailableException);
  });
});

describe('The health routes while the database is unreachable', () => {
  const probePool = createProbePool(UNREACHABLE_DATABASE_URL);
  const poolQuery = vi.spyOn(probePool, 'query');
  let app: INestApplication;
  let baseUrl: string;

  @Module({
    controllers: [HealthController],
    providers: [HealthService, { provide: HEALTH_POOL, useValue: probePool }],
  })
  class HealthOnlyModule {}

  beforeAll(async () => {
    app = await NestFactory.create(HealthOnlyModule, { logger: false });
    applyApiVersionPrefix(app);
    await app.listen(0, '127.0.0.1');
    baseUrl = await app.getUrl();
  });

  beforeEach(() => {
    poolQuery.mockClear();
  });

  afterAll(async () => {
    await app.close();
    await probePool.end();
  });

  it('#157 TC1 every health check pings through the one pool the app was given', async () => {
    for (let call = 0; call < 3; call += 1) {
      expect((await fetch(`${baseUrl}/health`)).status).toBe(503);
    }

    expect(poolQuery).toHaveBeenCalledTimes(3);
  });

  it('#157 TC2 liveness answers without asking the database', async () => {
    const reply = await fetch(`${baseUrl}/health/live`);

    expect(reply.status).toBe(200);
    expect(await reply.json()).toEqual({ status: 'ok' });
    expect(poolQuery).not.toHaveBeenCalled();
  });
});
