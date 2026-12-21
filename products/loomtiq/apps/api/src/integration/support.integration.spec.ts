import 'reflect-metadata';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { INestApplication } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { createLocalJWKSet } from 'jose';
import { Client } from 'pg';
import { createAccessTokenVerifier } from '@loomtiq/auth';
import { uuidv7 } from '@loomtiq/db';
import { LocalObjectStorage } from '@loomtiq/files';
import {
  applyOrgSeed,
  createTestIssuer,
  useTestDatabase,
  type SeededTenant,
  type TestIssuer,
} from '@loomtiq/testing';
import type { IdentityDirectory } from '@loomtiq/access';
import { orgScopeResolver } from '@loomtiq/org';
import { ticketListSchema, ticketSchema } from '@loomtiq/contracts';
import { AppModule } from '../app.module';
import { applyApiVersionPrefix } from '../api-prefix';
import type { AppEnv } from '../env';

const database = useTestDatabase();
const clientId = 'loomtiq-web';
const webOrigin = 'http://127.0.0.1:4200';

const STAFF = ['support.tickets.view', 'support.tickets.save'];
const DESK = [...STAFF, 'support.desk.view', 'support.desk.edit'];
const FILE_BYTES = new TextEncoder().encode('stack trace: boom');

interface Reply {
  status: number;
  headers: Headers;
  text: string;
  body: Record<string, unknown> & { data?: unknown };
}

const identity: IdentityDirectory = {
  createLogin: () => Promise.reject(new Error('not used')),
  issueTemporaryPassword: () => Promise.reject(new Error('not used')),
  updateLogin: () => Promise.resolve(),
  discardLogin: () => Promise.resolve(),
  revokeSessions: () => Promise.resolve(),
  disableLogin: () => Promise.resolve(),
  enableLogin: () => Promise.resolve(),
  findLoginUserId: () => Promise.resolve(null),
  readPolicy: () => Promise.reject(new Error('not used')),
  savePolicy: () => Promise.reject(new Error('not used')),
  listNotices: () => Promise.reject(new Error('not used')),
  readNotice: () => Promise.reject(new Error('not used')),
  createNotice: () => Promise.reject(new Error('not used')),
  saveNotice: () => Promise.reject(new Error('not used')),
  changePassword: () => Promise.reject(new Error('passwords are not used here')),
  takeSignInEvents: () => Promise.resolve([]),
  acknowledgeSignInEvents: () => Promise.resolve(),
  readPasswordChangedAt: () => Promise.resolve(null),
  countOtherSessions: () => Promise.resolve(0),
  endOtherSessions: () => Promise.resolve({ endedRefreshTokenIds: [] }),
  endSignIns: () => Promise.resolve(),
  checkUnlockPassword: () => Promise.reject(new Error('not used')),
};

