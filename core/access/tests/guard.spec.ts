import 'reflect-metadata';
import { HttpException, Post, type ExecutionContext } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { AuthError, AuthErrorCode, Authenticated, Public, RequirePermission } from '@loomtiq/auth';
import { supplierPortalErrors } from '@loomtiq/contracts';
import { AccessController } from '../api/access.controller';
import { AccessGuard } from '../api/access.guard';
import { PartyAllowed } from '../api/party-allowed';
import type { AccessPrincipal } from '../application/principal';
import { AccessService } from '../application/session';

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

class PortalController {
  @RequirePermission('purchasing.supplier-portal.view')
  view(): void {
    return undefined;
  }

  @RequirePermission('purchasing.expected-receipt.save')
  save(): void {
    return undefined;
  }
}

class SelfController {
  @Authenticated()
  @PartyAllowed()
  marked(): void {
    return undefined;
  }

  @Authenticated()
  unmarked(): void {
    return undefined;
  }

  @Post()
  @RequirePermission('purchasing.supplier-portal.save')
  write(): void {
    return undefined;
  }
}

@Authenticated()
@PartyAllowed()
class MarkedClassController {
  any(): void {
    return undefined;
  }
}

describe('AccessGuard for a supplier user (SUP-A03)', () => {
  const portalKeys = ['purchasing.supplier-portal.view', 'purchasing.supplier-portal.save'];
  const granted = new Set([...portalKeys, 'purchasing.expected-receipt.save']);
  let clock = new Date('2026-12-15T10:00:00.000Z');

  function principalOf(user: string, party: AccessPrincipal['party']): AccessPrincipal {
    return {
      tenantId,
      userId: user,
      loginId: 'SUP-0001.asha',
      displayName: 'Asha',
      auth: { tenantId, userId: user, assignment: { level: 'corporate' } },
      scope: { branchIds: [], companyIds: [] },
      permissions: granted,
      branches: [],
      activeBranchId: null,
      accessExpiresAt: null,
      features: new Set(['core', 'food-ops']),
      party,
    };
  }
  const uuidOf = (n: number): string =>
    `018f4d1a-7c3a-7b2a-8f1e-6c0a9b8d${n.toString(16).padStart(4, '0')}`;
  const supplier = { id: 'p1', code: 'SUP-0001', name: 'Supplier One' };

  /** The real service (so the real limiter and clock) with sign-in replaced by the principal. */
  function guardOf(
    who: AccessPrincipal | ((user: number | undefined) => AccessPrincipal),
    routeKeys: readonly string[] | null = portalKeys,
  ): AccessGuard {
    const deps = {
      catalogue: { has: () => true },
      identity: {},
      now: () => clock,
      supplierPortal: routeKeys ? { routeKeys } : undefined,
    } as unknown as ConstructorParameters<typeof AccessService>[0];
    const sessions = new AccessService(deps);
    vi.spyOn(sessions, 'authenticate').mockImplementation((request) => {
      // The test names the user in the user-agent header, the one request field it can carry.
      const agent = request.headers['user-agent'];
      const user = typeof agent === 'string' ? Number(agent) : undefined;
      return Promise.resolve(typeof who === 'function' ? who(user) : who);
    });
    return new AccessGuard(new Reflector(), sessions);
  }

  function call(
    type: { prototype: unknown },
    method: string,
    options: {
      request?: { method?: string; ip?: string; user?: number };
      headers?: Record<string, string>;
    } = {},
  ): ExecutionContext {
    const { request = {}, headers = {} } = options;
    const handler = (type.prototype as Record<string, () => void>)[method];
    if (!handler) {
      throw new Error(`Missing ${method}.`);
    }
    return {
      getHandler: () => handler,
      getClass: () => type,
      switchToHttp: () => ({
        getRequest: () => {
          const { user, ...rest } = request;
          return {
            method: 'GET',
            ip: '10.0.0.1',
            headers: user === undefined ? {} : { 'user-agent': String(user) },
            ...rest,
          };
        },
        getResponse: () => ({
          setHeader: (name: string, value: string) => {
            headers[name] = value;
          },
        }),
      }),
    } as unknown as ExecutionContext;
  }

  it('SUP-A03 TC1 a supplier user is refused a staff key its role holds and passes a portal key', async () => {
    const guard = guardOf(principalOf(uuidOf(1), supplier));
    await expect(guard.canActivate(call(PortalController, 'view'))).resolves.toBe(true);
    await expect(guard.canActivate(call(PortalController, 'save'))).rejects.toMatchObject({
      code: AuthErrorCode.missingPermission,
      message: expect.stringContaining('purchasing.expected-receipt.save') as string,
    });
  });

  it('SUP-A03 TC1 a supplier user reaches no permissioned route when the host passed no keys', async () => {
    const guard = guardOf(principalOf(uuidOf(1), supplier), null);
    await expect(guard.canActivate(call(PortalController, 'view'))).rejects.toMatchObject({
      code: AuthErrorCode.missingPermission,
    });
  });

  it('SUP-A03 TC1 staff keep the staff key', async () => {
    const guard = guardOf(principalOf(uuidOf(1), null));
    await expect(guard.canActivate(call(PortalController, 'save'))).resolves.toBe(true);
  });

  it('SUP-A03 TC2 a supplier user passes a marked self-service route and not an unmarked one', async () => {
    const guard = guardOf(principalOf(uuidOf(1), supplier));
    await expect(guard.canActivate(call(SelfController, 'marked'))).resolves.toBe(true);
    await expect(guard.canActivate(call(MarkedClassController, 'any'))).resolves.toBe(true);
    await expect(guard.canActivate(call(SelfController, 'unmarked'))).rejects.toMatchObject({
      code: AuthErrorCode.missingPermission,
    });
  });

  it('SUP-A03 TC2 staff pass both the marked and the unmarked route', async () => {
    const guard = guardOf(principalOf(uuidOf(1), null));
    await expect(guard.canActivate(call(SelfController, 'marked'))).resolves.toBe(true);
    await expect(guard.canActivate(call(SelfController, 'unmarked'))).resolves.toBe(true);
  });

  async function refusal(promise: Promise<boolean>): Promise<HttpException> {
    const error: unknown = await promise.then(
      () => null,
      (thrown: unknown) => thrown,
    );
    if (!(error instanceof HttpException)) {
      throw new Error('Expected an HttpException.');
    }
    return error;
  }

  it('SUP-A03 TC3 the 121st request of a supplier user in a minute gets 429 and the next minute passes', async () => {
    clock = new Date('2026-12-15T10:00:10.000Z');
    const guard = guardOf(principalOf(uuidOf(2), supplier));
    for (let n = 0; n < 120; n += 1) {
      await guard.canActivate(call(PortalController, 'view'));
    }
    clock = new Date('2026-12-15T10:00:30.000Z');
    const headers: Record<string, string> = {};
    const error = await refusal(guard.canActivate(call(PortalController, 'view', { headers })));
    expect(error.getStatus()).toBe(429);
    expect(error.getResponse()).toEqual(supplierPortalErrors.rateLimited);
    expect(headers['Retry-After']).toBe('40');
    clock = new Date('2026-12-15T10:01:10.000Z');
    await expect(guard.canActivate(call(PortalController, 'view'))).resolves.toBe(true);
  });

  it('SUP-A03 TC3 the 21st write of a supplier user in a minute gets 429', async () => {
    clock = new Date('2026-12-15T11:00:00.000Z');
    const guard = guardOf(principalOf(uuidOf(3), supplier));
    for (let n = 0; n < 20; n += 1) {
      await guard.canActivate(call(SelfController, 'write', { request: { method: 'POST' } }));
    }
    const error = await refusal(
      guard.canActivate(call(SelfController, 'write', { request: { method: 'POST' } })),
    );
    expect(error.getStatus()).toBe(429);
    await expect(guard.canActivate(call(PortalController, 'view'))).resolves.toBe(true);
  });

  it('SUP-A03 TC3 the 601st request from one address across supplier users gets 429', async () => {
    clock = new Date('2026-12-15T12:00:00.000Z');
    const guard = guardOf((user) => principalOf(uuidOf(user ?? 0), supplier));
    const viewAs = (user: number, ip: string): Promise<boolean> =>
      guard.canActivate(call(PortalController, 'view', { request: { ip, user } }));
    for (let user = 10; user < 16; user += 1) {
      for (let n = 0; n < 100; n += 1) {
        await viewAs(user, '10.9.9.9');
      }
    }
    const error = await refusal(viewAs(20, '10.9.9.9'));
    expect(error.getStatus()).toBe(429);
    await expect(viewAs(20, '10.9.9.8')).resolves.toBe(true);
  });

  it('SUP-A03 TC2 a supplier user passes the four access self-service routes and not the branch-access request', async () => {
    const guard = guardOf(principalOf(uuidOf(5), supplier));
    for (const method of ['switchBranch', 'setDefaultBranch', 'endOtherSessions', 'branchAccess']) {
      await expect(guard.canActivate(call(AccessController, method))).resolves.toBe(true);
    }
    await expect(
      guard.canActivate(call(AccessController, 'requestBranchAccess')),
    ).rejects.toMatchObject({ code: AuthErrorCode.missingPermission });
  });

  it('SUP-A03 TC3 staff are never limited', async () => {
    clock = new Date('2026-12-15T13:00:00.000Z');
    const guard = guardOf(principalOf(uuidOf(4), null));
    for (let n = 0; n < 700; n += 1) {
      await guard.canActivate(call(SelfController, 'write', { request: { method: 'POST' } }));
    }
    await expect(
      guard.canActivate(call(SelfController, 'write', { request: { method: 'POST' } })),
    ).resolves.toBe(true);
  });
});
