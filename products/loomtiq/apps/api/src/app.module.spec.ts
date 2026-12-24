import type { DynamicModule } from '@nestjs/common';
import { AppModule, EMPLOYMENT_EXIT_WORKER, SIGN_IN_EVENT_WORKER } from './app.module';
import { loadEnv } from './env';
import { TracingShutdown } from './observability/tracing-shutdown';
import { RECEIPT_PRUNE_WORKER } from './system/receipt-prune-providers';
import { SESSION_END_WORKER } from './system/session-end-providers';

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

describe('AppModule shutdown', () => {
  it('#170 TC5 registers the shutdown that sends the last spans', () => {
    expect(AppModule.register(loadEnv(settings)).providers).toContain(TracingShutdown);
  });
});
