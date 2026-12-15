import {
  CanActivate,
  ExecutionContext,
  HttpException,
  HttpStatus,
  Injectable,
} from '@nestjs/common';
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
import { supplierPortalErrors } from '@loomtiq/contracts';
import {
  featureForModule,
  ModuleNotInPlanError,
  moduleAllowed,
  moduleOfKey,
} from '../application/module-plan';
import type { AccessPrincipal } from '../application/principal';
import { AccessService, type AccessHttpRequest } from '../application/session';
import { PARTY_ALLOWED } from './party-allowed';

interface HttpReply {
  setHeader(name: string, value: string): void;
}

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
    const authenticated =
      this.reflector.getAllAndOverride<boolean>(IS_AUTHENTICATED, [handler, controller]) === true;
    if (principal.party && (permission || authenticated)) {
      const marked =
        this.reflector.getAllAndOverride<boolean>(PARTY_ALLOWED, [handler, controller]) === true;
      this.assertPartyMayCall({ permission, marked });
      this.limitParty(context, request, principal);
    }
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
    if (authenticated) {
      if (principal.auth && principal.scope) {
        assertAssignmentInScope(principal.auth, principal.scope);
      }
      return true;
    }
    throw new AuthError(AuthErrorCode.missingPermission, 'This endpoint is not permissioned.');
  }

  /** A supplier user reaches only portal keys and marked routes (ADR-0031 D5). */
  private assertPartyMayCall(route: { permission: string | undefined; marked: boolean }): void {
    const { permission, marked } = route;
    if (permission) {
      if (!this.sessions.supplierRouteKeys?.includes(permission)) {
        throw new AuthError(AuthErrorCode.missingPermission, `Missing permission ${permission}.`);
      }
    } else if (!marked) {
      throw new AuthError(
        AuthErrorCode.missingPermission,
        'This endpoint is not open to suppliers.',
      );
    }
  }

  /** A supplier user may call only so often (ADR-0031 Q11). */
  private limitParty(
    context: ExecutionContext,
    request: AccessHttpRequest,
    principal: AccessPrincipal,
  ): void {
    const retryAfter = this.sessions.limitParty(principal, request);
    if (retryAfter !== null) {
      context.switchToHttp().getResponse<HttpReply>().setHeader('Retry-After', String(retryAfter));
      throw new HttpException(
        { ...supplierPortalErrors.rateLimited },
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }
  }
}
