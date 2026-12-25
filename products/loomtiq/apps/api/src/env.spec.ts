import { randomBytes } from 'node:crypto';
import { bootstrapOwnerEnabled, EnvironmentSettingsError, loadEnv } from './env';

const databaseUrl = 'postgresql://loomtiq:loomtiq@localhost:5432/loomtiq';
const sessionKey = 'bG9jYWwtb25seS1zZXNzaW9uLWtleS0zMi1ieXRlcyE=';
const signingKey = randomBytes(32).toString('base64');

function validSource(overrides: NodeJS.ProcessEnv = {}): NodeJS.ProcessEnv {
  return {
    DATABASE_URL: databaseUrl,
    IAM_DATABASE_URL: 'postgresql://iam:iam@localhost:5432/iam',
    BETTER_AUTH_SECRET: 'local-only-iam-secret-change-me-now',
    IAM_BASE_URL: 'http://localhost:3100',
    IAM_API_AUDIENCE: 'http://localhost:3000',
    IAM_WEB_CLIENT_ID: 'loomtiq-web',
    IAM_DISPLAY_NAME: 'loomtiq',
    AUTH_REDIRECT_URI: 'http://localhost:4200/auth/callback',
    AUTH_POST_LOGOUT_REDIRECT_URI: 'http://localhost:4200/',
    AUTH_WEB_ORIGIN: 'http://localhost:4200',
    AUTH_SESSION_KEY: sessionKey,
    FILE_UPLOAD_SIGNING_KEY: signingKey,
    ...overrides,
  };
}

