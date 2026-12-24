import { Controller, Get, Inject } from '@nestjs/common';
import { permissionKey, RequirePermission } from '@loomtiq/auth';
import { readAdapters } from '../application/read-connections';
import { connectionView } from '../domain/permissions';
import type { IntegrationDeps } from './deps';
import { INTEGRATION_DEPS } from './tokens';

/** The adapters a connection can be made with, and the settings form of each. */
@Controller('integration/adapters')
export class AdapterController {
  constructor(@Inject(INTEGRATION_DEPS) private readonly deps: IntegrationDeps) {}

  @Get()
  @RequirePermission(permissionKey(connectionView))
  list() {
    return { ['data']: readAdapters(this.deps.ports) };
  }
}