describe('support tickets over HTTP', () => {
  let issuer: TestIssuer;
  let app: INestApplication;
  let baseUrl: string;
  let root: string;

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

  /** A user in the home tenant whose one role holds `keys`, at the first branch or corporate. */
  async function makeUser(
    code: string,
    keys: readonly string[],
    level: 'branch' | 'corporate' = 'branch',
  ): Promise<() => Promise<string>> {
    const tenant = home();
    const id = uuidv7();
    const roleId = uuidv7();
    const branch = tenant.branches[0];
    if (!branch) {
      throw new Error('the fixture needs a branch');
    }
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
    for (const key of keys) {
      await sql(
        `insert into access.role_permission (id, tenant_id, role_id, permission_key, created_by, updated_by)
         values ($1, $2, $3, $4, $5, $5)`,
        [uuidv7(), tenant.id, roleId, key, id],
      );
    }
    await sql(
      `insert into access.scope_assignment
         (id, tenant_id, user_id, role_id, level, branch_id, created_by, updated_by)
       values ($1, $2, $3, $4, $5, $6, $3, $3)`,
      [uuidv7(), tenant.id, id, roleId, level, level === 'branch' ? branch.id : null],
    );
    return () => issuer.issueAccessToken({ id, tenantId: tenant.id, loginId: code });
  }

  async function call(
    method: string,
    path: string,
    bearer: string | null,
    options: {
      body?: unknown;
      bytes?: Uint8Array<ArrayBuffer>;
      headers?: Record<string, string>;
    } = {},
  ): Promise<Reply> {
    const response = await fetch(`${baseUrl}${path}`, {
      method,
      redirect: 'manual',
      headers: {
        ...(bearer ? { authorization: `Bearer ${bearer}` } : {}),
        ...(options.body === undefined ? {} : { 'content-type': 'application/json' }),
        ...options.headers,
      },
      ...(options.body === undefined
        ? options.bytes
          ? { body: options.bytes }
          : {}
        : { body: JSON.stringify(options.body) }),
    });
    const text = Buffer.from(await response.arrayBuffer()).toString('utf8');
    let body: Reply['body'] = {};
    try {
      body = text ? (JSON.parse(text) as Reply['body']) : {};
    } catch {
      body = {};
    }
    return { status: response.status, headers: response.headers, text, body };
  }

  /** The three upload steps against local files, as the screen runs them. */
  async function uploadFile(bearer: string, name = 'screenshot.txt'): Promise<string> {
    const started = await call('POST', '/v1/files/uploads', bearer, {
      body: { name, contentType: 'text/plain', size: FILE_BYTES.length },
    });
    expect(started.status).toBe(200);
    const ticket = started.body.data as { uploadId: string; url: string };
    const put = await call('PUT', `/v1${ticket.url}`, bearer, {
      bytes: FILE_BYTES,
      headers: { 'content-type': 'text/plain' },
    });
    expect(put.status).toBe(204);
    const done = await call('POST', `/v1/files/uploads/${ticket.uploadId}/complete`, bearer);
    expect(done.status).toBe(200);
    return ticket.uploadId;
  }

  beforeAll(async () => {
    issuer = await createTestIssuer();
    root = await mkdtemp(join(tmpdir(), 'loomtiq-api-support-'));
    const local = new LocalObjectStorage({ root, signingKey: Buffer.alloc(32, 7) });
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
        files: { storage: { storage: local, presigner: local, local } },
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
  });

  afterAll(async () => {
    await app.close();
    await rm(root, { recursive: true, force: true });
  });

  it('raises a ticket with an attachment, lists it and opens the file', async () => {
    const raiser = await (await makeUser('SUP-1', STAFF))();
    const file = await uploadFile(raiser, 'trace.txt');

    const raised = await call('POST', '/v1/support/tickets', raiser, {
      body: {
        module: 'workforce',
        category: 'transaction-error',
        priority: 'high',
        description: 'Saving an employee fails with a server error.',
        attachmentIds: [file],
      },
      headers: {
        referer: `${webOrigin}/workforce/employees/EMP-9?tab=exit`,
        'x-request-id': 'req-123',
      },
    });
    expect(raised.status).toBe(200);
    const ticket = ticketSchema.parse(raised.body.data);
    expect(ticket.number).toMatch(/^TKT\d{2}\/[^/]+\/1$/);
    expect(ticket.employee).toEqual({ code: 'SUP-1', name: 'Name of SUP-1' });
    expect(ticket.moduleLabel).toBe('Workforce');
    expect(ticket.context).toEqual({
      screen: '/workforce/employees/EMP-9',
      recordRef: null,
      requestId: 'req-123',
    });
    expect(ticket.attachments.map((item) => [item.id, item.name])).toEqual([[file, 'trace.txt']]);

    const mine = await call('GET', '/v1/support/tickets?scope=mine&page=1&pageSize=25', raiser);
    expect(mine.status).toBe(200);
    expect(ticketListSchema.parse(mine.body.data).rows.map((row) => row.id)).toEqual([ticket.id]);
    expect((await call('GET', `/v1/support/tickets/${ticket.id}`, raiser)).status).toBe(200);

    const download = await call('GET', `/v1/support/tickets/${ticket.id}/attachments/${file}`, raiser);
    expect(download.status).toBe(200);
    expect(download.text).toBe('stack trace: boom');
    expect(download.headers.get('content-type')).toBe('text/plain');
    expect(download.headers.get('content-disposition')).toBe(
      `attachment; filename="trace.txt"; filename*=UTF-8''trace.txt`,
    );
    expect(download.headers.get('x-content-type-options')).toBe('nosniff');
    expect(download.headers.get('cache-control')).toBe('private, no-store');
  });

  it('refuses a bad ticket with WRITE-001 on the field, as the screen places it', async () => {
    const raiser = await (await makeUser('SUP-1', STAFF))();
    const refused = await call('POST', '/v1/support/tickets', raiser, {
      body: {
        module: 'workforce',
        category: 'other',
        priority: 'low',
        description: 'short',
        attachmentIds: [uuidv7()],
      },
    });
    expect(refused.status).toBe(400);
    expect(refused.body.code).toBe('WRITE-001');
    const fields = (refused.body.fields as { field: string }[]).map((item) => item.field).sort();
    expect(fields).toEqual(['description']);
  });

  it('answers a file that is not the raiser own with WRITE-001 on attachmentIds', async () => {
    const raiser = await (await makeUser('SUP-1', STAFF))();
    const colleague = await (await makeUser('SUP-2', STAFF))();
    const theirs = await uploadFile(colleague);
    const refused = await call('POST', '/v1/support/tickets', raiser, {
      body: {
        module: 'workforce',
        category: 'other',
        priority: 'low',
        description: 'A description that is long enough.',
        attachmentIds: [theirs],
      },
    });
    expect(refused.status).toBe(400);
    expect((refused.body.fields as { field: string }[]).map((item) => item.field)).toEqual([
      'attachmentIds',
    ]);
  });

  it('lets only the raiser and the desk download, and the desk change the status', async () => {
    const raiserToken = await makeUser('SUP-1', STAFF);
    const colleagueToken = await makeUser('SUP-2', STAFF);
    const agentToken = await makeUser('DESK-1', DESK, 'corporate');
    const [raiser, colleague, agent] = [
      await raiserToken(),
      await colleagueToken(),
      await agentToken(),
    ];
    const file = await uploadFile(raiser);
    const raised = await call('POST', '/v1/support/tickets', raiser, {
      body: {
        module: 'workforce',
        category: 'access',
        priority: 'medium',
        description: 'I cannot open the employee screen.',
        attachmentIds: [file],
      },
    });
    const ticket = ticketSchema.parse(raised.body.data);
    const path = `/v1/support/tickets/${ticket.id}/attachments/${file}`;

    expect((await call('GET', path, raiser)).status).toBe(200);
    expect((await call('GET', path, agent)).status).toBe(200);
    const other = await call('GET', path, colleague);
    expect(other.status).toBe(404);
    expect(other.body.code).toBe('WRITE-002');
    expect((await call('GET', path, null)).status).toBe(401);
    expect((await call('GET', `/v1/support/tickets/${ticket.id}`, colleague)).status).toBe(404);

    const all = await call('GET', '/v1/support/tickets?scope=all', agent);
    expect(all.status).toBe(200);
    expect(ticketListSchema.parse(all.body.data).total).toBe(1);
    const denied = await call('GET', '/v1/support/tickets?scope=all', raiser);
    expect(denied.status).toBe(403);
    expect(denied.body.code).toBe('AUTH-005');

    const refusedChange = await call('POST', `/v1/support/tickets/${ticket.id}/status`, raiser, {
      body: { status: 'closed', note: '', version: 1 },
    });
    expect(refusedChange.status).toBe(403);

    const changed = await call('POST', `/v1/support/tickets/${ticket.id}/status`, agent, {
      body: { status: 'in-progress', note: '', version: 1 },
    });
    expect(changed.status).toBe(200);
    expect(ticketSchema.parse(changed.body.data)).toMatchObject({
      status: 'in-progress',
      version: 2,
    });

    const stale = await call('POST', `/v1/support/tickets/${ticket.id}/status`, agent, {
      body: { status: 'resolved', note: 'late', version: 1 },
    });
    expect(stale.status).toBe(409);
    expect(stale.body.code).toBe('WRITE-003');
    const conflict = stale.body.conflict as { version: number; server: unknown };
    expect(conflict.version).toBe(2);
    expect(ticketSchema.parse(conflict.server).status).toBe('in-progress');
  });
});