describe('loadEnv', () => {
  it('accepts a postgres url and fills defaults', () => {
    const env = loadEnv(validSource());
    expect(env.DATABASE_URL).toBe(databaseUrl);
    expect(env.PORT).toBe(3000);
    expect(env.NODE_ENV).toBe('development');
    expect(env.IAM_WEB_CLIENT_ID).toBe('loomtiq-web');
    expect(env.iamIssuer).toBe('http://localhost:3100/api/auth');
    expect(env.sessionKey).toEqual(Buffer.from('local-only-session-key-32-bytes!'));
  });

  it('trusts no proxy by default and reads the hop count when set', () => {
    expect(loadEnv(validSource()).TRUSTED_PROXY_HOPS).toBe(0);
    expect(loadEnv(validSource({ TRUSTED_PROXY_HOPS: '2' })).TRUSTED_PROXY_HOPS).toBe(2);
    expect(() => loadEnv(validSource({ TRUSTED_PROXY_HOPS: '9' }))).toThrow(
      EnvironmentSettingsError,
    );
  });

  it.each([
    [undefined, 10],
    ['25', 25],
    ['1', 1],
    ['100', 100],
  ])('PERF-T13 TC4 DATABASE_POOL_MAX %s gives a pool of %s', (setting, expected) => {
    expect(loadEnv(validSource({ DATABASE_POOL_MAX: setting })).DATABASE_POOL_MAX).toBe(expected);
  });

  it.each(['0', 'x', '101', '2.5'])(
    'PERF-T13 TC4 DATABASE_POOL_MAX %s refuses start naming the variable',
    (setting) => {
      expect(() => loadEnv(validSource({ DATABASE_POOL_MAX: setting }))).toThrow(
        /DATABASE_POOL_MAX/,
      );
    },
  );

  it('PERF-T13 TC3 BACKGROUND_WORKERS is on unless set to off, and refuses other values', () => {
    expect(loadEnv(validSource()).BACKGROUND_WORKERS).toBe('on');
    expect(loadEnv(validSource({ BACKGROUND_WORKERS: 'off' })).BACKGROUND_WORKERS).toBe('off');
    expect(() => loadEnv(validSource({ BACKGROUND_WORKERS: 'no' }))).toThrow(/BACKGROUND_WORKERS/);
  });

  it('#1077 TC1 keeps receipts longer than the 7 days a browser offers a kept command again', () => {
    expect(loadEnv(validSource({ RECEIPT_RETENTION_DAYS: '8' })).RECEIPT_RETENTION_DAYS).toBe(8);
    expect(() => loadEnv(validSource({ RECEIPT_RETENTION_DAYS: '7' }))).toThrow(
      /RECEIPT_RETENTION_DAYS/,
    );
  });

  it('WRT-R03 receipt pruning settings default to 90 days, every 6 hours, 1,000 rows, and refuse bad values', () => {
    const defaults = loadEnv(validSource());
    expect(defaults.RECEIPT_RETENTION_DAYS).toBe(90);
    expect(defaults.RECEIPT_PRUNE_INTERVAL_MINUTES).toBe(360);
    expect(defaults.RECEIPT_PRUNE_MAX_PER_TENANT).toBe(1_000);
    const set = loadEnv(
      validSource({
        RECEIPT_RETENTION_DAYS: '30',
        RECEIPT_PRUNE_INTERVAL_MINUTES: '0',
        RECEIPT_PRUNE_MAX_PER_TENANT: '5000',
      }),
    );
    expect(set.RECEIPT_RETENTION_DAYS).toBe(30);
    expect(set.RECEIPT_PRUNE_INTERVAL_MINUTES).toBe(0);
    expect(set.RECEIPT_PRUNE_MAX_PER_TENANT).toBe(5000);
    expect(() => loadEnv(validSource({ RECEIPT_RETENTION_DAYS: '0' }))).toThrow(
      /RECEIPT_RETENTION_DAYS/,
    );
    expect(() => loadEnv(validSource({ RECEIPT_PRUNE_INTERVAL_MINUTES: '-1' }))).toThrow(
      /RECEIPT_PRUNE_INTERVAL_MINUTES/,
    );
    expect(() => loadEnv(validSource({ RECEIPT_PRUNE_MAX_PER_TENANT: '1.5' }))).toThrow(
      /RECEIPT_PRUNE_MAX_PER_TENANT/,
    );
  });

  it.each([
    ['RECEIPT_PRUNE_INTERVAL_MINUTES', '59'],
    ['RECEIPT_PRUNE_INTERVAL_MINUTES', '10081'],
    ['RECEIPT_PRUNE_MAX_PER_TENANT', '99'],
    ['RECEIPT_PRUNE_MAX_PER_TENANT', '10001'],
  ])('#530 TC5 refuses %s=%s, outside the accepted bounds', (name, value) => {
    expect(() => loadEnv(validSource({ [name]: value }))).toThrow(name);
  });

  it.each([
    ['RECEIPT_PRUNE_INTERVAL_MINUTES', '60'],
    ['RECEIPT_PRUNE_INTERVAL_MINUTES', '10080'],
    ['RECEIPT_PRUNE_MAX_PER_TENANT', '100'],
    ['RECEIPT_PRUNE_MAX_PER_TENANT', '10000'],
  ] as const)('#530 TC5 accepts %s=%s, at the edge of the bounds', (name, value) => {
    expect(loadEnv(validSource({ [name]: value }))[name]).toBe(Number(value));
  });

  it('#1337 TC10 the outbox pruning keeps 90 days and deletes 1,000 events every 6 hours unless set', () => {
    expect(loadEnv(validSource())).toMatchObject({
      OUTBOX_RETENTION_DAYS: 90,
      OUTBOX_PRUNE_INTERVAL_MINUTES: 360,
      OUTBOX_PRUNE_MAX_PER_TENANT: 1_000,
    });
  });

  it.each([
    ['OUTBOX_RETENTION_DAYS', '7'],
    ['OUTBOX_RETENTION_DAYS', '3651'],
    ['OUTBOX_PRUNE_INTERVAL_MINUTES', '59'],
    ['OUTBOX_PRUNE_INTERVAL_MINUTES', '10081'],
    ['OUTBOX_PRUNE_MAX_PER_TENANT', '99'],
    ['OUTBOX_PRUNE_MAX_PER_TENANT', '10001'],
  ])('#1337 TC10 refuses %s=%s, outside the accepted bounds', (name, value) => {
    expect(() => loadEnv(validSource({ [name]: value }))).toThrow(name);
  });

  it.each([
    ['OUTBOX_RETENTION_DAYS', '8'],
    ['OUTBOX_RETENTION_DAYS', '3650'],
    ['OUTBOX_PRUNE_INTERVAL_MINUTES', '0'],
    ['OUTBOX_PRUNE_INTERVAL_MINUTES', '60'],
    ['OUTBOX_PRUNE_INTERVAL_MINUTES', '10080'],
    ['OUTBOX_PRUNE_MAX_PER_TENANT', '100'],
    ['OUTBOX_PRUNE_MAX_PER_TENANT', '10000'],
  ] as const)('#1337 TC10 accepts %s=%s, at the edge of the bounds', (name, value) => {
    expect(loadEnv(validSource({ [name]: value }))[name]).toBe(Number(value));
  });

  it('refuses to start in production without an explicit proxy hop count, and accepts 0 set on purpose', () => {
    const production = validSource({
      NODE_ENV: 'production',
      IAM_BASE_URL: 'https://iam.example.com',
    });
    expect(() => loadEnv(production)).toThrow(/TRUSTED_PROXY_HOPS: must be set in production/);
    expect(() => loadEnv({ ...production, TRUSTED_PROXY_HOPS: '' })).toThrow(
      /TRUSTED_PROXY_HOPS: must be set in production/,
    );
    expect(loadEnv({ ...production, TRUSTED_PROXY_HOPS: '0' }).TRUSTED_PROXY_HOPS).toBe(0);
  });

  it('DEP-T02 TC5 bootstrapOwner is off in production unless ACCESS_BOOTSTRAP_OWNER is true', () => {
    const production = loadEnv(
      validSource({
        NODE_ENV: 'production',
        IAM_BASE_URL: 'https://iam.example.com',
        TRUSTED_PROXY_HOPS: '0',
      }),
    );
    expect(production.ACCESS_BOOTSTRAP_OWNER).toBe('false');
    expect(bootstrapOwnerEnabled(production)).toBe(false);
    expect(
      bootstrapOwnerEnabled(
        loadEnv(
          validSource({
            NODE_ENV: 'production',
            IAM_BASE_URL: 'https://iam.example.com',
            TRUSTED_PROXY_HOPS: '0',
            ACCESS_BOOTSTRAP_OWNER: 'true',
          }),
        ),
      ),
    ).toBe(true);
    expect(() =>
      loadEnv(
        validSource({
          NODE_ENV: 'production',
          IAM_BASE_URL: 'https://iam.example.com',
          TRUSTED_PROXY_HOPS: '0',
          ACCESS_BOOTSTRAP_OWNER: 'yes',
        }),
      ),
    ).toThrow(/ACCESS_BOOTSTRAP_OWNER/);
  });

  it('stops on a bad setting with a clear message', () => {
    expect(() => loadEnv(validSource({ DATABASE_URL: 'not-a-url' }))).toThrow(
      EnvironmentSettingsError,
    );
    expect(() => loadEnv(validSource({ DATABASE_URL: 'not-a-url' }))).toThrow(
      /Invalid environment settings/,
    );
    expect(() => loadEnv(validSource({ DATABASE_URL: 'not-a-url' }))).toThrow(/DATABASE_URL/);
  });

  it('stops when the database url is missing', () => {
    expect(() => loadEnv({})).toThrow(/DATABASE_URL/);
  });

  it('rejects a session key that is not 32 bytes', () => {
    expect(() => loadEnv(validSource({ AUTH_SESSION_KEY: 'c2hvcnQ=' }))).toThrow(
      /AUTH_SESSION_KEY/,
    );
  });

  it('rejects a short identity secret', () => {
    expect(() => loadEnv(validSource({ BETTER_AUTH_SECRET: 'too-short' }))).toThrow(
      /BETTER_AUTH_SECRET/,
    );
  });

  describe('file storage', () => {
    const s3 = {
      FILE_STORAGE: 's3',
      S3_BUCKET: 'loomtiq-files',
      S3_REGION: 'ap-south-1',
      S3_ACCESS_KEY_ID: 'key',
      S3_SECRET_ACCESS_KEY: 'secret',
    };
    const azure = {
      FILE_STORAGE: 'azure',
      AZURE_STORAGE_ACCOUNT: 'loomtiqfiles',
      AZURE_STORAGE_CONTAINER: 'uploads',
      AZURE_STORAGE_KEY: 'a2V5',
    };

    it('defaults to local files', () => {
      const settings = loadEnv(validSource()).fileStorage;
      expect(settings).toMatchObject({ kind: 'local' });
      expect(settings?.kind === 'local' && settings.path.endsWith('files')).toBe(true);
    });

    it('does not guess a backend from the S3 or Azure settings that are present', () => {
      expect(loadEnv(validSource({ ...s3, FILE_STORAGE: undefined })).fileStorage?.kind).toBe(
        'local',
      );
      expect(loadEnv(validSource({ ...azure, FILE_STORAGE: '' })).fileStorage?.kind).toBe('local');
    });

    it('takes the local path from FILE_STORAGE_PATH', () => {
      const settings = loadEnv(validSource({ FILE_STORAGE_PATH: '/var/lib/loomtiq/files' }));
      expect(settings.fileStorage).toMatchObject({ kind: 'local' });
    });

    it('refuses an unknown backend', () => {
      expect(() => loadEnv(validSource({ FILE_STORAGE: 'memory' }))).toThrow(/FILE_STORAGE/);
    });

    it('refuses a short signing key, and a missing one in production', () => {
      expect(() => loadEnv(validSource({ FILE_UPLOAD_SIGNING_KEY: 'c2hvcnQ=' }))).toThrow(
        /FILE_UPLOAD_SIGNING_KEY/,
      );
      expect(() =>
        loadEnv(
          validSource({
            NODE_ENV: 'production',
            TRUSTED_PROXY_HOPS: '0',
            FILE_UPLOAD_SIGNING_KEY: undefined,
          }),
        ),
      ).toThrow(/FILE_UPLOAD_SIGNING_KEY/);
    });

    it('starts on local files with nothing configured outside production', () => {
      const env = loadEnv(validSource({ FILE_UPLOAD_SIGNING_KEY: undefined }));
      expect(env.fileStorage).toMatchObject({ kind: 'local' });
    });

    it('accepts s3 with its settings, and needs no signing key', () => {
      const env = loadEnv(validSource({ ...s3, FILE_UPLOAD_SIGNING_KEY: undefined }));
      expect(env.fileStorage).toMatchObject({ kind: 's3', bucket: 'loomtiq-files' });
    });

    it.each(['S3_BUCKET', 'S3_REGION', 'S3_ACCESS_KEY_ID', 'S3_SECRET_ACCESS_KEY'])(
      'refuses s3 without %s',
      (name) => {
        expect(() => loadEnv(validSource({ ...s3, [name]: undefined }))).toThrow(new RegExp(name));
      },
    );

    it('accepts azure with a key, or with a connection string that carries one', () => {
      expect(loadEnv(validSource(azure)).fileStorage).toMatchObject({
        kind: 'azure',
        account: 'loomtiqfiles',
        container: 'uploads',
        accountKey: 'a2V5',
      });
      const withConnection = loadEnv(
        validSource({
          ...azure,
          AZURE_STORAGE_KEY: undefined,
          AZURE_STORAGE_CONNECTION_STRING:
            'DefaultEndpointsProtocol=https;AccountName=loomtiqfiles;AccountKey=c2VjcmV0;BlobEndpoint=https://files.example.test/',
        }),
      );
      expect(withConnection.fileStorage).toMatchObject({
        kind: 'azure',
        accountKey: 'c2VjcmV0',
        endpoint: 'https://files.example.test/',
      });
    });

    it.each(['AZURE_STORAGE_ACCOUNT', 'AZURE_STORAGE_CONTAINER'])(
      'refuses azure without %s',
      (name) => {
        expect(() => loadEnv(validSource({ ...azure, [name]: undefined }))).toThrow(
          new RegExp(name),
        );
      },
    );

    it('refuses azure with neither a key nor a connection string', () => {
      expect(() => loadEnv(validSource({ ...azure, AZURE_STORAGE_KEY: undefined }))).toThrow(
        /AZURE_STORAGE_KEY/,
      );
      expect(() =>
        loadEnv(
          validSource({
            ...azure,
            AZURE_STORAGE_KEY: undefined,
            AZURE_STORAGE_CONNECTION_STRING: 'AccountName=loomtiqfiles',
          }),
        ),
      ).toThrow(/AZURE_STORAGE_KEY/);
    });

    it('does not require a bucket in production', () => {
      expect(
        loadEnv(validSource({ NODE_ENV: 'production', TRUSTED_PROXY_HOPS: '0' })).fileStorage?.kind,
      ).toBe('local');
    });
  });
});

