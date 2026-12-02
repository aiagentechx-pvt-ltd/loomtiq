import { EnvironmentSettingsError, loadFirstOwner } from './env.js';
import { runProvisionFirstOwnerCli } from './provision-first-owner.js';

const secret = 'local-only-iam-secret-change-me-now';

function baseIamEnv(overrides: NodeJS.ProcessEnv = {}): NodeJS.ProcessEnv {
  return {
    NODE_ENV: 'production',
    IAM_DATABASE_URL: 'postgresql://iam:iam@localhost:5432/iam',
    BETTER_AUTH_SECRET: secret,
    IAM_BASE_URL: 'https://iam.example.com',
    IAM_WEB_CLIENT_ID: 'loomtiq-web',
    IAM_DISPLAY_NAME: 'loomtiq',
    IAM_WEB_REDIRECT_URIS: 'https://app.example.com/auth/callback',
    IAM_WEB_POST_LOGOUT_REDIRECT_URIS: 'https://app.example.com/',
    IAM_API_AUDIENCE: 'https://api.example.com',
    IAM_TRUSTED_ORIGINS: 'https://iam.example.com,https://app.example.com',
    IAM_TRUSTED_PROXY_HOPS: '0',
    IAM_FIRST_OWNER_LOGIN_ID: 'EMP-0001',
    IAM_FIRST_OWNER_PASSWORD: 'temporary-owner-password',
    IAM_FIRST_OWNER_ORG_SLUG: 'acme',
    IAM_FIRST_OWNER_ORG_NAME: 'Acme',
    IAM_FIRST_OWNER_HOSTS: 'app.example.com',
    ...overrides,
  };
}

describe('DEP-T02 TC3 loadFirstOwner', () => {
  it('refuses a bad slug, naming the variable', () => {
    expect(() =>
      loadFirstOwner(baseIamEnv({ IAM_FIRST_OWNER_ORG_SLUG: 'Bad_Slug' })),
    ).toThrow(EnvironmentSettingsError);
    expect(() =>
      loadFirstOwner(baseIamEnv({ IAM_FIRST_OWNER_ORG_SLUG: 'Bad_Slug' })),
    ).toThrow(/IAM_FIRST_OWNER_ORG_SLUG/);
  });

  it('refuses a password under 8 characters, naming the variable', () => {
    expect(() => loadFirstOwner(baseIamEnv({ IAM_FIRST_OWNER_PASSWORD: 'short' }))).toThrow(
      /IAM_FIRST_OWNER_PASSWORD/,
    );
  });

  it('refuses a missing login id, naming the variable', () => {
    const { IAM_FIRST_OWNER_LOGIN_ID: _ignored, ...rest } = baseIamEnv();
    expect(() => loadFirstOwner(rest)).toThrow(/IAM_FIRST_OWNER_LOGIN_ID/);
  });

  it('never puts the password in a validation error message', () => {
    const password = 'secret-password-value';
    try {
      loadFirstOwner(
        baseIamEnv({ IAM_FIRST_OWNER_ORG_SLUG: 'Bad_Slug', IAM_FIRST_OWNER_PASSWORD: password }),
      );
      throw new Error('expected loadFirstOwner to throw');
    } catch (error) {
      expect(error).toBeInstanceOf(EnvironmentSettingsError);
      expect((error as Error).message).not.toContain(password);
    }
  });

  it('accepts valid first-owner settings', () => {
    expect(loadFirstOwner(baseIamEnv())).toEqual({
      loginId: 'EMP-0001',
      password: 'temporary-owner-password',
      orgSlug: 'acme',
      orgName: 'Acme',
      hosts: ['app.example.com'],
    });
  });
});

describe('DEP-T02 TC3 cli output', () => {
  it('refuses invalid values without printing the password', async () => {
    const password = 'temporary-owner-password';
    const lines: string[] = [];
    await expect(
      runProvisionFirstOwnerCli(
        baseIamEnv({ IAM_FIRST_OWNER_ORG_SLUG: 'Not A Slug', IAM_FIRST_OWNER_PASSWORD: password }),
        (line) => lines.push(line),
      ),
    ).rejects.toThrow(EnvironmentSettingsError);
    expect(lines.join('\n')).not.toContain(password);
  });
});
