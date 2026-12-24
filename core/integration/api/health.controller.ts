import { Controller, Get, Inject, Query, Req, UseFilters } from '@nestjs/common';
import { permissionKey, RequirePermission } from '@loomtiq/auth';
import { readBacklog } from '../application/read-backlog';
import { readHealth } from '../application/read-health';
import { readRuns } from '../application/read-runs';
import { deliveryView } from '../domain/permissions';
import type { IntegrationDeps } from './deps';
import { activeBranch, readerOf, signedIn, type IntegrationRequest } from './request';
import { INTEGRATION_DEPS } from './tokens';
import { WriteErrorFilter } from './write-error.filter';

/** How the connections are doing, what is still to be sent, and what the workers did. */
@UseFilters(new WriteErrorFilter())
@Controller('integration')
export class HealthController {
  constructor(@Inject(INTEGRATION_DEPS) private readonly deps: IntegrationDeps) {}

  @Get('health')
  @RequirePermission(permissionKey(deliveryView))
  async health(@Req() request: IntegrationRequest) {
    return { ['data']: await readHealth(readerOf(this.deps, request), new Date()) };
  }

  @Get('backlog')
  @RequirePermission(permissionKey(deliveryView))
  async backlog(@Req() request: IntegrationRequest) {
    const branchId = activeBranch(signedIn(request));
    return {
      ['data']: await readBacklog(readerOf(this.deps, request), { branchId, now: new Date() }),
    };
  }

  @Get('runs')
  @RequirePermission(permissionKey(deliveryView))
  async runs(@Req() request: IntegrationRequest, @Query() query: unknown) {
    return { ['data']: await readRuns(readerOf(this.deps, request), query) };
  }
}
