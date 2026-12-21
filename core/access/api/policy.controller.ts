import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Inject,
  Patch,
  Query,
  Req,
  UseFilters,
} from '@nestjs/common';
import {
  AuthError,
  AuthErrorCode,
  Authenticated,
  permissionKey,
  RequirePermission,
  type PermissionDefinition,
} from '@loomtiq/auth';
import type { AdminDeps, AdminPrincipal } from '../application/admin';
import { getPolicy, listApplications, updatePolicy } from '../application/policy';
import type { AccessPrincipal } from '../application/principal';
import { policyEdit, policyView } from '../domain/permissions';
import { ADMIN_DEPS } from './admin.controller';
import { WriteErrorFilter } from './write-error.filter';

interface PolicyRequest {
  accessPrincipal?: AccessPrincipal;
}

/** The sign-in and session policy and the applications it can target. */
@UseFilters(new WriteErrorFilter())
@Controller('access')
export class PolicyController {
  constructor(@Inject(ADMIN_DEPS) private readonly deps: AdminDeps) {}

  @Get('policy')
  @RequirePermission(permissionKey(policyView))
  policy(@Req() request: PolicyRequest, @Query() query: Record<string, unknown>) {
    return getPolicy(this.deps, principal(request, policyView), query);
  }

  @Patch('policy')
  @HttpCode(HttpStatus.OK)
  @RequirePermission(permissionKey(policyEdit))
  updatePolicy(@Req() request: PolicyRequest, @Body() body: unknown) {
    return updatePolicy(this.deps, principal(request, policyEdit), body);
  }

  @Get('applications')
  @Authenticated()
  applications() {
    return listApplications();
  }
}

function principal(request: PolicyRequest, key: PermissionDefinition): AdminPrincipal {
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
