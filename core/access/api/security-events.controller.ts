import { Controller, Get, Inject, Query, Req } from '@nestjs/common';
import { AuthError, AuthErrorCode, permissionKey, RequirePermission } from '@loomtiq/auth';
import type { AdminDeps, AdminPrincipal } from '../application/admin';
import type { AccessPrincipal } from '../application/principal';
import { listSecurityEvents } from '../application/security-events';
import { securityEventsView } from '../domain/permissions';
import { ADMIN_DEPS } from './admin.controller';

interface SecurityEventsRequest {
  accessPrincipal?: AccessPrincipal;
}

/** Read-only. No route in this module changes or deletes an audit entry. */
@Controller('audit')
export class SecurityEventsController {
  constructor(@Inject(ADMIN_DEPS) private readonly deps: AdminDeps) {}

  @Get('security-events')
  @RequirePermission(permissionKey(securityEventsView))
  securityEvents(@Req() request: SecurityEventsRequest, @Query() query: Record<string, unknown>) {
    return listSecurityEvents(this.deps, principal(request), query);
  }
}

function principal(request: SecurityEventsRequest): AdminPrincipal {
  const signedIn = request.accessPrincipal;
  if (!signedIn?.auth || !signedIn.scope) {
    throw new AuthError(
      AuthErrorCode.missingPermission,
      `Missing permission ${permissionKey(securityEventsView)}.`,
    );
  }
  return {
    loginId: signedIn.loginId,
    permissions: signedIn.permissions,
    auth: signedIn.auth,
    scope: signedIn.scope,
  };
}
