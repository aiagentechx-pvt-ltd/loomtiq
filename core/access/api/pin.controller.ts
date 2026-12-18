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
import { permissionKey, RequirePermission } from '@loomtiq/auth';
import type { AdminDeps } from '../application/admin';
import { issuePin } from '../application/pins';
import { pinsSave } from '../domain/permissions';
import { ADMIN_DEPS, principal, type AdminRequest } from './admin.controller';
import { WriteErrorFilter } from './write-error.filter';

const SAVE_PINS = permissionKey(pinsSave);

/** Floor PINs: an administrator issues a temporary PIN. */
@Controller('access/pins')
@UseFilters(new WriteErrorFilter())
export class PinController {
  constructor(@Inject(ADMIN_DEPS) private readonly deps: AdminDeps) {}

  /** The answer holds the PIN once, so it is never cached. */
  @Post('issue')
  @HttpCode(HttpStatus.OK)
  @Header('Cache-Control', 'no-store')
  @RequirePermission(SAVE_PINS)
  issue(@Req() request: AdminRequest, @Body() body: unknown) {
    return issuePin(this.deps, principal(request, SAVE_PINS), body);
  }
}