describe('PRINT_ALLOWED_NETWORKS', () => {
  it('#920 TC1 stops start-up and names the bad entry by its place, without echoing it', () => {
    const load = () =>
      loadEnv(validSource({ PRINT_ALLOWED_NETWORKS: '192.168.10.0/24, not-a-range' }));
    expect(load).toThrow(EnvironmentSettingsError);
    expect(load).toThrow(/PRINT_ALLOWED_NETWORKS entry 2/);
    expect(load).not.toThrow(/not-a-range/);
  });

  it('#920 refuses a network that opens every address, or more than a /8', () => {
    for (const entry of ['0.0.0.0/0', '10.0.0.0/7', '128.0.0.0/1']) {
      const load = () => loadEnv(validSource({ PRINT_ALLOWED_NETWORKS: entry }));
      expect(load).toThrow(/entry 1 is wider than a \/8/);
    }
    expect(
      loadEnv(validSource({ PRINT_ALLOWED_NETWORKS: '10.0.0.0/8' })).PRINT_ALLOWED_NETWORKS,
    ).toBe('10.0.0.0/8');
  });

  it('#920 refuses an empty entry inside a list', () => {
    expect(() => loadEnv(validSource({ PRINT_ALLOWED_NETWORKS: '192.168.10.0/24,' }))).toThrow(
      /entry 2/,
    );
  });

  it('#920 reads a valid list, and a blank setting means printing is off', () => {
    const listed = loadEnv(validSource({ PRINT_ALLOWED_NETWORKS: '10.1.0.0/16,192.168.10.0/24' }));
    expect(listed.PRINT_ALLOWED_NETWORKS).toBe('10.1.0.0/16,192.168.10.0/24');
    expect(loadEnv(validSource({ PRINT_ALLOWED_NETWORKS: '' })).PRINT_ALLOWED_NETWORKS).toBe('');
  });
});

