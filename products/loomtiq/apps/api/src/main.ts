import 'reflect-metadata';
import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { AppModule } from './app.module';
import { applyApiVersionPrefix } from './api-prefix';
import { type AppEnv, EnvironmentSettingsError, loadDotEnv, loadEnv } from './env';

async function bootstrap(): Promise<void> {
  loadDotEnv();
  let env: AppEnv;
  try {
    env = loadEnv();
  } catch (error) {
    const message = error instanceof EnvironmentSettingsError ? error.message : String(error);
    console.error(message);
    process.exit(1);
  }

  const app = await NestFactory.create<NestExpressApplication>(AppModule.register(env));
  // So OnModuleDestroy classes (pool close, the exit worker's in-flight wait, the ops pool) run when the container is stopped.
  app.enableShutdownHooks();
  applyApiVersionPrefix(app);
  // Express reads X-Forwarded-For only for the hops named here. With 0 the socket's address is `request.ip`.
  app.set('trust proxy', env.TRUSTED_PROXY_HOPS ?? 0);
  await app.listen(env.PORT);
  console.log(`api listening on http://localhost:${env.PORT}`);
}

void bootstrap();
