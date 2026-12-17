import {
  Body,
  Controller,
  Header,
  HttpCode,
  HttpStatus,
  Inject,
  Post,
  Req,
  UseFilters,
} from '@nestjs/common';
import { Authenticated } from '@loomtiq/auth';
import type { RegisterPushDeviceResult, UnregisterPushDeviceResult } from '@loomtiq/contracts';
import type { AdminDeps } from '../application/admin';
import { registerPushDevice, unregisterPushDevice } from '../application/push-device';
import { ADMIN_DEPS, principal, type AdminRequest } from './admin.controller';
import { WriteErrorFilter } from './write-error.filter';

/**
 * `pushDevicePaths`: a signed-in person registers or removes the push token of their device. No
 * permission key: a person always acts for themself, and a supplier user is refused by the guard
 * because the routes are not `@PartyAllowed()`.
 */
@Controller('access')
@UseFilters(new WriteErrorFilter())
export class PushDeviceController {
  constructor(@Inject(ADMIN_DEPS) private readonly deps: AdminDeps) {}

  @Post('push-devices')
  @HttpCode(HttpStatus.OK)
  @Header('Cache-Control', 'no-store')
  @Authenticated()
  async register(
    @Req() request: AdminRequest,
    @Body() body: unknown,
  ): Promise<{ ['data']: RegisterPushDeviceResult }> {
    return { ['data']: await registerPushDevice(this.deps, principal(request), body) };
  }

  @Post('push-devices/unregister')
  @HttpCode(HttpStatus.OK)
  @Header('Cache-Control', 'no-store')
  @Authenticated()
  async unregister(
    @Req() request: AdminRequest,
    @Body() body: unknown,
  ): Promise<{ ['data']: UnregisterPushDeviceResult }> {
    return { ['data']: await unregisterPushDevice(this.deps, principal(request), body) };
  }
}
