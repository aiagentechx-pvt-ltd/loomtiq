import { ServiceUnavailableException } from '@nestjs/common';
import { eq } from 'drizzle-orm';
import { PermissionCatalogue, permissionKey } from '@loomtiq/auth';
import { uuidv7, type AppDatabase } from '@loomtiq/db';
import { useTestDatabase } from '@loomtiq/testing';
import { withScopedTransaction, type ScopeResolver } from '@loomtiq/tenancy';
import { WriteError, WriteErrorCode, type WriteCaller } from '@loomtiq/write';
import type { SecurityEventPageData } from '@loomtiq/contracts';
import type { AdminDeps, AdminPrincipal } from '../../application/admin';
import {
  PasswordChangeRefusedError,
  type ChangePasswordRequest,
  type IdentityDirectory,
  type PolicyLevelData,
  type SignInEventData,
} from '../../application/identity';
import { changeOwnPassword, readPasswordRules } from '../../application/password';
import type { AccessPrincipal } from '../../application/principal';
import { listSecurityEvents } from '../../application/security-events';
import { recordSignInEvent } from '../../application/sign-in-events';
import { permissions, securityEventsView, signInEventEdit } from '../../domain/permissions';
import { browserSession } from '../../infra/schema';
import { insertSession, insertUser } from '../../infra/repository';
import { PRODUCT_KEY } from '../product-key';

const database = useTestDatabase();

