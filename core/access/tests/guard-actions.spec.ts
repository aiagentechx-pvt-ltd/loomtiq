import 'reflect-metadata';
import type { ExecutionContext } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import {
  AuthErrorCode,
  PermissionCatalogue,
  permissionKey,
  REQUIRED_PERMISSION,
} from '@loomtiq/auth';
import { AccessGuard } from '../api/access.guard';
import { AdminController } from '../api/admin.controller';
import type { AccessPrincipal } from '../application/principal';
import type { AccessService } from '../application/session';
import { permissions } from '../domain/permissions';

const tenantId = '018f4d1a-7c3a-7b2a-8f1e-6c0a9b8d7e11';
const userId = '018f4d1a-7c3a-7b2a-8f1e-6c0a9b8d7e22';

/** Every admin route and the one key it must check. */
const routes: readonly (readonly [method: keyof AdminController, key: string])[] = [
  ['permissions', 'access.roles.view'],
  ['users', 'access.users.view'],
  ['user', 'access.users.view'],
  ['createUser', 'access.users.save'],
  ['updateUser', 'access.users.edit'],
  ['deactivateUser', 'access.users.edit'],
  ['reactivateUser', 'access.users.edit'],
  ['resetPassword', 'access.users.edit'],
  ['defaultBranch', 'access.users.edit'],
  ['accessRequests', 'access.users.view'],
  ['fulfilAccessRequest', 'access.users.save'],
  ['roles', 'access.roles.view'],
  ['role', 'access.roles.view'],
  ['rolePeople', 'access.users.view'],
  ['createRole', 'access.roles.save'],
  ['updateRole', 'access.roles.edit'],
  ['deactivateRole', 'access.roles.edit'],
  ['reactivateRole', 'access.roles.edit'],
];

const catalogue = new PermissionCatalogue();
catalogue.register(permissions);

function contextFor(method: keyof AdminController): ExecutionContext {
  const handler = AdminController.prototype[method] as unknown as () => void;
  return {
    getHandler: () => handler,
    getClass: () => AdminController,
    switchToHttp: () => ({ getRequest: () => ({}) }),
  } as unknown as ExecutionContext;
}

function guardFor(granted: readonly string[]): AccessGuard {
  const principal: AccessPrincipal = {
    tenantId,
    userId,
    loginId: 'EMP-0001',
    displayName: 'Ada',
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

describe('admin routes check their own action', () => {
  it('names every admin route in this table', () => {
    const handlers = Object.getOwnPropertyNames(AdminController.prototype).filter(
      (name) => name !== 'constructor',
    );
    expect(routes.map(([method]) => method).sort()).toEqual(handlers.sort());
  });

  it.each(routes)('%s requires %s', (method, key) => {
    const required = Reflect.getMetadata(
      REQUIRED_PERMISSION,
      AdminController.prototype[method] as unknown as () => void,
    ) as string | undefined;
    expect(required).toBe(key);
  });

  it.each(routes)('%s lets in a role holding only %s', async (method, key) => {
    await expect(guardFor([key]).canActivate(contextFor(method))).resolves.toBe(true);
  });

  it.each(routes)('%s refuses a role holding every other key but %s', async (method, key) => {
    const others = permissions.map((item) => permissionKey(item)).filter((item) => item !== key);
    await expect(guardFor(others).canActivate(contextFor(method))).rejects.toMatchObject({
      code: AuthErrorCode.missingPermission,
    });
  });

  it('refuses an update, deactivate and reactivate for view and save without edit', async () => {
    const viewAndSave = guardFor(['access.roles.view', 'access.roles.save']);
    for (const method of ['updateRole', 'deactivateRole', 'reactivateRole'] as const) {
      await expect(viewAndSave.canActivate(contextFor(method))).rejects.toMatchObject({
        code: AuthErrorCode.missingPermission,
      });
    }
    await expect(viewAndSave.canActivate(contextFor('createRole'))).resolves.toBe(true);
  });

  it('refuses a create for view and edit without save', async () => {
    const viewAndEdit = guardFor(['access.users.view', 'access.users.edit']);
    await expect(viewAndEdit.canActivate(contextFor('createUser'))).rejects.toMatchObject({
      code: AuthErrorCode.missingPermission,
    });
    await expect(viewAndEdit.canActivate(contextFor('updateUser'))).resolves.toBe(true);
  });

  it('refuses a read for save and edit without view', async () => {
    const writer = guardFor(['access.roles.save', 'access.roles.edit']);
    for (const method of ['roles', 'role', 'rolePeople', 'permissions'] as const) {
      await expect(writer.canActivate(contextFor(method))).rejects.toMatchObject({
        code: AuthErrorCode.missingPermission,
      });
    }
  });

  it('does not accept the retired manage key', async () => {
    const retired = guardFor(['access.users.manage', 'access.roles.manage']);
    for (const [method] of routes) {
      await expect(retired.canActivate(contextFor(method))).rejects.toMatchObject({
        code: AuthErrorCode.missingPermission,
      });
    }
  });
});
