import 'reflect-metadata';
import { mkdtemp, readdir, rm, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { INestApplication } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { createLocalJWKSet } from 'jose';
import { uuidv7 } from '@loomtiq/db';
import { createAccessTokenVerifier } from '@loomtiq/auth';
import { LocalObjectStorage, type ScanHook, type ScanVerdict } from '@loomtiq/files';
import { createTestIssuer, useTestDatabase, type TestIssuer } from '@loomtiq/testing';
import type { IdentityDirectory } from '@loomtiq/access';
import { orgScopeResolver } from '@loomtiq/org';
import { attachmentSchema, uploadTicketSchema } from '@loomtiq/contracts';
import { AppModule } from '../app.module';
import { applyApiVersionPrefix } from '../api-prefix';
import type { AppEnv } from '../env';

const database = useTestDatabase();
const clientId = 'loomtiq-web';
const MIB = 1024 * 1024;
const PDF = 'application/pdf';

let issuer: TestIssuer;
let app: INestApplication;
let baseUrl: string;
let root: string;
let clock = new Date();
/** Files already under the root when a test starts: the root is shared by the tests in this file. */
let baseline: string[] = [];
let local: LocalObjectStorage;
let verdict: ScanVerdict = { verdict: 'clean' };

const identity: IdentityDirectory = {
  createLogin: () =>
    Promise.resolve({
      userId: uuidv7(),
      temporaryPassword: 'ABCD-EFGH-JKLM',
      expiresAt: new Date(Date.now() + 86_400_000),
    }),
  issueTemporaryPassword: () =>
    Promise.resolve({
      temporaryPassword: 'ABCD-EFGH-JKLM',
      expiresAt: new Date(Date.now() + 86_400_000),
    }),
  updateLogin: () => Promise.resolve(),
  discardLogin: () => Promise.resolve(),
  revokeSessions: () => Promise.resolve(),
  disableLogin: () => Promise.resolve(),
  enableLogin: () => Promise.resolve(),
  findLoginUserId: () => Promise.resolve(null),
  readPolicy: () => Promise.reject(new Error('not used')),
  savePolicy: () => Promise.reject(new Error('not used')),
  changePassword: () => Promise.reject(new Error('not used')),
  takeSignInEvents: () => Promise.resolve([]),
  acknowledgeSignInEvents: () => Promise.resolve(),
  readPasswordChangedAt: () => Promise.resolve(null),
  countOtherSessions: () => Promise.resolve(0),
  endOtherSessions: () => Promise.resolve({ endedRefreshTokenIds: [] }),
  endSignIns: () => Promise.resolve(),
  checkUnlockPassword: () => Promise.reject(new Error('not used')),
  listNotices: () => Promise.reject(new Error('not used')),
  readNotice: () => Promise.reject(new Error('not used')),
  createNotice: () => Promise.reject(new Error('not used')),
  saveNotice: () => Promise.reject(new Error('not used')),
};

const scanHook: ScanHook = { scan: () => Promise.resolve(verdict) };

function bearer(subject: string, tenantId: string): Promise<string> {
  return issuer.issueAccessToken({ id: subject, tenantId, loginId: `E-${subject}` });
}

async function post(path: string, token: string | null, body?: unknown) {
  const response = await fetch(`${baseUrl}${path}`, {
    method: 'POST',
    headers: {
      ...(token ? { authorization: `Bearer ${token}` } : {}),
      'content-type': 'application/json',
    },
    body: JSON.stringify(body ?? {}),
  });
  return { status: response.status, body: (await response.json()) as Record<string, unknown> };
}

interface Ticket {
  uploadId: string;
  url: string;
  headers: Record<string, string>;
}

async function start(token: string, size = 4, contentType = PDF): Promise<Ticket> {
  const started = await post('/v1/files/uploads', token, { name: 'invoice.pdf', contentType, size });
  expect(started.status).toBe(200);
  return uploadTicketSchema.parse((started.body as { data: unknown }).data);
}

/** Step 2 against the local adapter: the client sends the bytes to the relative URL it was given. */
async function put(
  ticket: Ticket,
  token: string | null,
  bytes: Uint8Array<ArrayBuffer> = new Uint8Array(4),
  headers: Record<string, string> = { 'content-type': PDF },
  url: string = ticket.url,
) {
  const response = await fetch(`${baseUrl}/v1${url}`, {
    method: 'PUT',
    headers: { ...(token ? { authorization: `Bearer ${token}` } : {}), ...headers },
    body: bytes,
  });
  const text = await response.text();
  return {
    status: response.status,
    body: text ? (JSON.parse(text) as Record<string, unknown>) : {},
  };
}

async function filesOnDisk(): Promise<string[]> {
  const found: string[] = [];
  const walk = async (dir: string): Promise<void> => {
    for (const entry of await readdir(dir, { withFileTypes: true })) {
      if (entry.name.startsWith('.')) continue;
      if (entry.isDirectory()) await walk(join(dir, entry.name));
      else found.push(join(dir, entry.name));
    }
  };
  await walk(root);
  return found;
}

describe('POST /v1/files/uploads', () => {
  beforeAll(async () => {
    issuer = await createTestIssuer();
    root = await mkdtemp(join(tmpdir(), 'loomtiq-api-files-'));
    local = new LocalObjectStorage({
      root,
      signingKey: Buffer.alloc(32, 5),
      now: () => clock,
      maxUploadBytes: 10 * MIB,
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
      AUTH_REDIRECT_URI: 'http://127.0.0.1:4200/auth/callback',
      AUTH_POST_LOGOUT_REDIRECT_URI: 'http://127.0.0.1:4200/',
      AUTH_WEB_ORIGIN: 'http://127.0.0.1:4200',
      IAM_DATABASE_URL: 'postgresql://iam:iam@localhost:5432/iam',
      BETTER_AUTH_SECRET: 'local-only-iam-secret-change-me-now',
      sessionKey: Buffer.from('local-only-session-key-32-bytes!'),
    };
    const verifier = createAccessTokenVerifier({
      issuer: issuer.issuer,
      accessAudience: issuer.audience,
      idTokenAudience: clientId,
      jwks: createLocalJWKSet(issuer.jwks()),
    });
    app = await NestFactory.create(
      AppModule.register(env, {
        access: { verifier, resolver: orgScopeResolver(database.app), identity },
        files: { storage: { storage: local, presigner: local, local }, scanHook },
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
    clock = new Date();
    baseline = await filesOnDisk();
    verdict = { verdict: 'clean' };
  });

  afterAll(async () => {
    await app.close();
    await rm(root, { recursive: true, force: true });
  });

  it('runs the three steps against local files and answers in the contract shapes', async () => {
    const tenantId = uuidv7();
    const token = await bearer(uuidv7(), tenantId);
    const ticket = await start(token);
    expect(ticket.url.startsWith(`/files/uploads/${ticket.uploadId}/content?token=`)).toBe(true);
    expect(uploadTicketSchema.parse(ticket).method).toBe('PUT');
    const sent = await put(ticket, token);
    expect(sent.status).toBe(204);
    const added = (await filesOnDisk()).filter((file) => !baseline.includes(file));
    expect(added).toHaveLength(1);
    expect(added[0]?.includes(tenantId)).toBe(true);
    const done = await post(`/v1/files/uploads/${ticket.uploadId}/complete`, token);
    expect(done.status).toBe(200);
    expect(attachmentSchema.parse((done.body as { data: unknown }).data)).toEqual({
      attachmentId: ticket.uploadId,
      name: 'invoice.pdf',
      size: 4,
      contentType: PDF,
    });
  });

  it('refuses a body that is not the declared size, then accepts the right one', async () => {
    const token = await bearer(uuidv7(), uuidv7());
    const ticket = await start(token);
    const over = await put(ticket, token, new Uint8Array(5));
    expect(over.status).toBe(400);
    expect(over.body).toMatchObject({ code: 'WRITE-001', fields: [{ field: 'size' }] });
    const under = await put(ticket, token, new Uint8Array(3));
    expect(under.body).toMatchObject({ code: 'WRITE-001', fields: [{ field: 'size' }] });
    expect(await filesOnDisk()).toEqual(baseline);
    expect((await put(ticket, token)).status).toBe(204);
  });

  it('refuses a body whose Content-Type is not the declared type', async () => {
    const token = await bearer(uuidv7(), uuidv7());
    const ticket = await start(token);
    const wrong = await put(ticket, token, new Uint8Array(4), { 'content-type': 'image/png' });
    expect(wrong.status).toBe(400);
    expect(wrong.body).toMatchObject({ code: 'WRITE-001', fields: [{ field: 'contentType' }] });
    expect(await filesOnDisk()).toEqual(baseline);
  });

  it('reads an image body that Nest would not parse', async () => {
    const token = await bearer(uuidv7(), uuidv7());
    const ticket = await start(token, 6, 'image/png');
    const sent = await put(ticket, token, new Uint8Array(6), { 'content-type': 'image/png' });
    expect(sent.status).toBe(204);
    expect((await post(`/v1/files/uploads/${ticket.uploadId}/complete`, token)).status).toBe(200);
  });

  it('refuses an upload link used a second time', async () => {
    const token = await bearer(uuidv7(), uuidv7());
    const ticket = await start(token);
    expect((await put(ticket, token)).status).toBe(204);
    const again = await put(ticket, token);
    expect(again.status).toBe(400);
    expect(again.body).toMatchObject({ code: 'WRITE-001', fields: [{ field: 'token' }] });
  });

  it('refuses an expired upload link', async () => {
    const token = await bearer(uuidv7(), uuidv7());
    const ticket = await start(token);
    clock = new Date(Date.now() + 11 * 60_000);
    const late = await put(ticket, token);
    expect(late.status).toBe(400);
    expect(late.body).toMatchObject({ code: 'WRITE-001', fields: [{ field: 'token' }] });
    expect(await filesOnDisk()).toEqual(baseline);
  });

  it("refuses another user's upload link, in the same or another tenant", async () => {
    const tenantId = uuidv7();
    const token = await bearer(uuidv7(), tenantId);
    const ticket = await start(token);
    const sameTenant = await bearer(uuidv7(), tenantId);
    const otherTenant = await bearer(uuidv7(), uuidv7());
    for (const intruder of [sameTenant, otherTenant]) {
      const refused = await put(ticket, intruder);
      expect(refused.status).toBeGreaterThanOrEqual(400);
      expect(refused.status).toBeLessThan(500);
    }
    expect((await put(ticket, otherTenant)).body).toMatchObject({
      code: 'WRITE-001',
      fields: [{ field: 'token' }],
    });
    expect(await filesOnDisk()).toEqual(baseline);
    expect((await put(ticket, token)).status).toBe(204);
  });

  it('answers AUTH-001 to an upload with no session', async () => {
    const token = await bearer(uuidv7(), uuidv7());
    const ticket = await start(token);
    const open = await put(ticket, null);
    expect(open.status).toBe(401);
    expect(open.body).toMatchObject({ code: 'AUTH-001' });
  });

  it('writes nothing outside the storage root for a path-like upload id', async () => {
    const token = await bearer(uuidv7(), uuidv7());
    const ticket = await start(token);
    const query = ticket.url.slice(ticket.url.indexOf('?'));
    const before = await readdir(join(root, '..'));
    for (const id of ['..%2F..%2Fescaped', '..%2Fescaped', '%2Fetc%2Fpasswd', '....']) {
      const refused = await put(
        ticket,
        token,
        undefined,
        undefined,
        `/v1/files/uploads/${id}/content${query}`,
      );
      expect(refused.status).toBeGreaterThanOrEqual(400);
      expect(refused.status).toBeLessThan(500);
    }
    expect(await readdir(join(root, '..'))).toEqual(before);
    await expect(stat(join(root, '..', 'escaped'))).rejects.toThrow();
    expect(await filesOnDisk()).toEqual(baseline);
  });

  it('answers WRITE-001 with a field for a file over the limit or of the wrong type', async () => {
    const token = await bearer(uuidv7(), uuidv7());
    const big = await post('/v1/files/uploads', token, {
      name: 'big.pdf',
      contentType: PDF,
      size: 11 * MIB,
    });
    expect(big.status).toBe(400);
    expect(big.body).toMatchObject({ code: 'WRITE-001', fields: [{ field: 'size' }] });
    const odd = await post('/v1/files/uploads', token, {
      name: 'a.gif',
      contentType: 'image/gif',
      size: 10,
    });
    expect(odd.status).toBe(400);
    expect(odd.body).toMatchObject({ code: 'WRITE-001', fields: [{ field: 'contentType' }] });
  });

  it('answers WRITE-001 when the object is missing and WRITE-002 for another tenant', async () => {
    const token = await bearer(uuidv7(), uuidv7());
    const started = await post('/v1/files/uploads', token, {
      name: 'a.pdf',
      contentType: PDF,
      size: 4,
    });
    const { uploadId } = (started.body as { data: { uploadId: string } }).data;
    const missing = await post(`/v1/files/uploads/${uploadId}/complete`, token);
    expect(missing.status).toBe(400);
    expect(missing.body).toMatchObject({ code: 'WRITE-001', fields: [{ field: 'upload' }] });

    const stranger = await bearer(uuidv7(), uuidv7());
    const foreign = await post(`/v1/files/uploads/${uploadId}/complete`, stranger);
    expect(foreign.status).toBe(404);
    expect(foreign.body).toMatchObject({ code: 'WRITE-002' });
  });

  it('answers AUTH-001 without a session', async () => {
    const open = await post('/v1/files/uploads', null, {});
    expect(open.status).toBe(401);
    expect(open.body).toMatchObject({ code: 'AUTH-001' });
  });
});