describe('change password and sign-in events', () => {
  const catalogue = new PermissionCatalogue();
  catalogue.register(permissions);
  const resolver: ScopeResolver = {
    resolve: () => Promise.resolve({ branchIds: [], companyIds: [] }),
  };
  const calls: ChangePasswordRequest[] = [];
  let refusal: PasswordChangeRefusedError | null = null;
  let policyValues: PolicyLevelData['values'] = {};
  const identity = {
    changePassword: (input: ChangePasswordRequest) => {
      calls.push(input);
      return refusal ? Promise.reject(refusal) : Promise.resolve();
    },
    readPolicy: (): Promise<PolicyLevelData> =>
      Promise.resolve({
        id: uuidv7(),
        version: 0,
        updatedAt: new Date(0),
        updatedBy: '',
        overrides: {},
        values: policyValues,
      }),
  } as unknown as IdentityDirectory;

  beforeEach(async () => {
    await database.reset();
    calls.length = 0;
    refusal = null;
    policyValues = {};
  });

  function scoped<T>(
    tenantId: string,
    userId: string,
    run: (tx: AppDatabase) => Promise<T>,
  ): Promise<T> {
    return withScopedTransaction(
      database.app,
      { tenantId, userId, assignment: { level: 'corporate' } },
      resolver,
      run,
    );
  }

  async function seedUser(tenantId: string, code: string): Promise<string> {
    const userId = uuidv7();
    await scoped(tenantId, userId, (tx) =>
      insertUser(tx, { tenantId, userId, loginId: code, displayName: `Name ${code}` }),
    );
    return userId;
  }

  async function seedSession(tenantId: string, userId: string): Promise<string> {
    const id = uuidv7();
    await scoped(tenantId, userId, (tx) =>
      insertSession(tx, {
        id,
        tenantId,
        userId,
        refreshTokenSeal: 'sealed-refresh',
        idTokenSeal: 'sealed-id',
        accessExpiresAt: new Date(Date.now() + 600_000),
        channel: 'web',
        keepSignedIn: false,
        at: new Date(),
      }),
    );
    return id;
  }

  function sessionIds(tenantId: string, userId: string): Promise<string[]> {
    return scoped(tenantId, userId, (tx) =>
      tx
        .select({ id: browserSession.id })
        .from(browserSession)
        .where(eq(browserSession.userId, userId))
        .then((rows) => rows.map((row) => row.id)),
    );
  }

  function principalOf(
    tenantId: string,
    userId: string,
    sessionId: string | null,
  ): AccessPrincipal {
    return {
      tenantId,
      userId,
      loginId: 'EMP-ADA',
      displayName: 'Ada',
      auth: { tenantId, userId, assignment: { level: 'corporate' } },
      scope: { branchIds: [], companyIds: [] },
      permissions: new Set(),
      branches: [],
      activeBranchId: null,
      accessExpiresAt: null,
      features: new Set(),
      party: null,
      sessionId,
    };
  }

  const deps = () => ({ db: database.app, catalogue, resolver, identity });
  const client = { ip: '203.0.113.7', userAgent: 'vitest' };

  async function change(
    principal: AccessPrincipal,
    body: unknown,
    from: { sessionId: string | null; refreshToken: string | null } = {
      sessionId: principal.sessionId ?? null,
      refreshToken: 'refresh-in-use',
    },
  ) {
    return changeOwnPassword(deps(), principal, body, { ...from, client });
  }

  async function failure(run: Promise<unknown>): Promise<WriteError> {
    const error = await run.then(
      () => null,
      (caught: unknown) => caught,
    );
    expect(error).toBeInstanceOf(WriteError);
    return error as WriteError;
  }

  describe('POST /auth/change-password', () => {
    it('ends the other sessions, keeps this one, tells IAM which token to keep, and audits without the password', async () => {
      const tenantId = uuidv7();
      const userId = await seedUser(tenantId, 'EMP-ADA');
      const mine = await seedSession(tenantId, userId);
      await seedSession(tenantId, userId);
      await seedSession(tenantId, userId);

      await change(principalOf(tenantId, userId, mine), {
        currentPassword: 'old-password-1',
        newPassword: 'brand-new-password-2',
      });

      expect(await sessionIds(tenantId, userId)).toEqual([mine]);
      expect(calls).toEqual([
        {
          userId,
          currentPassword: 'old-password-1',
          newPassword: 'brand-new-password-2',
          keepRefreshToken: 'refresh-in-use',
          client,
        },
      ]);
      const events = await listEvents(tenantId, userId, { activity: 'password-change' });
      expect(events.rows).toHaveLength(1);
      expect(events.rows[0]).toMatchObject({
        employeeCode: 'EMP-ADA',
        activity: 'password-change',
        detail: 'Password changed by the employee',
        changes: [{ label: 'Reason', before: null, after: 'Changed by the employee' }],
      });
      const everything = JSON.stringify(events);
      expect(everything).not.toContain('old-password-1');
      expect(everything).not.toContain('brand-new-password-2');
    });

    it('ends every session when the request carries no browser session of its own', async () => {
      const tenantId = uuidv7();
      const userId = await seedUser(tenantId, 'EMP-BEE');
      await seedSession(tenantId, userId);
      await change(
        principalOf(tenantId, userId, null),
        { currentPassword: 'old-password-1', newPassword: 'brand-new-password-2' },
        { sessionId: null, refreshToken: null },
      );
      expect(await sessionIds(tenantId, userId)).toEqual([]);
      expect(calls[0]?.keepRefreshToken).toBeNull();
    });

    it('refuses a wrong current password on currentPassword alone, and changes nothing', async () => {
      const tenantId = uuidv7();
      const userId = await seedUser(tenantId, 'EMP-CAL');
      const mine = await seedSession(tenantId, userId);
      const other = await seedSession(tenantId, userId);
      refusal = new PasswordChangeRefusedError(
        'current-password',
        'The current password is not correct.',
      );
      const error = await failure(
        change(principalOf(tenantId, userId, mine), {
          currentPassword: 'wrong',
          newPassword: 'brand-new-password-2',
        }),
      );
      expect(error.code).toBe(WriteErrorCode.invalid);
      expect(error.fields).toEqual([
        { field: 'currentPassword', message: 'access.password.error.current' },
      ]);
      // The other session was not ended and nothing was audited: the write rolled back.
      expect((await sessionIds(tenantId, userId)).sort()).toEqual([mine, other].sort());
      const events = await listEvents(tenantId, userId, { activity: 'password-change' });
      expect(events.rows).toEqual([]);
    });

    it('lists every rule not met as a field of newPassword', async () => {
      const tenantId = uuidv7();
      const userId = await seedUser(tenantId, 'EMP-DEV');
      refusal = new PasswordChangeRefusedError(
        'rules',
        'The new password does not meet the rules.',
        [
          { rule: 'too-short', message: 'The password must be at least 12 characters.' },
          { rule: 'no-digit', message: 'The password needs a digit.' },
          { rule: 'recently-used', message: 'Choose a password you have not used recently.' },
        ],
      );
      const error = await failure(
        change(principalOf(tenantId, userId, null), {
          currentPassword: 'old-password-1',
          newPassword: 'short',
        }),
      );
      expect(error.code).toBe(WriteErrorCode.invalid);
      expect(error.fields).toEqual([
        { field: 'newPassword', message: 'access.password.rule.tooShort' },
        { field: 'newPassword', message: 'access.password.rule.noDigit' },
        { field: 'newPassword', message: 'access.password.rule.recentlyUsed' },
      ]);
    });

    it('answers 503 when IAM has too many password checks running, and changes nothing', async () => {
      const tenantId = uuidv7();
      const userId = await seedUser(tenantId, 'EMP-BUSY');
      const mine = await seedSession(tenantId, userId);
      const other = await seedSession(tenantId, userId);
      refusal = new PasswordChangeRefusedError('busy', 'Too many password checks are in progress.');
      await expect(
        change(principalOf(tenantId, userId, mine), {
          currentPassword: 'old-password-1',
          newPassword: 'brand-new-password-2',
        }),
      ).rejects.toBeInstanceOf(ServiceUnavailableException);
      expect((await sessionIds(tenantId, userId)).sort()).toEqual([mine, other].sort());
    });

    it('refuses a body without both passwords before asking IAM', async () => {
      const tenantId = uuidv7();
      const userId = await seedUser(tenantId, 'EMP-EVE');
      const error = await failure(
        change(principalOf(tenantId, userId, null), { currentPassword: '' }),
      );
      expect(error.code).toBe(WriteErrorCode.invalid);
      expect(error.fields?.map((item) => item.field).sort()).toEqual([
        'currentPassword',
        'newPassword',
      ]);
      expect(calls).toEqual([]);
    });

    it('does not take a user id, tenant or branch from the body', async () => {
      const tenantId = uuidv7();
      const userId = await seedUser(tenantId, 'EMP-FAY');
      await change(principalOf(tenantId, userId, null), {
        currentPassword: 'old-password-1',
        newPassword: 'brand-new-password-2',
        userId: uuidv7(),
        tenantId: uuidv7(),
      });
      expect(calls[0]?.userId).toBe(userId);
    });
  });

  describe('GET /auth/password-rules', () => {
    it('answers with the customer policy values for the password', async () => {
      policyValues = {
        'password.minLength': { value: 12, source: 'customer' },
        'password.upper': { value: true, source: 'customer' },
        'password.lower': { value: false, source: 'default' },
        'password.digit': { value: true, source: 'customer' },
        'password.special': { value: false, source: 'default' },
        'password.historyCount': { value: 5, source: 'customer' },
      };
      expect(await readPasswordRules({ identity }, { tenantId: uuidv7() })).toEqual({
        data: {
          minLength: 12,
          upper: true,
          lower: false,
          digit: true,
          special: false,
          historyCount: 5,
        },
      });
    });
  });

  describe('sign-in events in the security audit log', () => {
    const systemCaller = (tenantId: string): WriteCaller => {
      const key = permissionKey(signInEventEdit);
      const actorId = uuidv7();
      return {
        db: database.app,
        catalogue,
        resolver,
        auth: { tenantId, userId: actorId, assignment: { level: 'corporate' } },
        granted: new Set([key]),
        scope: { branchIds: [], companyIds: [] },
        actor: { type: 'system', id: actorId, label: 'system: sign-in events' },
      };
    };

    const event = (over: Partial<SignInEventData>): SignInEventData => ({
      id: uuidv7(),
      organizationId: '',
      at: new Date(),
      outcome: 'failure',
      category: 'wrong-password',
      userId: null,
      ip: '198.51.100.4',
      userAgent: 'Mozilla/5.0',
      ...over,
    });

    it('writes a login for a success, with the client address and browser', async () => {
      const tenantId = uuidv7();
      const userId = await seedUser(tenantId, 'EMP-GIA');
      const viewer = await seedUser(tenantId, 'EMP-VIEW');
      expect(
        await recordSignInEvent(
          systemCaller(tenantId),
          event({ organizationId: tenantId, outcome: 'success', category: null, userId }),
        ),
      ).toBe('written');
      const rows = (await listEvents(tenantId, viewer, { activity: 'login' })).rows;
      expect(rows).toHaveLength(1);
      expect(rows[0]).toMatchObject({
        employeeCode: 'EMP-GIA',
        employeeName: 'Name EMP-GIA',
        activity: 'login',
        detail: 'Signed in',
        changes: [],
        client: { ip: '198.51.100.4', userAgent: 'Mozilla/5.0' },
      });
    });

    it('writes a failed login with its category, naming the employee only when the code exists', async () => {
      const tenantId = uuidv7();
      const userId = await seedUser(tenantId, 'EMP-HAL');
      const viewer = await seedUser(tenantId, 'EMP-VIEW');
      const caller = systemCaller(tenantId);
      await recordSignInEvent(
        caller,
        event({ organizationId: tenantId, userId, category: 'wrong-password' }),
      );
      await recordSignInEvent(
        caller,
        event({ organizationId: tenantId, userId: null, category: 'unknown-code' }),
      );
      await recordSignInEvent(
        caller,
        event({ organizationId: tenantId, userId, outcome: 'throttled', category: 'throttled' }),
      );
      const rows = (await listEvents(tenantId, viewer, { activity: 'failed-login' })).rows;
      expect(rows).toHaveLength(3);
      const byDetail = (text: string) => rows.find((row) => row.detail.includes(text));
      expect(byDetail('wrong password')).toMatchObject({
        employeeCode: 'EMP-HAL',
        changes: [{ label: 'Reason', before: null, after: 'Wrong password' }],
      });
      expect(byDetail('unknown employee code')).toMatchObject({
        employeeCode: null,
        employeeName: null,
        changes: [{ label: 'Reason', before: null, after: 'Unknown employee code' }],
      });
      expect(byDetail('too many attempts')).toMatchObject({ employeeCode: 'EMP-HAL' });
      // The employee filter finds the known person's failures and never the unknown code's.
      const filtered = (
        await listEvents(tenantId, viewer, { activity: 'failed-login', employeeCode: 'emp-hal' })
      ).rows;
      expect(filtered).toHaveLength(2);
    });

    it('writes an event once however often IAM delivers it', async () => {
      const tenantId = uuidv7();
      const viewer = await seedUser(tenantId, 'EMP-VIEW');
      const same = event({ organizationId: tenantId, userId: null, category: 'unknown-code' });
      expect(await recordSignInEvent(systemCaller(tenantId), same)).toBe('written');
      expect(await recordSignInEvent(systemCaller(tenantId), same)).toBe('already-written');
      const rows = (await listEvents(tenantId, viewer, { activity: 'failed-login' })).rows;
      expect(rows).toHaveLength(1);
    });

    it('refuses a caller that does not hold the internal key', async () => {
      const tenantId = uuidv7();
      const caller = { ...systemCaller(tenantId), granted: new Set<string>() };
      await expect(recordSignInEvent(caller, event({ organizationId: tenantId }))).rejects.toThrow(
        /permission/i,
      );
    });

    it("keeps one customer's events out of another customer's log", async () => {
      const first = uuidv7();
      const second = uuidv7();
      const viewerSecond = await seedUser(second, 'EMP-VIEW');
      await recordSignInEvent(
        systemCaller(first),
        event({ organizationId: first, userId: null, category: 'unknown-code' }),
      );
      expect((await listEvents(second, viewerSecond, {})).rows).toEqual([]);
    });
  });

  /** The log as a corporate administrator with the view key reads it. */
  async function listEvents(
    tenantId: string,
    userId: string,
    query: Record<string, unknown>,
  ): Promise<SecurityEventPageData> {
    const adminDeps: AdminDeps = {
      db: database.app,
      catalogue,
      resolver,
      identity,
      productKey: PRODUCT_KEY,
      businessToday: () => Promise.resolve('2026-11-22'),
    };
    const principal: AdminPrincipal = {
      loginId: 'EMP-VIEW',
      permissions: new Set([permissionKey(securityEventsView)]),
      auth: { tenantId, userId, assignment: { level: 'corporate' } },
      scope: { branchIds: [], companyIds: [] },
    };
    const result = await listSecurityEvents(adminDeps, principal, {
      from: new Date(Date.now() - 3_600_000).toISOString(),
      to: new Date(Date.now() + 3_600_000).toISOString(),
      page: 1,
      pageSize: 100,
      ...query,
    });
    return result.data;
  }
});
