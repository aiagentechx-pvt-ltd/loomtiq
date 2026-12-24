// First: it patches `http` and `pg`, which the imports below load.
import './observability/start-tracing';
import 'reflect-metadata';
import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { AppModule } from './app.module';
import { applyApiVersionPrefix } from './api-prefix';
import { applyBodyLimits } from './body-limit';
import { type AppEnv, EnvironmentSettingsError, loadEnv } from './env';
import { createLogger, PinoNestLogger } from './observability/logger';
import { requestLogging } from './observability/request-logging';

const logger = createLogger();

async function bootstrap(): Promise<void> {
  let env: AppEnv;
  try {
    env = loadEnv();
  } catch (error) {
    const message = error instanceof EnvironmentSettingsError ? error.message : String(error);
    logger.fatal(message);
    process.exit(1);
  }

  // Nest holds its start-up lines until `useLogger`, so they come out as JSON too.
  const app = await NestFactory.create<NestExpressApplication>(AppModule.register(env), {
    bufferLogs: true,
  });
  app.useLogger(new PinoNestLogger(logger));
  app.use(requestLogging(logger));
  applyBodyLimits(app);
  // So OnModuleDestroy classes (pool close, the exit worker's in-flight wait, the ops pool) run when the container is stopped.
  app.enableShutdownHooks();
  applyApiVersionPrefix(app);
  // Express reads X-Forwarded-For only for the hops named here. With 0 the socket's address is `request.ip`.
  app.set('trust proxy', env.TRUSTED_PROXY_HOPS ?? 0);
  await app.listen(env.PORT);
  logger.info(`api listening on http://localhost:${env.PORT}`);
}

bootstrap().catch((error: unknown) => {
  logger.fatal({ err: error }, 'The api failed to start.');
  process.exit(1);
});
