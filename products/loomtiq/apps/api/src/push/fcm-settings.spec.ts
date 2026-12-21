import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { EnvironmentSettingsError, loadEnv } from '../env';

const PRIVATE_KEY = '-----BEGIN PRIVATE KEY-----\nsecret-key-text\n-----END PRIVATE KEY-----\n';
const accountJson = JSON.stringify({
  client_email: 'push@demo.example.test',
  private_key: PRIVATE_KEY,
});

function source(overrides: NodeJS.ProcessEnv = {}): NodeJS.ProcessEnv {
  return {
    DATABASE_URL: 'postgresql://loomtiq:loomtiq@localhost:5432/loomtiq',
    IAM_DATABASE_URL: 'postgresql://iam:iam@localhost:5432/iam',
    BETTER_AUTH_SECRET: 'local-only-iam-secret-change-me-now',
    IAM_BASE_URL: 'http://localhost:3100',
    IAM_API_AUDIENCE: 'http://localhost:3000',
    IAM_WEB_CLIENT_ID: 'loomtiq-web',
    IAM_DISPLAY_NAME: 'loomtiq',
    AUTH_REDIRECT_URI: 'http://localhost:4200/auth/callback',
    AUTH_POST_LOGOUT_REDIRECT_URI: 'http://localhost:4200/',
    AUTH_WEB_ORIGIN: 'http://localhost:4200',
    AUTH_SESSION_KEY: 'bG9jYWwtb25seS1zZXNzaW9uLWtleS0zMi1ieXRlcyE=',
    ...overrides,
  };
}

describe('FCM settings', () => {
  it('PUSH-T02 TC4 leaves fcm unset when no service account is given', () => {
    expect(loadEnv(source()).fcm).toBeUndefined();
    expect(loadEnv(source({ FCM_SERVICE_ACCOUNT_JSON: '' })).fcm).toBeUndefined();
  });

  it('PUSH-T02 reads the service account from the environment', () => {
    const env = loadEnv(
      source({ FCM_SERVICE_ACCOUNT_JSON: accountJson, FCM_PROJECT_ID: 'demo-project' }),
    );
    expect(env.fcm).toEqual({
      serviceAccount: { clientEmail: 'push@demo.example.test', privateKey: PRIVATE_KEY },
      projectId: 'demo-project',
    });
    expect(env).not.toHaveProperty('FCM_SERVICE_ACCOUNT_JSON');
  });

  it('PUSH-T02 reads the service account from a secret file', () => {
    const file = join(mkdtempSync(join(tmpdir(), 'fcm-')), 'service-account.json');
    writeFileSync(file, accountJson);
    const env = loadEnv(source({ FCM_SERVICE_ACCOUNT_JSON: file, FCM_PROJECT_ID: 'demo-project' }));
    expect(env.fcm?.serviceAccount.clientEmail).toBe('push@demo.example.test');
  });

  it('PUSH-T02 requires the project id when the account is set', () => {
    expect(() => loadEnv(source({ FCM_SERVICE_ACCOUNT_JSON: accountJson }))).toThrow(
      /FCM_PROJECT_ID is required/,
    );
  });

  it('PUSH-T02 TC5 names a bad account without echoing its text', () => {
    const broken = '{ "private_key": "' + PRIVATE_KEY.replace(/\n/g, '\\n') + '"';
    for (const value of [broken, '{"client_email":"a@b.test"}', 'missing-file.json']) {
      const error = (() => {
        try {
          loadEnv(source({ FCM_SERVICE_ACCOUNT_JSON: value, FCM_PROJECT_ID: 'demo-project' }));
        } catch (caught) {
          return caught;
        }
        return undefined;
      })();
      expect(error).toBeInstanceOf(EnvironmentSettingsError);
      expect((error as Error).message).not.toContain('secret-key-text');
    }
  });
});
