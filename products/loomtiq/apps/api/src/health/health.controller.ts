import { Controller, Get, ServiceUnavailableException } from '@nestjs/common';
import { Public } from '@loomtiq/auth';
import { HealthService } from './health.service';

@Public()
@Controller('health')
export class HealthController {
  constructor(private readonly health: HealthService) {}

  @Get()
  async check(): Promise<{ status: 'ok'; database: 'up' }> {
    const databaseUp = await this.health.checkDatabase();
    if (!databaseUp) {
      throw new ServiceUnavailableException({ status: 'error', database: 'down' });
    }
    return { status: 'ok', database: 'up' };
  }

  /** For container health checks: a database outage must not get a running API restarted. */
  @Get('live')
  live(): { status: 'ok' } {
    return { status: 'ok' };
  }
}
