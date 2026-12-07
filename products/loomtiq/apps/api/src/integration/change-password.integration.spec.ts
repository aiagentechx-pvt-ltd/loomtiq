import 'reflect-metadata';
import type { INestApplication } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { createLocalJWKSet } from 'jose';
import { Client } from 'pg';
import { createAccessTokenVerifier } from '@loomtiq/auth';
import { uuidv7 } from '@loomtiq/db';
import {
  applyOrgSeed,
  createTestIssuer,
  useTestDatabase,
  type SeededTenant,
  type TestIssuer,
} from '@loomtiq/testing';
import {
  PasswordChangeRefusedError,
  type ChangePasswordRequest,
  type IdentityDirectory,
  type PolicyLevelData,
} from '@loomtiq/access';
import { passwordRulesSchema } from '@loomtiq/contracts';
import { orgScopeResolver } from '@loomtiq/org';
import { AppModule } from '../app.module';
import { applyApiVersionPrefix } from '../api-prefix';
import type { AppEnv } from '../env';

const database = useTestDatabase();
const clientId = 'loomtiq-web';
const webOrigin = 'http://127.0.0.1:4200';

interface Reply {
  status: number;
  text: string;
  body: Record<string, unknown> & { data?: unknown };
}

describe('change password and password rules', () => {
  const asked: ChangePasswordRequest[] = [];
  let refusal: PasswordChangeRefusedError | null = null;
  const identity: IdentityDirectory = {
    createLogin: () => Promise.reject(new Error('not used')),
    issueTemporaryPassword: () => Promise.reject(new Error('not used')),
    updateLogin: () => Promise.resolve(),
    discardLogin: () => Promise.resolve(),
    revokeSessions: () => Promise.resolve(),
    disableLogin: () => Promise.resolve(),
    enableLogin: () => Promise.resolve(),
    findLoginUserId: () => Promise.resolve(null),
    readPolicy: (): Promise<PolicyLevelData> =>
      Promise.resolve({
        id: uuidv7(),
        version: 1,
        updatedAt: new Date(),
        updatedBy: 'test',
        overrides: {},
        values: {
          'password.minLength': { value: 12, source: 'customer' },
          'password.upper': { value: true, source: 'customer' },
          'password.lower': { value: false, source: 'default' },
          'password.digit': { value: false, source: 'default' },
          'password.special': { value: false, source: 'default' },
          'password.historyCount': { value: 3, source: 'customer' },
        },
      }),
    savePolicy: () => Promise.reject(new Error('not used')),
    listNotices: () => Promise.reject(new Error('not used')),
    readNotice: () => Promise.reject(new Error('not used')),
    createNotice: () => Promise.reject(new Error('not used')),
    saveNotice: () => Promise.reject(new Error('not used')),
    changePassword: (input) => {
      asked.push(input);
      return refusal ? Promise.reject(refusal) : Promise.resolve();
    },
    takeSignInEvents: () => Promise.resolve([]),
    acknowledgeSignInEvents: () => Promise.resolve(),
    readPasswordChangedAt: () => Promise.resolve(null),
    countOtherSessions: () => Promise.resolve(0),
    endOtherSessions: () => Promise.resolve({ endedRefreshTokenIds: [] }),
    endSignIns: () => Promise.resolve(),
    checkUnlockPassword: () => Promise.reject(new Error('not used')),
  };
  let issuer: TestIssuer;
  let app: INestApplication;
  let baseUrl: string;

  function home(): SeededTenant {
    const tenant = database.fixture.tenants[0];
    if (!tenant) {
      throw new Error('the fixture needs a tenant');
    }
    return tenant;
  }

  async function sql(text: string, values: unknown[] = []): Promise<void> {
    const client = new Client({ connectionString: database.adminUrl });
    await client.connect();
    try {
      await client.query(text, values);
    } finally {
      await client.end();
    }
  }

  async function makeUser(code: string): Promise<{ id: string; token: () => Promise<string> }> {
    const tenant = home();
    const id = uuidv7();
    const roleId = uuidv7();
    await sql(
      `insert into access.app_user (id, tenant_id, employee_code, employee_code_key, display_name,
         created_by, updated_by)
       values ($1, $2, $3, lower($3), $4, $1, $1)`,
      [id, tenant.id, code, `Name of ${code}`],
    );
    await sql(
      `insert into access.role (id, tenant_id, code, name, created_by, updated_by)
       values ($1, $2, $3, $3, $4, $4)`,
      [roleId, tenant.id, `role-${code}`, id],
    );
    await sql(
      `insert into access.scope_assignment
         (id, tenant_id, user_id, role_id, level, created_by, updated_by)
       values ($1, $2, $3, $4, 'corporate', $3, $3)`,
      [uuidv7(), tenant.id, id, roleId],
    );
    return {
      id,
      token: () => issuer.issueAccessToken({ id, tenantId: tenant.id, loginId: code }),
    };
  }

  async function call(
    method: 'GET' | 'POST',
    path: string,
    bearer: string | null,
    body?: unknown,
  ): Promise<Reply> {
    const response = await fetch(`${baseUrl}${path}`, {
      method,
      headers: {
        ...(bearer === null ? {} : { authorization: `Bearer ${bearer}` }),
        ...(body === undefined ? {} : { 'content-type': 'application/json' }),
        'x-forwarded-for': '203.0.113.9, 10.0.0.1',
        'user-agent': 'vitest-agent',
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    const text = await response.text();
    return {
      status: response.status,
      text,
      body: text ? (JSON.parse(text) as Reply['body']) : {},
    };
  }

  beforeAll(async () => {
    issuer = await createTestIssuer();
    const verifier = createAccessTokenVerifier({
      issuer: issuer.issuer,
      accessAudience: issuer.audience,
      idTokenAudience: clientId,
      jwks: createLocalJWKSet(issuer.jwks()),
    });
    const env: AppEnv = {
      NODE_ENV: 'development',
      PORT: 0,
      DATABASE_URL: database.appUrl,
      IAM_BASE_URL: new URL(issuer.issuer).origin,
      iamIssuer: issuer.issuer,
      IAM_API_AUDIENCE: issuer.audience,
      IAM_WEB_CLIENT_ID: clientId,
      IAM_DISPLAY_NAME: 'loomtiq',
      AUTH_REDIRECT_URI: `${webOrigin}/auth/callback`,
      AUTH_POST_LOGOUT_REDIRECT_URI: `${webOrigin}/`,
      AUTH_WEB_ORIGIN: webOrigin,
      IAM_DATABASE_URL: 'postgresql://iam:iam@localhost:5432/iam',
      BETTER_AUTH_SECRET: 'local-only-iam-secret-change-me-now',
      sessionKey: Buffer.from('local-only-session-key-32-bytes!'),
    };
    app = await NestFactory.create(
      AppModule.register(env, {
        access: { verifier, resolver: orgScopeResolver(database.app), identity },
      }),
      { logger: false },
    );
    applyApiVersionPrefix(app);
    await app.listen(0, '127.0.0.1');
    const address = app.getHttpServer().address();
    if (address === null || typeof address === 'string') {
      throw new Error('The api did not bind a TCP port.');
    }
    baseUrl = `http://127.0.0.1:${address.port}`;
  });

  beforeEach(async () => {
    await database.reset();
    await applyOrgSeed(database.adminUrl, database.fixture);
    asked.length = 0;
    refusal = null;
  });

  afterAll(async () => {
    await app.close();
  });

  it('refuses both routes without a sign-in', async () => {
    const rules = await call('GET', '/auth/password-rules', null);
    expect(rules.status).toBe(401);
    expect(rules.body.code).toBe('AUTH-001');
    const change = await call('POST', '/auth/change-password', null, {
      currentPassword: 'a',
      newPassword: 'b',
    });
    expect(change.status).toBe(401);
    expect(change.body.code).toBe('AUTH-001');
    expect(asked).toEqual([]);
  });

  it('answers GET /auth/password-rules with the rules in force, and nothing else', async () => {
    const user = await makeUser('EMP-1');
    const reply = await call('GET', '/auth/password-rules', await user.token());
    expect(reply.status).toBe(200);
    expect(passwordRulesSchema.parse(reply.body.data)).toEqual({
      minLength: 12,
      upper: true,
      lower: false,
      digit: false,
      special: false,
      historyCount: 3,
    });
    expect(Object.keys(reply.body.data as object).sort()).toEqual([
      'digit',
      'historyCount',
      'lower',
      'minLength',
      'special',
      'upper',
    ]);
  });

  it('answers POST /auth/change-password with 204 and no body, for the signed-in user only', async () => {
    const user = await makeUser('EMP-2');
    const reply = await call('POST', '/auth/change-password', await user.token(), {
      currentPassword: 'old-password-1',
      newPassword: 'Brand-new-password-2',
      userId: uuidv7(),
    });
    expect(reply.status).toBe(204);
    expect(reply.text).toBe('');
    expect(asked).toHaveLength(1);
    expect(asked[0]).toMatchObject({
      userId: user.id,
      currentPassword: 'old-password-1',
      newPassword: 'Brand-new-password-2',
      // A bearer request has no browser session of its own, so every session ends.
      keepRefreshToken: null,
      // The header says 203.0.113.9; no proxy is trusted, so the socket's address is the client's.
      client: { ip: '127.0.0.1', userAgent: 'vitest-agent' },
    });
  });

  it('takes the address from the trusted proxy hop only, never from what a client sends', async () => {
    const user = await makeUser('EMP-6');
    const instance = app.getHttpAdapter().getInstance() as {
      set(name: string, value: unknown): void;
    };
    instance.set('trust proxy', 1);
    try {
      const reply = await call('POST', '/auth/change-password', await user.token(), {
        currentPassword: 'old-password-1',
        newPassword: 'Brand-new-password-2',
      });
      expect(reply.status).toBe(204);
      // 'x-forwarded-for: 203.0.113.9, 10.0.0.1': one trusted hop, so the entry from the right.
      expect(asked.at(-1)?.client.ip).toBe('10.0.0.1');
    } finally {
      instance.set('trust proxy', 0);
    }
  });

  it('answers 503 when IAM has too many password checks running', async () => {
    const user = await makeUser('EMP-7');
    refusal = new PasswordChangeRefusedError('busy', 'Too many password checks are in progress.');
    const reply = await call('POST', '/auth/change-password', await user.token(), {
      currentPassword: 'old-password-1',
      newPassword: 'Brand-new-password-2',
    });
    expect(reply.status).toBe(503);
  });

  it('refuses a wrong current password with WRITE-001 on currentPassword', async () => {
    const user = await makeUser('EMP-3');
    refusal = new PasswordChangeRefusedError(
      'current-password',
      'The current password is not correct.',
    );
    const reply = await call('POST', '/auth/change-password', await user.token(), {
      currentPassword: 'nope',
      newPassword: 'Brand-new-password-2',
    });
    expect(reply.status).toBe(400);
    expect(reply.body).toMatchObject({
      code: 'WRITE-001',
      fields: [{ field: 'currentPassword', message: 'access.password.error.current' }],
    });
  });

  it('lists every rule not met as WRITE-001 fields on newPassword', async () => {
    const user = await makeUser('EMP-4');
    refusal = new PasswordChangeRefusedError('rules', 'The new password does not meet the rules.', [
      { rule: 'too-short', message: 'The password must be at least 12 characters.' },
      { rule: 'no-upper', message: 'The password needs an upper-case letter.' },
    ]);
    const reply = await call('POST', '/auth/change-password', await user.token(), {
      currentPassword: 'old-password-1',
      newPassword: 'short',
    });
    expect(reply.status).toBe(400);
    expect(reply.body).toMatchObject({
      code: 'WRITE-001',
      fields: [
        { field: 'newPassword', message: 'access.password.rule.tooShort' },
        { field: 'newPassword', message: 'access.password.rule.noUpper' },
      ],
    });
  });

  it('refuses a request without both passwords as WRITE-001 before IAM is asked', async () => {
    const user = await makeUser('EMP-5');
    const reply = await call('POST', '/auth/change-password', await user.token(), {
      newPassword: 'Brand-new-password-2',
    });
    expect(reply.status).toBe(400);
    expect(reply.body.code).toBe('WRITE-001');
    expect(asked).toEqual([]);
  });
});
