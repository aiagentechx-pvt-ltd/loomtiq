import { Controller, Get, Header, Inject, Param, Req, UseFilters } from '@nestjs/common';
import { Authenticated } from '@loomtiq/auth';
import type { AdminDeps } from '../application/admin';
import { readPersonFloorState } from '../application/floor-state';
import { ADMIN_DEPS, principal, type AdminRequest } from './admin.controller';
import { WriteErrorFilter } from './write-error.filter';

/**
 * A person's floor badge and PIN state. The route is not tied to one key: the application accepts
 * the badge key or the PIN key.
 */
@Controller('access/people')
@UseFilters(new WriteErrorFilter())
export class FloorStateController {
  constructor(@Inject(ADMIN_DEPS) private readonly deps: AdminDeps) {}

  @Get(':userId/floor')
  @Header('Cache-Control', 'no-store')
  @Authenticated()
  read(@Req() request: AdminRequest, @Param('userId') userId: string) {
    return readPersonFloorState(this.deps, principal(request, 'access.pins.save'), userId);
  }
}
