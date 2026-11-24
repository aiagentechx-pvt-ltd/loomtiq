import { CanActivate, ExecutionContext, Injectable } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import {
  assertAssignmentInScope,
  assertPermission,
  AuthError,
  AuthErrorCode,
  IS_AUTHENTICATED,
  IS_PUBLIC,
  REQUIRED_PERMISSION,
} from '@loomtiq/auth';
import {
  featureForModule,
  ModuleNotInPlanError,
  moduleAllowed,
  moduleOfKey,
} from '../application/module-plan';
import { AccessService, type AccessHttpRequest } from '../application/session';

@Injectable()
export class AccessGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly sessions: AccessService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const handler = context.getHandler();
    const controller = context.getClass();
    if (this.reflector.getAllAndOverride<boolean>(IS_PUBLIC, [handler, controller]) === true) {
      return true;
    }
    const request = context.switchToHttp().getRequest<AccessHttpRequest>();
    const principal = await this.sessions.authenticate(request);
    request.accessPrincipal = principal;
    const permission = this.reflector.getAllAndOverride<string>(REQUIRED_PERMISSION, [
      handler,
      controller,
    ]);
    if (permission) {
      // The plan comes first: a module the customer did not buy is refused whatever the role says.
      const module = moduleOfKey(permission);
      if (!moduleAllowed(module, principal.features)) {
        throw new ModuleNotInPlanError(module, featureForModule(module));
      }
      if (!principal.auth || !principal.scope) {
        throw new AuthError(AuthErrorCode.missingPermission, `Missing permission ${permission}.`);
      }
      assertPermission({
        catalogue: this.sessions.catalogue,
        granted: principal.permissions,
        permission,
        auth: principal.auth,
        scope: principal.scope,
      });
      return true;
    }
    if (
      this.reflector.getAllAndOverride<boolean>(IS_AUTHENTICATED, [handler, controller]) === true
    ) {
      if (principal.auth && principal.scope) {
        assertAssignmentInScope(principal.auth, principal.scope);
      }
      return true;
    }
    throw new AuthError(AuthErrorCode.missingPermission, 'This endpoint is not permissioned.');
  }
}
