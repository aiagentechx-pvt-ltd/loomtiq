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
import { issueBadge, revokeBadge } from '../application/badges';
import { badgesEdit, badgesSave } from '../domain/permissions';
import { ADMIN_DEPS, principal, type AdminRequest } from './admin.controller';
import { WriteErrorFilter } from './write-error.filter';

const SAVE_BADGES = permissionKey(badgesSave);
const EDIT_BADGES = permissionKey(badgesEdit);

/** Floor badges: issue and revoke. */
@Controller('access/badges')
@UseFilters(new WriteErrorFilter())
export class BadgeController {
  constructor(@Inject(ADMIN_DEPS) private readonly deps: AdminDeps) {}

  /** The answer holds the QR text once, so it is never cached. */
  @Post()
  @HttpCode(HttpStatus.OK)
  @Header('Cache-Control', 'no-store')
  @RequirePermission(SAVE_BADGES)
  issue(@Req() request: AdminRequest, @Body() body: unknown) {
    return issueBadge(this.deps, principal(request, SAVE_BADGES), body);
  }

  @Post('revoke')
  @HttpCode(HttpStatus.OK)
  @RequirePermission(EDIT_BADGES)
  revoke(@Req() request: AdminRequest, @Body() body: unknown) {
    return revokeBadge(this.deps, principal(request, EDIT_BADGES), body);
  }
}
