import { createServer, request as httpRequest } from 'node:http';
import { randomUUID } from 'node:crypto';
import { eq } from 'drizzle-orm';
import { vi } from 'vitest';
import { addOrganizationHost } from './host.js';
import { loadEnv } from './env.js';
import { createNotice } from './notice.js';
import { savePolicyLevel } from './policy.js';
import { ensureDatabase } from './ensure-database.sql-escape.js';
import { decodeRemembered, encodeRemembered, REMEMBERED_COOKIE } from './remembered-employee.js';
import { organization, session } from './schema.js';
import { startIam, type RunningIam } from './server.js';
import { externalAdminUrl, testDatabaseName } from './test-database.js';

const secret = 'local-only-iam-secret-change-me-now';
/** How many page loads one address has in a minute, as many as `/oauth2/authorize` allows. */
const PAGE_LOADS_PER_MINUTE = 200;
const code = `EMP-${randomUUID().slice(0, 8)}`;

type Called = { status: number; body: unknown; text: string; headers: Record<string, string[]> };

function call(
  port: number,
  host: string,
  method: 'GET' | 'POST',
  path: string,
  extra: Record<string, string> = {},
  body?: Record<string, unknown>,
): Promise<Called> {
  const payload = body ? JSON.stringify(body) : undefined;
  return new Promise((resolve, reject) => {
    const req = httpRequest(
      {
        host: '127.0.0.1',
        port,
        method,
        path,
        headers: {
          host,
          ...(payload
            ? {
                'content-type': 'application/json',
                'content-length': Buffer.byteLength(payload),
                origin: `http://${host}`,
              }
            : {}),
          ...extra,
        },
      },
      (res) => {
        const chunks: Buffer[] = [];
        res.on('data', (chunk: Buffer) => chunks.push(chunk));
        res.on('end', () => {
          const text = Buffer.concat(chunks).toString('utf8');
          let parsed: unknown = text;
          try {
            parsed = JSON.parse(text);
          } catch {
            // HTML.
          }
          const headers: Record<string, string[]> = {};
          for (const [name, value] of Object.entries(res.headers)) {
            headers[name] = Array.isArray(value) ? value : value === undefined ? [] : [value];
          }
          resolve({ status: res.statusCode ?? 0, body: parsed, text, headers });
        });
      },
    );
    req.on('error', reject);
    req.end(payload);
  });
}

function freePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const server = createServer();
    server.listen(0, '127.0.0.1', () => {
      const address = server.address();
      const port = typeof address === 'object' && address !== null ? address.port : 0;
      server.close((error) => (error ? reject(error) : resolve(port)));
    });
    server.on('error', reject);
  });
}

