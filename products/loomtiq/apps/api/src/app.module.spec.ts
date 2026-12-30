import { Logger, type DynamicModule } from '@nestjs/common';
import { QualityModule } from '@loomtiq/quality';
import { rmSync } from 'node:fs';
import { join } from 'node:path';
import { AppModule, EMPLOYMENT_EXIT_WORKER } from './app.module';
import { loadEnv } from './env';
import { apparelEditionAt, editedApparelPack } from './modules/edited-pack-support';
import { TracingShutdown } from './observability/tracing-shutdown';
import { INTEGRATION_DISPATCH_WORKER, STOCK_CHECK_WORKER } from './system/integration-providers';
import { OUTBOX_PRUNE_WORKER } from './system/outbox-prune-providers';
import { RECEIPT_PRUNE_WORKER } from './system/receipt-prune-providers';
import { SESSION_END_WORKER } from './system/session-end-providers';
import { SIGN_IN_EVENT_WORKER } from './system/sign-in-event-providers';
import { SUPPLIER_PERIOD_WORKER } from './system/supplier-period-providers';

const settings = {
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
};

function providerKeys(module: DynamicModule): unknown[] {
  return (module.providers ?? []).flatMap((provider) =>
    typeof provider === 'object' && 'provide' in provider ? [provider.provide] : [],
  );
}

describe('AppModule background workers', () => {
  it('PERF-T13 TC3 and WRT-R03 TC4 start the exit, sign-in and receipt prune workers unless BACKGROUND_WORKERS is off', () => {
    const on = providerKeys(AppModule.register(loadEnv(settings)));
    expect(on).toContain(EMPLOYMENT_EXIT_WORKER);
    expect(on).toContain(SIGN_IN_EVENT_WORKER);
    expect(on).toContain(RECEIPT_PRUNE_WORKER);

    const off = providerKeys(
      AppModule.register(loadEnv({ ...settings, BACKGROUND_WORKERS: 'off' })),
    );
    expect(off).not.toContain(EMPLOYMENT_EXIT_WORKER);
    expect(off).not.toContain(SIGN_IN_EVENT_WORKER);
    expect(off).not.toContain(RECEIPT_PRUNE_WORKER);
  });

  it('#973 TC3 starts the session pass unless BACKGROUND_WORKERS is off', () => {
    const on = providerKeys(AppModule.register(loadEnv(settings)));
    const off = providerKeys(
      AppModule.register(loadEnv({ ...settings, BACKGROUND_WORKERS: 'off' })),
    );
    expect(on).toContain(SESSION_END_WORKER);
    expect(off).not.toContain(SESSION_END_WORKER);
  });
});

describe('AppModule edition', () => {
  it('#1442 TC8 reads the pack of the edition it is given, and the apparel pack without one', () => {
    const packRoot = editedApparelPack([
      { file: 'inventory/allocation-policy.json', was: '{', now: 'not json {' },
    ]);
    try {
      const edition = apparelEditionAt(packRoot);
      expect(() => AppModule.register(loadEnv(settings), { edition })).toThrow(packRoot);
      expect(() => AppModule.register(loadEnv(settings))).not.toThrow();
    } finally {
      rmSync(packRoot, { recursive: true, force: true });
    }
  });
});

describe('AppModule quality', () => {
  it('#2068 TC5 gives the quality module a file storage, for the photos of defects', () => {
    const { imports = [] } = AppModule.register(loadEnv(settings));
    const quality = imports.find(
      (imported): imported is DynamicModule =>
        'module' in imported && imported.module === QualityModule,
    );

    expect(quality?.providers).toContainEqual(
      expect.objectContaining({
        useValue: expect.objectContaining({ ports: expect.anything(), storage: expect.anything() }),
      }),
    );
  });
});

describe('AppModule outbox pruning', () => {
  it('#1337 TC10 runs without a file root, and not when BACKGROUND_WORKERS is off', () => {
    const on = providerKeys(AppModule.register(loadEnv(settings)));
    const off = providerKeys(
      AppModule.register(loadEnv({ ...settings, BACKGROUND_WORKERS: 'off' })),
    );
    expect(on).toContain(OUTBOX_PRUNE_WORKER);
    expect(off).not.toContain(OUTBOX_PRUNE_WORKER);
  });
});

describe('AppModule supplier figures', () => {
  it('#1805 TC3 runs only with quality, and not when BACKGROUND_WORKERS is off', () => {
    const packRoot = editedApparelPack([]);
    try {
      rmSync(join(packRoot, 'quality'), { recursive: true });
      const withoutQuality = { edition: apparelEditionAt(packRoot) };
      const workersOff = loadEnv({ ...settings, BACKGROUND_WORKERS: 'off' });

      expect(providerKeys(AppModule.register(loadEnv(settings)))).toContain(SUPPLIER_PERIOD_WORKER);
      expect(providerKeys(AppModule.register(loadEnv(settings), withoutQuality))).not.toContain(
        SUPPLIER_PERIOD_WORKER,
      );
      expect(providerKeys(AppModule.register(workersOff))).not.toContain(SUPPLIER_PERIOD_WORKER);
    } finally {
      rmSync(packRoot, { recursive: true, force: true });
    }
  });
});

describe('AppModule file exchange workers', () => {
  const workersWith = (changes: NodeJS.ProcessEnv) => {
    const keys = providerKeys(AppModule.register(loadEnv({ ...settings, ...changes })));
    return keys.filter((key) => key === INTEGRATION_DISPATCH_WORKER || key === STOCK_CHECK_WORKER);
  };

  it('#501 TC6 sends and checks stock when a file root is set', () => {
    expect(workersWith({ INTEGRATION_FILE_ROOT: '/srv/files' })).toEqual([
      INTEGRATION_DISPATCH_WORKER,
      STOCK_CHECK_WORKER,
    ]);
  });

  it('#501 TC6 only checks stock without a file root, and says so once', () => {
    const log = vi.spyOn(Logger.prototype, 'log').mockImplementation(() => undefined);

    expect(workersWith({})).toEqual([STOCK_CHECK_WORKER]);

    const said = log.mock.calls.filter(([message]) =>
      String(message).includes('INTEGRATION_FILE_ROOT is not set'),
    );
    expect(said).toHaveLength(1);
    log.mockRestore();
  });

  it('#501 TC6 runs neither worker when BACKGROUND_WORKERS is off', () => {
    expect(workersWith({ INTEGRATION_FILE_ROOT: '/srv/files', BACKGROUND_WORKERS: 'off' })).toEqual(
      [],
    );
  });
});

describe('AppModule shutdown', () => {
  it('#170 TC5 registers the shutdown that sends the last spans', () => {
    expect(AppModule.register(loadEnv(settings)).providers).toContain(TracingShutdown);
  });
});
