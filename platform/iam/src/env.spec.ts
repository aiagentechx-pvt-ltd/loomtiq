import {
  DEFAULT_CONNECTION_TIMEOUT_MS,
  DEFAULT_IDLE_TIMEOUT_MS,
  DEFAULT_POOL_MAX,
  DEFAULT_POOL_SETTINGS,
} from './db.js';
import { EnvironmentSettingsError, loadEnv } from './env.js';

const secret = 'local-only-iam-secret-change-me-now';

const base = {
  IAM_DATABASE_URL: 'postgresql://iam:iam@localhost:5432/iam',
  BETTER_AUTH_SECRET: secret,
  IAM_BASE_URL: 'http://localhost:3100',
  IAM_WEB_CLIENT_ID: 'loomtiq-web',
  IAM_DISPLAY_NAME: 'loomtiq',
  IAM_WEB_REDIRECT_URIS: 'http://localhost:4200/auth/callback',
  IAM_WEB_POST_LOGOUT_REDIRECT_URIS: 'http://localhost:4200/',
  IAM_API_AUDIENCE: 'http://localhost:3000',
  IAM_TRUSTED_ORIGINS: 'http://localhost:3100,http://localhost:4200',
  IAM_SEED_LOGIN_ID: 'EMP-0001',
  IAM_SEED_PASSWORD: 'local-dev-password',
  IAM_SEED_ORG_SLUG: 'dev',
};

describe('loadEnv environment label', () => {
  it('is null unless set, and is trimmed and kept short', () => {
    expect(loadEnv(base).IAM_ENVIRONMENT_LABEL).toBeNull();
    expect(loadEnv({ ...base, IAM_ENVIRONMENT_LABEL: '  ' }).IAM_ENVIRONMENT_LABEL).toBeNull();
    expect(loadEnv({ ...base, IAM_ENVIRONMENT_LABEL: ' Staging ' }).IAM_ENVIRONMENT_LABEL).toBe(
      'Staging',
    );
  });
});