describe('sign-in page back end (integration)', () => {
  let running: RunningIam;
  let stop: () => Promise<void> = async () => undefined;
  let port: number;
  let demo = '';
  let other = '';
  // Unique per run: the database outlives a run.
  const stamp = randomUUID().slice(0, 8);
  const hostA = `a-${stamp}.sign-in.test`;
  const hostB = `b-${stamp}.sign-in.test`;

  async function makeOrganization(name: string, host: string): Promise<string> {
    const id = randomUUID();
    await running.db
      .insert(organization)
      .values({ id, name, slug: `s-${id}`, createdAt: new Date() });
    await addOrganizationHost(running.db, id, host);
    return id;
  }

  beforeAll(async () => {
    const adminUrl = externalAdminUrl(process.env);
    let url: string;
    if (adminUrl) {
      url = await ensureDatabase(adminUrl, testDatabaseName(process.env));
    } else {
      const { PostgreSqlContainer } = await import('@testcontainers/postgresql');
      const container = await new PostgreSqlContainer('postgres:18')
        .withDatabase(testDatabaseName(process.env))
        .withUsername('iam')
        .withPassword('iam')
        .start();
      url = container.getConnectionUri();
      stop = async () => {
        await container.stop();
      };
    }
    port = await freePort();
    const base = `http://127.0.0.1:${port}`;
    running = await startIam(
      loadEnv({
        NODE_ENV: 'development',
        IAM_PORT: String(port),
        IAM_DATABASE_URL: url,
        BETTER_AUTH_SECRET: secret,
        IAM_BASE_URL: base,
        IAM_WEB_CLIENT_ID: 'loomtiq-web',
        IAM_DISPLAY_NAME: 'loomtiq',
        IAM_WEB_REDIRECT_URIS: `${base}/cb`,
        IAM_WEB_POST_LOGOUT_REDIRECT_URIS: `${base}/out`,
        IAM_API_AUDIENCE: 'http://localhost:3000',
        IAM_TRUSTED_ORIGINS: base,
        // One proxy in front, as on Railway.
        IAM_TRUSTED_PROXY_HOPS: '1',
        IAM_ENVIRONMENT_LABEL: 'Staging',
        IAM_SEED_LOGIN_ID: code,
        IAM_SEED_PASSWORD: 'seed-password',
        IAM_SEED_ORG_SLUG: `page-demo-${stamp}`,
        IAM_SEED_ORG_NAME: 'Page Demo',
        IAM_SEED_HOSTS: hostA,
      }),
    );
    const rows = await running.db
      .select({ id: organization.id })
      .from(organization)
      .where(eq(organization.slug, `page-demo-${stamp}`));
    demo = rows[0]?.id ?? '';
    other = await makeOrganization('Other Customer', hostB);
    const now = Date.now();
    await createNotice(running.db, {
      organizationId: demo,
      application: null,
      text: '<b>Demo</b> maintenance',
      validFrom: new Date(now - 3_600_000),
      validTo: null,
      createdBy: 'test',
    });
    await createNotice(running.db, {
      organizationId: other,
      application: null,
      text: 'Secret of the other customer',
      validFrom: new Date(now - 3_600_000),
      validTo: new Date(now + 3_600_000),
      createdBy: 'test',
    });
    await createNotice(running.db, {
      organizationId: demo,
      application: 'mobile',
      text: 'Field app only',
      validFrom: new Date(now - 3_600_000),
      validTo: null,
      createdBy: 'test',
    });
  });

  afterAll(async () => {
    await running?.close();
    await stop();
  });

  const info = (host: string, extra: Record<string, string> = {}) =>
    call(port, host, 'GET', '/api/public/sign-in-info', {
      'x-forwarded-for': '203.0.113.9',
      ...extra,
    });

  describe('GET /api/public/sign-in-info', () => {
    it("returns one customer's public fields, stored text as given, with Vary and a short cache", async () => {
      const res = await info(hostA);
      expect(res.status).toBe(200);
      expect(res.body).toEqual({
        customerName: 'Page Demo',
        notices: [{ when: expect.stringMatching(/^\d{4}-.*Z$/), what: '<b>Demo</b> maintenance' }],
        footer: { company: null, supportContact: null, businessDate: null, environment: 'Staging' },
      });
      expect(res.headers.vary).toEqual(['Host']);
      expect(res.headers['cache-control']).toEqual(['public, max-age=60']);
      expect(res.text).not.toContain('Field app only');
      expect(res.text).not.toMatch(/version/i);
    });

    it("never lets one host read another customer's notices, even with a forwarded host", async () => {
      const a = await info(hostA);
      const b = await info(hostB);
      expect(JSON.stringify(a.body)).not.toContain('Secret of the other customer');
      expect(JSON.stringify(b.body)).toContain('Secret of the other customer');
      expect(JSON.stringify(b.body)).not.toContain('maintenance');
      // X-Forwarded-Host is not read: Host decides.
      expect((await info(hostA, { 'x-forwarded-host': hostB })).body).toEqual(a.body);
      expect((await info(hostB, { 'x-forwarded-host': hostA })).body).toEqual(b.body);
    });

    it("#1412 TC3 shows a customer's own current notices on its sign-in page, escaped", async () => {
      const a = await call(port, hostA, 'GET', '/sign-in', { 'x-forwarded-host': hostB });
      const b = await call(port, hostB, 'GET', '/sign-in');
      expect(a.text).toContain('&lt;b&gt;Demo&lt;/b&gt; maintenance');
      expect(a.text).not.toContain('<b>Demo</b>');
      expect(a.text).not.toContain('Secret of the other customer');
      expect(a.text).not.toContain('Field app only');
      expect(b.text).toContain('Secret of the other customer');
      expect(b.text).not.toContain('maintenance');
    });

    it('#1412 TC5 names the environment in the footer of the sign-in page', async () => {
      expect((await call(port, hostA, 'GET', '/sign-in')).text).toContain(
        'Staging</span></footer>',
      );
    });

    it('answers an unknown host with the generic not-found, uncached, still varying on Host', async () => {
      const res = await info('stranger.example.com');
      expect(res.status).toBe(404);
      expect(res.body).toEqual({ error: 'not_found' });
      expect(res.headers.vary).toEqual(['Host']);
      expect(res.headers['cache-control']).toEqual(['no-store']);
      const missing = await call(port, hostA, 'GET', '/api/public/nothing');
      expect(missing.body).toEqual(res.body);
    });

    it('#1686 TC4 is rate limited by the address behind the trusted proxy, not by a header the client wrote, and says so in JSON', async () => {
      const from = (n: number) => ({ 'x-forwarded-for': `198.51.100.${n}` });
      let last = 0;
      for (let i = 0; i < 70; i += 1) {
        last = (await info(hostA, from(7))).status;
      }
      expect(last).toBe(429);
      const limited = await info(hostA, from(7));
      expect(limited.body).toEqual({ error: 'rate_limited' });
      expect(limited.headers['content-type']).toEqual(['application/json; charset=utf-8']);
      expect(limited.headers['cache-control']).toEqual(['no-store']);
      expect(limited.headers.vary).toEqual(['Host']);
      expect(limited.headers['retry-after']).toEqual(['60']);
      // Another client is not slowed.
      expect((await info(hostA, from(8))).status).toBe(200);
      // A new left-hand entry the client wrote does not make a new client.
      const rotated = await info(hostA, { 'x-forwarded-for': '1.2.3.4, 198.51.100.7' });
      expect(rotated.status).toBe(429);
    });
  });

  describe('the limits of the sign-in page (#1434)', () => {
    const pageFrom = (address: string, host = hostA) =>
      call(port, host, 'GET', '/sign-in', { 'x-forwarded-for': address });

    const loadUpToTheLimit = async (address: string): Promise<void> => {
      for (let load = 1; load <= PAGE_LOADS_PER_MINUTE; load += 1) {
        expect((await pageFrom(address)).status).toBe(200);
      }
    };

    it('#1434 TC1 #1686 TC1 refuses page loads past the limit of one address with a readable page, without reading the database', async () => {
      await loadUpToTheLimit('198.51.100.21');
      const read = vi.spyOn(running.db, 'select');
      try {
        const refused = await pageFrom('198.51.100.21');
        expect(refused.status).toBe(429);
        expect(refused.headers['content-type']).toEqual(['text/html; charset=utf-8']);
        expect(refused.text).toContain('Wait a minute, then try again.');
        // Nothing of the customer, whose name and current notice the page itself could show.
        expect(refused.text).not.toMatch(/Page Demo|maintenance/);
        expect(refused.headers['retry-after']).toEqual(['60']);
        expect(refused.headers['cache-control']).toEqual(['no-store']);
        expect(read).not.toHaveBeenCalled();
        // Another client is not slowed, and its load does read the database.
        expect((await pageFrom('198.51.100.22')).status).toBe(200);
        expect(read).toHaveBeenCalled();
      } finally {
        read.mockRestore();
      }
    });

    it('#1434 TC2 counts sign-ins and reads of the public endpoint apart from page loads', async () => {
      const address = '198.51.100.23';
      const signInFrom = () =>
        call(
          port,
          hostA,
          'POST',
          '/api/auth/sign-in/employee-code',
          { 'x-forwarded-for': address },
          { employeeCode: code, password: 'seed-password' },
        );
      expect((await signInFrom()).status).toBe(200);
      expect((await info(hostA, { 'x-forwarded-for': address })).status).toBe(200);
      // Every load up to the limit is still allowed after them.
      await loadUpToTheLimit(address);
      expect((await pageFrom(address)).status).toBe(429);
      expect((await signInFrom()).status).toBe(200);
      expect((await info(hostA, { 'x-forwarded-for': address })).status).toBe(200);
    });

    it('#1434 TC3 shows the five current notices that started last, oldest first, on the page and the public endpoint', async () => {
      const host = `c-${stamp}.sign-in.test`;
      const organizationId = await makeOrganization('Customer with many notices', host);
      const now = Date.now();
      // Saved newest first, so the order they were saved in is not the order they are shown in.
      for (let hoursAgo = 1; hoursAgo <= 8; hoursAgo += 1) {
        await createNotice(running.db, {
          organizationId,
          application: null,
          text: `Started ${hoursAgo} hours ago`,
          validFrom: new Date(now - hoursAgo * 3_600_000),
          validTo: null,
          createdBy: 'test',
        });
      }
      const startedLast = [5, 4, 3, 2, 1].map((hoursAgo) => `Started ${hoursAgo} hours ago`);
      const page = await pageFrom('198.51.100.24', host);
      expect(page.text.match(/Started \d hours ago/g)).toEqual(startedLast);
      const answer = (await info(host)).body as { notices: { what: string }[] };
      expect(answer.notices.map((notice) => notice.what)).toEqual(startedLast);
    });
  });

  describe('the remembered employee', () => {
    const signIn = (host: string, password = 'seed-password') =>
      call(
        port,
        host,
        'POST',
        '/api/auth/sign-in/employee-code',
        { 'x-forwarded-for': '192.0.2.50' },
        { employeeCode: code, password },
      );

    const rememberedLine = (res: Called): string | undefined =>
      (res.headers['set-cookie'] ?? []).find((line) => line.startsWith(`${REMEMBERED_COOKIE}=`));

    const rememberedValue = (res: Called): string | null => {
      const line = rememberedLine(res);
      return line ? (line.split(';', 1)[0] ?? '').slice(REMEMBERED_COOKIE.length + 1) : null;
    };

    const cookieFor = (name: string): string =>
      `${REMEMBERED_COOKIE}=${encodeRemembered({ code, name }, secret)}`;

    it('sets an HttpOnly host-only cookie with the code and name after a successful sign-in only', async () => {
      const wrong = await signIn(hostA, 'wrong-password');
      expect(wrong.status).toBe(401);
      expect(rememberedLine(wrong)).toBeUndefined();
      const ok = await signIn(hostA);
      expect(ok.status).toBe(200);
      const line = rememberedLine(ok) ?? '';
      expect(line).toMatch(/HttpOnly/i);
      expect(line).toMatch(/SameSite=Lax/i);
      expect(line).not.toMatch(/Domain=/i);
      expect(decodeRemembered(rememberedValue(ok), secret)).toEqual({ code, name: 'Page Demo' });
    });

    it('shows the remembered person on the page, escaped, and the policy minimum length', async () => {
      const page = await call(port, hostA, 'GET', '/sign-in', {
        cookie: cookieFor('</script><b>Ada'),
      });
      expect(page.status).toBe(200);
      expect(page.text).toContain(`"code":"${code}"`);
      expect(page.text).not.toContain('</script><b>Ada');
      expect(page.text).toContain('at least 8 characters');
      await savePolicyLevel(running.db, {
        organizationId: demo,
        application: null,
        patch: { 'password.minLength': 14 },
        expectedVersion: 0,
        updatedBy: 'test',
      });
      expect((await call(port, hostA, 'GET', '/sign-in')).text).toContain('at least 14 characters');
      // Another customer's page is untouched.
      expect((await call(port, hostB, 'GET', '/sign-in')).text).toContain('at least 8 characters');
    });

    it('is not set, and not shown, when the policy does not allow it', async () => {
      await savePolicyLevel(running.db, {
        organizationId: demo,
        application: null,
        patch: { rememberEmployeeAllowed: false },
        expectedVersion: 1,
        updatedBy: 'test',
      });
      const ok = await signIn(hostA);
      expect(ok.status).toBe(200);
      // A clearing cookie, never a value.
      expect(decodeRemembered(rememberedValue(ok), secret)).toBeNull();
      expect(rememberedLine(ok)).toMatch(/Max-Age=0/i);
      const page = await call(port, hostA, 'GET', '/sign-in', { cookie: cookieFor('Ada') });
      expect(page.text).toContain('"remembered":null');
      expect(page.text).toContain('"keepSignedInAllowed":true');
    });

    it('ignores a forged cookie: the page shows nobody', async () => {
      await savePolicyLevel(running.db, {
        organizationId: demo,
        application: null,
        patch: { rememberEmployeeAllowed: true },
        expectedVersion: 2,
        updatedBy: 'test',
      });
      const forged = `${REMEMBERED_COOKIE}=${Buffer.from(JSON.stringify({ c: code, n: 'Eve' })).toString('base64url')}`;
      // The first signature character carries all six bits; the last one ignores two, so changing it can leave the cookie valid.
      const tamperedSignature = cookieFor('Ada').replace(/\.(.)/, (_dot, first: string) =>
        first === 'A' ? '.B' : '.A',
      );
      for (const cookie of [forged, `${forged}.AAAA`, tamperedSignature]) {
        const page = await call(port, hostA, 'GET', '/sign-in', { cookie });
        expect(page.text).toContain('"remembered":null');
      }
      // The real one is shown.
      const real = await call(port, hostA, 'GET', '/sign-in', { cookie: cookieFor('Ada') });
      expect(real.text).toContain('"name":"Ada"');
    });

    it('clears the cookie with a 204 on "Not you?", and has no route that turns a code into a name', async () => {
      const res = await call(port, hostA, 'POST', '/api/public/sign-in/forget-employee');
      expect(res.status).toBe(204);
      expect(rememberedLine(res)).toMatch(/Max-Age=0/i);
      for (const path of [
        `/api/public/sign-in/employee?code=${code}`,
        `/api/public/employee-name?code=${code}`,
      ]) {
        expect((await call(port, hostA, 'GET', path)).status).toBe(404);
      }
    });
  });

  describe('"Keep me logged in" on the session', () => {
    const keepOf = async (userId: string): Promise<boolean[]> =>
      (
        await running.db
          .select({ keep: session.keepSignedIn, at: session.createdAt })
          .from(session)
          .where(eq(session.userId, userId))
      )
        .sort((a, b) => b.at.getTime() - a.at.getTime())
        .map((row) => row.keep);

    const tick = async (): Promise<string> => {
      const res = await call(
        port,
        hostA,
        'POST',
        '/api/auth/sign-in/employee-code',
        { 'x-forwarded-for': '192.0.2.77' },
        { employeeCode: code, password: 'seed-password', keepSignedIn: true },
      );
      expect(res.status).toBe(200);
      return (res.body as { user: { id: string } }).user.id;
    };

    it('records the tick when the policy allows it, and never when it does not', async () => {
      const userId = await tick();
      expect((await keepOf(userId))[0]).toBe(true);
      await savePolicyLevel(running.db, {
        organizationId: demo,
        application: null,
        patch: { keepSignedInAllowed: false },
        expectedVersion: 3,
        updatedBy: 'test',
      });
      await tick();
      expect((await keepOf(userId))[0]).toBe(false);
    });
  });
});
