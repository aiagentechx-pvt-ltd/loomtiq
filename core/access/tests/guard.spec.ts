import 'reflect-metadata';
import type { ExecutionContext } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { AuthError, AuthErrorCode, Public, RequirePermission } from '@loomtiq/auth';
import { AccessGuard } from '../api/access.guard';
import type { AccessPrincipal } from '../application/principal';
import type { AccessService } from '../application/session';

const tenantId = '018f4d1a-7c3a-7b2a-8f1e-6c0a9b8d7e11';
const userId = '018f4d1a-7c3a-7b2a-8f1e-6c0a9b8d7e22';

class OpenController {
  @Public()
  health(): void {
    return undefined;
  }
}

class ClosedController {
  secret(): void {
    return undefined;
  }
}

class PermissionController {
  @RequirePermission('master-data.organisation.view')
  view(): void {
    return undefined;
  }
}

function context(type: new () => unknown, method: string): ExecutionContext {
  const handler = (type.prototype as Record<string, () => void>)[method];
  if (!handler) {
    throw new Error(`Missing ${method}.`);
  }
  return {
    getHandler: () => handler,
    getClass: () => type,
    switchToHttp: () => ({
      getRequest: () => ({}),
    }),
  } as unknown as ExecutionContext;
}

describe('AccessGuard', () => {
  const principal: AccessPrincipal = {
    tenantId,
    userId,
    loginId: 'EMP-0001',
    displayName: 'Ada',
    auth: { tenantId, userId, assignment: { level: 'corporate' } },
    scope: { branchIds: [], companyIds: [] },
    permissions: new Set(),
    branches: [],
    activeBranchId: null,
    accessExpiresAt: null,
    features: new Set(['core', 'food-ops']),
    party: null,
  };

  function guard(): { guard: AccessGuard; authenticate: ReturnType<typeof vi.fn> } {
    const authenticate = vi.fn(() => Promise.resolve(principal));
    const sessions = { authenticate, catalogue: { has: () => true } } as unknown as AccessService;
    return { guard: new AccessGuard(new Reflector(), sessions), authenticate };
  }

  it('lets a public route through without a session', async () => {
    const built = guard();
    await expect(built.guard.canActivate(context(OpenController, 'health'))).resolves.toBe(true);
    expect(built.authenticate).not.toHaveBeenCalled();
  });

  it('rejects an unmarked route after sign-in', async () => {
    const built = guard();
    await expect(
      built.guard.canActivate(context(ClosedController, 'secret')),
    ).rejects.toMatchObject({
      code: AuthErrorCode.missingPermission,
    });
    await expect(
      built.guard.canActivate(context(ClosedController, 'secret')),
    ).rejects.toBeInstanceOf(AuthError);
  });

  it('rejects a permission the role does not grant', async () => {
    const built = guard();
    await expect(
      built.guard.canActivate(context(PermissionController, 'view')),
    ).rejects.toMatchObject({
      code: AuthErrorCode.missingPermission,
    });
  });
});
