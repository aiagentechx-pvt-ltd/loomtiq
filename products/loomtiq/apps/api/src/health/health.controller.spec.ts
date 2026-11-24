import { ServiceUnavailableException } from '@nestjs/common';
import { HealthController } from './health.controller';
import { HealthService } from './health.service';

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