describe('loadEnv', () => {
  it('accepts a postgres url and fills defaults', () => {
    const env = loadEnv(base);
    expect(env.IAM_DATABASE_URL).toBe(base.IAM_DATABASE_URL);
    expect(env.IAM_PORT).toBe(3100);
    expect(env.NODE_ENV).toBe('development');
    expect(env.IAM_WEB_CLIENT_ID).toBe('loomtiq-web');
    expect(env.IAM_DISPLAY_NAME).toBe('loomtiq');
    expect(env.IAM_WEB_REDIRECT_URIS).toEqual(['http://localhost:4200/auth/callback']);
    expect(env.IAM_TRUSTED_ORIGINS).toEqual(['http://localhost:3100', 'http://localhost:4200']);
    expect(env.seed).toEqual({
      loginId: 'EMP-0001',
      password: 'local-dev-password',
      orgSlug: 'dev',
      orgName: 'dev',
      hosts: ['localhost', '127.0.0.1'],
    });
  });

  it('stops when the web client id is missing', () => {
    const { IAM_WEB_CLIENT_ID: _ignored, ...rest } = base;
    expect(() => loadEnv(rest)).toThrow(EnvironmentSettingsError);
    expect(() => loadEnv(rest)).toThrow(/IAM_WEB_CLIENT_ID/);
  });

  it('stops when the display name is missing', () => {
    const { IAM_DISPLAY_NAME: _ignored, ...rest } = base;
    expect(() => loadEnv(rest)).toThrow(EnvironmentSettingsError);
    expect(() => loadEnv(rest)).toThrow(/IAM_DISPLAY_NAME/);
  });

  it('reads optional sign-in brand JSON and is null when unset', () => {
    expect(loadEnv(base).IAM_SIGN_IN_BRAND).toBeNull();
    const brand = {
      tagLine: 'Plant operations',
      headline: 'One thread from truck to table.',
      steps: [{ icon: 'truck' as const, name: 'ASN', caption: 'Supplier packs' }],
      chips: ['North', 'South'],
    };
    expect(
      loadEnv({ ...base, IAM_SIGN_IN_BRAND: JSON.stringify(brand) }).IAM_SIGN_IN_BRAND,
    ).toEqual(brand);
  });

  it('stops on a bad IAM_SIGN_IN_BRAND naming the setting and the field', () => {
    const tooManySteps = {
      steps: Array.from({ length: 7 }, (_, index) => ({
        icon: 'truck',
        name: `Step ${index + 1}`,
        caption: 'Caption',
      })),
    };
    expect(() => loadEnv({ ...base, IAM_SIGN_IN_BRAND: JSON.stringify(tooManySteps) })).toThrow(
      /IAM_SIGN_IN_BRAND/,
    );
    expect(() => loadEnv({ ...base, IAM_SIGN_IN_BRAND: JSON.stringify(tooManySteps) })).toThrow(
      /steps/,
    );

    const unknownIcon = { steps: [{ icon: 'plane', name: 'Fly', caption: 'Away' }] };
    expect(() => loadEnv({ ...base, IAM_SIGN_IN_BRAND: JSON.stringify(unknownIcon) })).toThrow(
      /IAM_SIGN_IN_BRAND/,
    );
    expect(() => loadEnv({ ...base, IAM_SIGN_IN_BRAND: JSON.stringify(unknownIcon) })).toThrow(
      /icon/,
    );

    const withMarkup = { headline: 'Hello <b>there</b>' };
    expect(() => loadEnv({ ...base, IAM_SIGN_IN_BRAND: JSON.stringify(withMarkup) })).toThrow(
      /IAM_SIGN_IN_BRAND/,
    );
    expect(() => loadEnv({ ...base, IAM_SIGN_IN_BRAND: JSON.stringify(withMarkup) })).toThrow(
      /headline/,
    );
  });

  it('#1412 TC7 reads the headline accent, the chips text and the document icon', () => {
    const brand = {
      headline: 'From dock to floor,',
      headlineAccent: 'one thread.',
      steps: [{ icon: 'document' as const, name: 'Notice', caption: 'Sent ahead' }],
      chipsLabel: 'Built for plants in',
      chips: ['North'],
    };
    expect(
      loadEnv({ ...base, IAM_SIGN_IN_BRAND: JSON.stringify(brand) }).IAM_SIGN_IN_BRAND,
    ).toEqual(brand);
  });

  it('#1412 TC7 refuses markup in the headline accent and the chips text', () => {
    for (const field of ['headlineAccent', 'chipsLabel']) {
      expect(() =>
        loadEnv({ ...base, IAM_SIGN_IN_BRAND: JSON.stringify({ [field]: '<b>x</b>' }) }),
      ).toThrow(new RegExp(field));
    }
  });

  it('trusts no proxy by default and reads the number of hops when set', () => {
    expect(loadEnv(base).IAM_TRUSTED_PROXY_HOPS).toBe(0);
    expect(loadEnv({ ...base, IAM_TRUSTED_PROXY_HOPS: '1' }).IAM_TRUSTED_PROXY_HOPS).toBe(1);
    expect(() => loadEnv({ ...base, IAM_TRUSTED_PROXY_HOPS: '-1' })).toThrow(
      EnvironmentSettingsError,
    );
    expect(() => loadEnv({ ...base, IAM_TRUSTED_PROXY_HOPS: 'many' })).toThrow(
      EnvironmentSettingsError,
    );
  });

  it('PERF-F10 TC1 uses the named pool defaults when no IAM_DB setting is given', () => {
    expect(loadEnv(base).dbPool).toEqual({
      max: DEFAULT_POOL_MAX,
      connectionTimeoutMs: DEFAULT_CONNECTION_TIMEOUT_MS,
      idleTimeoutMs: DEFAULT_IDLE_TIMEOUT_MS,
    });
    expect(DEFAULT_POOL_SETTINGS).toEqual({
      max: 10,
      connectionTimeoutMs: 10_000,
      idleTimeoutMs: 10_000,
    });
  });

  it('PERF-F10 TC2 reads the pool size and timeouts from the IAM_DB settings', () => {
    const env = loadEnv({
      ...base,
      IAM_DB_POOL_MAX: '25',
      IAM_DB_CONNECTION_TIMEOUT_MS: '3000',
      IAM_DB_IDLE_TIMEOUT_MS: '5000',
    });
    expect(env.dbPool).toEqual({ max: 25, connectionTimeoutMs: 3000, idleTimeoutMs: 5000 });
  });

  it.each([
    ['IAM_DB_POOL_MAX', '0'],
    ['IAM_DB_POOL_MAX', '-1'],
    ['IAM_DB_POOL_MAX', 'many'],
    ['IAM_DB_POOL_MAX', '101'],
    ['IAM_DB_CONNECTION_TIMEOUT_MS', '0'],
    ['IAM_DB_CONNECTION_TIMEOUT_MS', '-1'],
    ['IAM_DB_CONNECTION_TIMEOUT_MS', 'many'],
    ['IAM_DB_CONNECTION_TIMEOUT_MS', '120001'],
    ['IAM_DB_IDLE_TIMEOUT_MS', '0'],
    ['IAM_DB_IDLE_TIMEOUT_MS', '-1'],
    ['IAM_DB_IDLE_TIMEOUT_MS', 'many'],
    ['IAM_DB_IDLE_TIMEOUT_MS', '3600001'],
  ])('PERF-F10 TC3 refuses %s=%s and names the setting and the value', (name, value) => {
    const load = () => loadEnv({ ...base, [name]: value });
    expect(load).toThrow(EnvironmentSettingsError);
    expect(load).toThrow(name);
    expect(load).toThrow(`"${value}"`);
  });

  it('refuses to start in production without an explicit proxy hop count, and accepts 0 set on purpose', () => {
    const production = { ...base, NODE_ENV: 'production', IAM_BASE_URL: 'https://iam.example.com' };
    expect(() => loadEnv(production)).toThrow(/IAM_TRUSTED_PROXY_HOPS: must be set in production/);
    expect(() => loadEnv({ ...production, IAM_TRUSTED_PROXY_HOPS: '' })).toThrow(
      EnvironmentSettingsError,
    );
    expect(loadEnv({ ...production, IAM_TRUSTED_PROXY_HOPS: '0' }).IAM_TRUSTED_PROXY_HOPS).toBe(0);
    expect(loadEnv({ ...production, IAM_TRUSTED_PROXY_HOPS: '1' }).IAM_TRUSTED_PROXY_HOPS).toBe(1);
  });

  it('reads the seed hosts and refuses a login ID that is not an employee code', () => {
    expect(
      loadEnv({ ...base, IAM_SEED_HOSTS: 'a.example.com, b.example.com' }).seed?.hosts,
    ).toEqual(['a.example.com', 'b.example.com']);
    expect(() => loadEnv({ ...base, IAM_SEED_LOGIN_ID: 'dev@example.com' })).toThrow(
      /IAM_SEED_LOGIN_ID/,
    );
  });

  it('stops on a bad setting with a clear message', () => {
    const source = { ...base, IAM_DATABASE_URL: 'not-a-url' };
    expect(() => loadEnv(source)).toThrow(EnvironmentSettingsError);
    expect(() => loadEnv(source)).toThrow(/Invalid environment settings/);
    expect(() => loadEnv(source)).toThrow(/IAM_DATABASE_URL/);
  });

  it('stops when the database url is missing', () => {
    const { IAM_DATABASE_URL: _ignored, ...rest } = base;
    expect(() => loadEnv(rest)).toThrow(/IAM_DATABASE_URL/);
  });

  it('rejects a secret shorter than 32 characters', () => {
    expect(() => loadEnv({ ...base, BETTER_AUTH_SECRET: 'too-short' })).toThrow(
      /BETTER_AUTH_SECRET/,
    );
  });

  it('requires the development seed', () => {
    const { IAM_SEED_LOGIN_ID: _loginId, ...rest } = base;
    expect(() => loadEnv({ ...rest, NODE_ENV: 'development' })).toThrow(/IAM_SEED_LOGIN_ID/);
  });

  it('F04 TC1 both settings unset registers no native client', () => {
    expect(loadEnv(base).nativeClient).toBeNull();
    expect(
      loadEnv({ ...base, IAM_NATIVE_CLIENT_ID: ' ', IAM_NATIVE_REDIRECT_URIS: '' }).nativeClient,
    ).toBeNull();
    expect(
      loadEnv({
        ...base,
        IAM_NATIVE_REDIRECT_URIS: 'com.loomtiq.field:/oauth/callback',
      }).nativeClient,
    ).toBeNull();
  });

  it('F04 TC2 an id without redirect URIs stops start-up', () => {
    expect(() => loadEnv({ ...base, IAM_NATIVE_CLIENT_ID: 'loomtiq-field' })).toThrow(
      /IAM_NATIVE_REDIRECT_URIS/,
    );
    expect(() =>
      loadEnv({ ...base, IAM_NATIVE_CLIENT_ID: 'loomtiq-field', IAM_NATIVE_REDIRECT_URIS: '  ' }),
    ).toThrow(/IAM_NATIVE_REDIRECT_URIS/);
    expect(() =>
      loadEnv({ ...base, IAM_NATIVE_CLIENT_ID: 'loomtiq-field', IAM_NATIVE_REDIRECT_URIS: ' , ' }),
    ).toThrow(/IAM_NATIVE_REDIRECT_URIS/);
  });

  it('F04 TC3 an https or javascript redirect is refused, naming the value', () => {
    const refused = [
      'https://app.example/callback',
      'javascript:alert(1)',
      'http://127.0.0.1/callback',
      'data:text/plain',
      'loomtiq://callback',
      'com.loomtiq.field:/oauth/callback#frag',
      'loomtiq://user:pass@field/callback',
    ];
    for (const uri of refused) {
      expect(() =>
        loadEnv({
          ...base,
          IAM_NATIVE_CLIENT_ID: 'loomtiq-field',
          IAM_NATIVE_REDIRECT_URIS: uri,
        }),
      ).toThrow(uri);
    }
  });

  it('accepts custom-scheme redirects when the native client id is set', () => {
    const env = loadEnv({
      ...base,
      IAM_NATIVE_CLIENT_ID: ' loomtiq-field ',
      IAM_NATIVE_REDIRECT_URIS: 'com.loomtiq.field:/oauth/callback, loomtiq://field/oauth/callback',
    });
    expect(env.nativeClient).toEqual({
      clientId: 'loomtiq-field',
      redirectUris: ['com.loomtiq.field:/oauth/callback', 'loomtiq://field/oauth/callback'],
    });
  });

  it('refuses a native client id that matches the web client', () => {
    expect(() =>
      loadEnv({
        ...base,
        IAM_NATIVE_CLIENT_ID: 'loomtiq-web',
        IAM_NATIVE_REDIRECT_URIS: 'com.loomtiq.field:/oauth/callback',
      }),
    ).toThrow(/IAM_NATIVE_CLIENT_ID/);
  });

  it('does not require the seed outside development', () => {
    const {
      IAM_SEED_LOGIN_ID: _loginId,
      IAM_SEED_PASSWORD: _password,
      IAM_SEED_ORG_SLUG: _slug,
      ...rest
    } = base;
    const env = loadEnv({ ...rest, NODE_ENV: 'production', IAM_TRUSTED_PROXY_HOPS: '0' });
    expect(env.NODE_ENV).toBe('production');
    expect(env.seed).toBeNull();
  });
});
