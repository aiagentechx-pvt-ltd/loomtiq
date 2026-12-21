import 'reflect-metadata';
import type { ExecutionContext } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { PermissionCatalogue, REQUIRED_PERMISSION } from '@loomtiq/auth';
import { permissions as workforcePermissions } from '@loomtiq/workforce';
import { AccessGuard } from '../api/access.guard';
import type { AccessPrincipal } from '../application/principal';
import type { AccessService } from '../application/session';
import { permissions } from '../domain/permissions';

const tenantId = '018f4d1a-7c3a-7b2a-8f1e-6c0a9b8d7e11';
const userId = '018f4d1a-7c3a-7b2a-8f1e-6c0a9b8d7e22';

const catalogue = new PermissionCatalogue();
catalogue.register([...permissions, ...workforcePermissions]);

class Routes {
  workforce(): void {
    return undefined;
  }
  users(): void {
    return undefined;
  }
}
Reflect.defineMetadata(REQUIRED_PERMISSION, 'workforce.employee.view', Routes.prototype.workforce);
Reflect.defineMetadata(REQUIRED_PERMISSION, 'access.users.view', Routes.prototype.users);

function contextFor(handler: () => void): ExecutionContext {
  return {
    getHandler: () => handler,
    getClass: () => Routes,
    switchToHttp: () => ({ getRequest: () => ({}) }),
  } as unknown as ExecutionContext;
}

function guardWith(features: string[]): AccessGuard {
  const principal: AccessPrincipal = {
    tenantId,
    userId,
    loginId: 'EMP-0001',
    displayName: 'Ada',
    auth: { tenantId, userId, assignment: { level: 'corporate' } },
    scope: { branchIds: [], companyIds: [] },
    permissions: new Set(['workforce.employee.view', 'access.users.view']),
    branches: [],
    activeBranchId: null,
    accessExpiresAt: null,
    features: new Set(features),
    party: null,
  };
  const sessions = {
    authenticate: () => Promise.resolve(principal),
    catalogue,
  } as unknown as AccessService;
  return new AccessGuard(new Reflector(), sessions);
}

describe('the guard checks the plan before the role', () => {
  it('refuses a module outside the plan with ENT-003, though the role holds the key', async () => {
    await expect(
      guardWith(['food-ops']).canActivate(contextFor(Routes.prototype.workforce)),
    ).rejects.toMatchObject({
      code: 'ENT-003',
      status: 403,
      module: 'workforce',
      feature: 'core',
    });
  });

  it('lets a module in the plan through', async () => {
    await expect(guardWith(['core']).canActivate(contextFor(Routes.prototype.workforce))).resolves.toBe(
      true,
    );
  });

  it('keeps administration reachable on a plan with no features', async () => {
    await expect(guardWith([]).canActivate(contextFor(Routes.prototype.users))).resolves.toBe(true);
  });
});
