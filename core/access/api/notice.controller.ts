import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Inject,
  Param,
  Patch,
  Post,
  Query,
  Req,
  UseFilters,
} from '@nestjs/common';
import {
  AuthError,
  AuthErrorCode,
  permissionKey,
  RequirePermission,
  type PermissionDefinition,
} from '@loomtiq/auth';
import type { AdminDeps, AdminPrincipal } from '../application/admin';
import { createNotice, listNotices, updateNotice } from '../application/notices';
import type { AccessPrincipal } from '../application/principal';
import { noticesEdit, noticesSave, noticesView } from '../domain/permissions';
import { ADMIN_DEPS } from './admin.controller';
import { WriteErrorFilter } from './write-error.filter';

interface NoticeRequest {
  accessPrincipal?: AccessPrincipal;
}

/** Sign-in notices. The public read before sign-in is a separate task. */
@UseFilters(new WriteErrorFilter())
@Controller('access/notices')
export class NoticeController {
  constructor(@Inject(ADMIN_DEPS) private readonly deps: AdminDeps) {}

  @Get()
  @RequirePermission(permissionKey(noticesView))
  list(@Req() request: NoticeRequest, @Query() query: Record<string, unknown>) {
    return listNotices(this.deps, principal(request, noticesView), query);
  }

  @Post()
  @HttpCode(HttpStatus.OK)
  @RequirePermission(permissionKey(noticesSave))
  create(@Req() request: NoticeRequest, @Body() body: unknown) {
    return createNotice(this.deps, principal(request, noticesSave), body);
  }

  @Patch(':id')
  @HttpCode(HttpStatus.OK)
  @RequirePermission(permissionKey(noticesEdit))
  update(@Req() request: NoticeRequest, @Param('id') id: string, @Body() body: unknown) {
    return updateNotice(this.deps, principal(request, noticesEdit), id, body);
  }
}

function principal(request: NoticeRequest, key: PermissionDefinition): AdminPrincipal {
  const signedIn = request.accessPrincipal;
  if (!signedIn?.auth || !signedIn.scope) {
    throw new AuthError(
      AuthErrorCode.missingPermission,
      `Missing permission ${permissionKey(key)}.`,
    );
  }
  return {
    loginId: signedIn.loginId,
    permissions: signedIn.permissions,
    auth: signedIn.auth,
    scope: signedIn.scope,
  };
}