describe('INTEGRATION_FILE_ROOT', () => {
  it('#501 TC6 is off when left out or blank, and refuses a path that is not a full one', () => {
    const rootOf = (root?: string) =>
      loadEnv(validSource({ INTEGRATION_FILE_ROOT: root })).INTEGRATION_FILE_ROOT;

    expect(rootOf()).toBeUndefined();
    expect(rootOf('')).toBeUndefined();
    expect(rootOf('/var/lib/files')).toBe('/var/lib/files');
    expect(() => rootOf('files')).toThrow(/INTEGRATION_FILE_ROOT: must be a full path/);
  });
});

describe('EDITION', () => {
  it('#1442 TC1 is absent when left out or blank, and otherwise kept as written', () => {
    const editionOf = (setting?: string) => loadEnv(validSource({ EDITION: setting })).EDITION;

    expect(editionOf()).toBeUndefined();
    expect(editionOf('')).toBeUndefined();
    expect(editionOf('industry_a,country_a')).toBe('industry_a,country_a');
  });
});

describe('OTEL_EXPORTER_OTLP_ENDPOINT', () => {
  it.each(['collector.internal', 'localhost:4318'])('#170 TC1 %s stops start-up', (address) => {
    expect(() => loadEnv(validSource({ OTEL_EXPORTER_OTLP_ENDPOINT: address }))).toThrow(
      /OTEL_EXPORTER_OTLP_ENDPOINT/,
    );
  });

  it('#170 TC1 a blank setting means tracing is off', () => {
    const env = loadEnv(validSource({ OTEL_EXPORTER_OTLP_ENDPOINT: '' }));
    expect(env.OTEL_EXPORTER_OTLP_ENDPOINT).toBeUndefined();
  });
});
