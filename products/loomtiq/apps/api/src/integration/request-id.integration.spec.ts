import 'reflect-metadata';
import type { INestApplication } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { createLocalJWKSet } from 'jose';
import { createAccessTokenVerifier } from '@loomtiq/auth';
import { createTestIssuer, useTestDatabase } from '@loomtiq/testing';
import type { IdentityDirectory } from '@loomtiq/access';
import { orgScopeResolver } from '@loomtiq/org';
import { AppModule } from '../app.module';
import { applyApiVersionPrefix } from '../api-prefix';
import type { AppEnv } from '../env';
import { createLogger } from '../observability/logger';
import { requestLogging } from '../observability/request-logging';

const clientId = 'loomtiq-web';
const webOrigin = 'http://127.0.0.1:4200';
const database = useTestDatabase();

describe('X-Request-Id over HTTP', () => {
  let app: INestApplication;
  let baseUrl: string;

  beforeAll(async () => {
    const issuer = await createTestIssuer();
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
    const identity = {} as unknown as IdentityDirectory;
    app = await NestFactory.create(
      AppModule.register(env, {
        access: { verifier, resolver: orgScopeResolver(database.app), identity },
      }),
      { logger: false },
    );
    app.use(requestLogging(createLogger()));
    applyApiVersionPrefix(app);
    await app.listen(0, '127.0.0.1');
    const address = app.getHttpServer().address();
    if (address === null || typeof address === 'string') {
      throw new Error('The api did not bind a TCP port.');
    }
    baseUrl = `http://127.0.0.1:${address.port}`;
  });

  afterAll(async () => {
    await app?.close();
  });

  it('#155 TC1 a response without a client id gets a new one', async () => {
    const reply = await fetch(`${baseUrl}/health`);

    expect(reply.headers.get('x-request-id')).toMatch(/^[0-9a-f-]{36}$/);
  });

  it('#155 TC1 a good client id comes back unchanged', async () => {
    const reply = await fetch(`${baseUrl}/health`, {
      headers: { 'X-Request-Id': 'client-id-0001' },
    });

    expect(reply.headers.get('x-request-id')).toBe('client-id-0001');
  });

  it('#155 TC1 a bad client id is replaced, also on an error response', async () => {
    const reply = await fetch(`${baseUrl}/v1/does-not-exist`, {
      headers: { 'X-Request-Id': 'bad id with spaces' },
    });

    expect(reply.status).toBeGreaterThanOrEqual(400);
    expect(reply.headers.get('x-request-id')).toMatch(/^[0-9a-f-]{36}$/);
  });
});
