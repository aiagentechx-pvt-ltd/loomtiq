import 'reflect-metadata';
import { RequestMethod } from '@nestjs/common';
import { METHOD_METADATA } from '@nestjs/common/constants';
import type { ExecutionContext } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import {
  AuthErrorCode,
  PermissionCatalogue,
  permissionKey,
  REQUIRED_PERMISSION,
} from '@loomtiq/auth';
import { AccessGuard } from '../api/access.guard';
import { PlanController } from '../api/plan.controller';
import type { AccessPrincipal } from '../application/principal';
import type { AccessService } from '../application/session';
import { permissions } from '../domain/permissions';

const tenantId = '018f4d1a-7c3a-7b2a-8f1e-6c0a9b8d7e11';
const userId = '018f4d1a-7c3a-7b2a-8f1e-6c0a9b8d7e22';

const catalogue = new PermissionCatalogue();
catalogue.register(permissions);

const handler = PlanController.prototype.plan as unknown as () => void;

function guardFor(granted: readonly string[]): AccessGuard {
  const principal: AccessPrincipal = {
    tenantId,
    userId,
    loginId: 'EMP-0001',
    displayName: 'Asha Rao',
    auth: { tenantId, userId, assignment: { level: 'corporate' } },
    scope: { branchIds: [], companyIds: [] },
    permissions: new Set(granted),
    branches: [],
    activeBranchId: null,
    accessExpiresAt: null,
    features: new Set(['core', 'food-ops']),
    party: null,
  };
  const sessions = {
    authenticate: () => Promise.resolve(principal),
    catalogue,
  } as unknown as AccessService;
  return new AccessGuard(new Reflector(), sessions);
}

const context = {
  getHandler: () => handler,
  getClass: () => PlanController,
  switchToHttp: () => ({ getRequest: () => ({}) }),
} as unknown as ExecutionContext;

describe('plan route', () => {
  it('is the only route, it only reads, and it checks access.plan.view', () => {
    const names = Object.getOwnPropertyNames(PlanController.prototype).filter(
      (name) => name !== 'constructor',
    );
    expect(names).toEqual(['plan']);
    expect(Reflect.getMetadata(METHOD_METADATA, handler)).toBe(RequestMethod.GET);
    expect(Reflect.getMetadata(REQUIRED_PERMISSION, handler)).toBe('access.plan.view');
  });

  it('has a view key in the setup group and no key that could write a plan', () => {
    const keys = permissions.map((item) => permissionKey(item));
    expect(keys).toContain('access.plan.view');
    expect(keys.filter((key) => key.startsWith('access.plan.'))).toEqual(['access.plan.view']);
    expect(permissions.find((item) => permissionKey(item) === 'access.plan.view')?.group).toBe(
      'setup',
    );
  });

  it('lets in a role holding only the view key', async () => {
    await expect(guardFor(['access.plan.view']).canActivate(context)).resolves.toBe(true);
  });

  it('refuses a role holding every other key', async () => {
    const others = permissions
      .map((item) => permissionKey(item))
      .filter((key) => key !== 'access.plan.view');
    await expect(guardFor(others).canActivate(context)).rejects.toMatchObject({
      code: AuthErrorCode.missingPermission,
    });
  });
});
