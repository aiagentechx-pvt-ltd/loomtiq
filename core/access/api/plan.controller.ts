import { Controller, Get, Inject, Req, UseFilters } from '@nestjs/common';
import { AuthError, AuthErrorCode, permissionKey, RequirePermission } from '@loomtiq/auth';
import type { AdminPrincipal } from '../application/admin';
import { getPlanUsage, type PlanDeps } from '../application/plan';
import type { AccessPrincipal } from '../application/principal';
import { planView } from '../domain/permissions';
import { WriteErrorFilter } from './write-error.filter';

export const PLAN_DEPS = Symbol('PLAN_DEPS');

interface PlanRequest {
  accessPrincipal?: AccessPrincipal;
}

/** Read-only. There is no route in this module that writes a plan. */
@UseFilters(new WriteErrorFilter())
@Controller('access')
export class PlanController {
  constructor(@Inject(PLAN_DEPS) private readonly deps: PlanDeps) {}

  @Get('plan')
  @RequirePermission(permissionKey(planView))
  plan(@Req() request: PlanRequest) {
    return getPlanUsage(
      this.deps,
      principal(request),
      request.accessPrincipal?.activeBranchId ?? null,
    );
  }
}

function principal(request: PlanRequest): AdminPrincipal {
  const signedIn = request.accessPrincipal;
  if (!signedIn?.auth || !signedIn.scope) {
    throw new AuthError(
      AuthErrorCode.missingPermission,
      `Missing permission ${permissionKey(planView)}.`,
    );
  }
  return {
    loginId: signedIn.loginId,
    permissions: signedIn.permissions,
    auth: signedIn.auth,
    scope: signedIn.scope,
  };
}
